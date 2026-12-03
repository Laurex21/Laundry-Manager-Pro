import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import type { Pool } from "pg";
import { registerConsultingPromosAdmin } from "./consulting-promos";
import { registerConsultingPilot } from "./consulting-pilot";
import { registerConsultingPurchasesAdmin } from "./consulting-purchases-admin";
import { salesSameOrigin } from "./sales-portal-routes";
import { sameOriginMutations } from "./http-security";
import { themes } from "./consulting-course-catalogue";

test("Consulting promo lifecycle, server pricing, payment integrity and migration compatibility", async () => {
  const originalEnv = {...process.env};
  const request = globalThis.fetch;
  const pg = new PGlite();
  const app = express();
  const db = {query: async (sql:string,values?:unknown[]) => {const r=await pg.query(sql,values);return {rows:r.rows,rowCount:r.rows.length};}} as unknown as Pick<Pool,"query">;
  const http = app.listen(0,"127.0.0.1");
  try {
    Object.assign(process.env,{NODE_ENV:"production",REPLIT_DEPLOYMENT:"1",SAAS_BILLING_MODE:"live",SAAS_LIVE_ENABLED:"true",
      SAAS_DATABASE_ENVIRONMENT:"production",SAAS_DEFERRED_ORGANISATION_IDS:"3,100,112,193",PAWAPAY_PRODUCTION_API_TOKEN:"fixture-only",
      SAAS_PRODUCTION_ORIGIN:"https://app.xpressclean.cm"});
    await pg.exec(`CREATE TABLE users(id varchar PRIMARY KEY,email text); CREATE TABLE organisations(id integer PRIMARY KEY,owner_id varchar);
      INSERT INTO users SELECT x, x || '@example.invalid' FROM unnest(ARRAY['admin','alice','bob','carol','race','other','old','duplicate','expired','timeout']) x;`);
    const migrate = async (file:string) => pg.exec(readFileSync(file,"utf8"));
    await migrate("migrations/20261128_consulting_course_sales.sql");
    await pg.exec(`INSERT INTO consulting_course_live_attempts(checkout_id,learner_id,status,amount_xaf,confirmed_at)
      VALUES ('00000000-0000-0000-0000-000000000001','old','COMPLETED',100000,now())`);
    await migrate("migrations/20261129_consulting_course_price.sql");
    await migrate("migrations/20261128_consulting_coaching_live.sql");
    await migrate("migrations/20261129_consulting_advisory_live.sql");
    await migrate("migrations/20261130_consulting_international_live.sql");
    await migrate("script/development/consulting-pilot.sql");
    await migrate("migrations/development/20261128_consulting_coaching_sandbox.sql");
    await migrate("migrations/development/20261129_consulting_advisory_sandbox.sql");
    await migrate("migrations/development/20261130_consulting_international_sandbox.sql");
    await migrate("migrations/20261203_consulting_promos.sql");
    await migrate("migrations/20261203_consulting_promos.sql");
    const history=await pg.query<any>("SELECT * FROM consulting_course_live_attempts WHERE learner_id='old'");
    assert.equal(history.rows[0].amount_xaf,100000);assert.equal(history.rows[0].original_amount_xaf,100000);
    assert.equal(history.rows[0].promo_code,null);assert.equal(history.rows[0].discount_xaf,0);
    // The old release can keep writing undiscounted purchases during deployment.
    await pg.exec(`INSERT INTO consulting_coaching_live_attempts(checkout_id,learner_id,status,amount_xaf)
      VALUES ('00000000-0000-0000-0000-000000000002','old','PENDING',50000)`);
    for(const lesson of themes.flatMap(t=>t.lessons)) await pg.query("INSERT INTO consulting_course_live_videos VALUES($1,'example0001')",[lesson.id]);
    app.use(express.json());
    app.use((req,_res,next)=>{Object.assign(req,{session:{userId:req.headers.user},organisationId:Number(req.headers.org || 1)});next();});
    app.use(sameOriginMutations);
    const auth:express.RequestHandler=(req,res,next)=>req.headers.user ? next() : void res.sendStatus(401);
    const admin:express.RequestHandler=(req,res,next)=>req.headers.user === "admin" ? next() : void res.sendStatus(403);
    registerConsultingPromosAdmin(app,admin,db,"live",salesSameOrigin);
    registerConsultingPurchasesAdmin(app,admin,db);
    registerConsultingPilot(app,auth,db);
    if(!http.listening)await once(http,"listening");
    const address=http.address();assert.ok(address && typeof address!=="string");
    const base=`http://127.0.0.1:${address.port}`;
    const api="/api/platform-admin/consulting-promos";
    const buyer="/api/consulting-pilot";
    const send=(url:string,method="GET",body?:unknown,user="admin",origin=base,org="1")=>request(base+url,{method,
      headers:{user,origin,org,"Content-Type":"application/json"},body:body===undefined?undefined:JSON.stringify(body),redirect:"manual"});
    const json=async(response:Response,status=200)=>{const text=await response.text();assert.equal(response.status,status,text);return JSON.parse(text);};
    const newCode={code:"formation20",kind:"percentage",value:20,products:["course","coaching"],active:true};
    assert.equal((await send(api,"POST",newCode,"alice")).status,403);
    assert.equal((await send(api,"POST",newCode,"admin","https://attacker.invalid")).status,403);
    for (const changes of [{value:100},{value:-1},{value:1.5},{products:[]},{products:["invalid"]},{extra:true},{code:"<script>"},
      {kind:"fixed",value:50000},{products:["course","course"]}]) assert.equal((await send(api,"POST",{...newCode,...changes})).status,400);
    let promo=await json(await send(api,"POST",newCode),201);
    assert.equal(promo.code,"FORMATION20");assert.equal(promo.version,1);
    assert.equal((await send(api,"POST",newCode)).status,409);
    const fixed=await json(await send(api,"POST",{...newCode,code:"CONSEIL5000",kind:"fixed",value:5000,products:["coaching","consultation","launch"]}),201);
    // A sandbox-only code must never be accepted by the live payment routes.
    await pg.exec(`INSERT INTO consulting_promos(environment,code,kind,value,products,created_by,updated_by)
      VALUES('sandbox','SANDBOX20','percentage',20,ARRAY['course'],'admin','admin')`);
    const quote=(product:string,code:string,user="alice",org="1")=>send(buyer+product+"/quote","POST",{promoCode:code},user,base,org);
    assert.deepEqual(await json(await quote("","  formation20  ")),{code:"FORMATION20",originalAmount:150000,discountAmount:30000,totalAmount:120000});
    assert.equal((await quote("/consultation","FORMATION20")).status,400);
    assert.equal((await quote("","SANDBOX20")).status,400);
    assert.equal((await quote("","FORMATION20","alice","100")).status,403);
    assert.equal((await quote("","FORMATION20","")).status,401);
    assert.equal((await json(await quote("/coaching","CONSEIL5000"))).totalAmount,45000);
    assert.equal((await json(await quote("/consultation","CONSEIL5000"))).totalAmount,5000);
    assert.equal((await json(await quote("/launch","CONSEIL5000"))).totalAmount,20000);
    const patch=async(active:boolean)=>{promo=await json(await send(api+"/"+promo.id,"PATCH",{active,version:promo.version}));};
    await patch(false);
    assert.equal((await quote("","FORMATION20")).status,400);
    assert.equal((await send(api+"/"+promo.id,"PATCH",{active:true,version:1})).status,409);
    await patch(true);
    const checkouts=new Map<string,any>();
    let disableDuringQuote=false, mismatch=false, providerStatus="WAITING_PAYMENT", creates=0,timeout=false;
    globalThis.fetch=async(input,init)=>{
      const url=String(input);
      if(url.startsWith("https://api.frankfurter.dev/"))return Response.json([{base:"XAF",quote:"KES",rate:0.2,date:new Date().toISOString().slice(0,10)}]);
      assert.equal(new URL(url).origin,"https://api.pawapay.io","No real provider request");
      if(url.endsWith("/active-conf")) {
        if(disableDuringQuote){disableDuringQuote=false;await patch(false);}
        return Response.json({countries:[...[['CMR','XAF'],['KEN','KES']].map(([country,currency])=>({country,providers:[{currencies:[{currency,operationTypes:{DEPOSIT:{status:"OPERATIONAL",minAmount:"1",maxAmount:"1000000",decimalsInAmount:"NONE"}}}]}]}))]});
      }
      if(init?.method==="POST"){
        const data=JSON.parse(String(init.body));creates++;checkouts.set(data.checkoutId,data);
        if(timeout){timeout=false;throw Error("provider response lost");}
        return Response.json({status:"ACCEPTED",checkoutId:data.checkoutId,checkoutCode:data.checkoutId,redirectUrl:"https://checkout.pawapay.io/"+data.checkoutId});
      }
      const id=url.split("/").at(-1)!;const saved=checkouts.get(id);assert.ok(saved);
      return Response.json({status:"FOUND",data:{...saved,checkoutCode:id,redirectUrl:"https://checkout.pawapay.io/"+id,status:providerStatus,
        deposit:{...saved.amounts.find((a:any)=>a.currency==="KES"),...(mismatch?{amount:"1"}:{}),status:"COMPLETED"}}});
    };
    const checkout=(user:string,product="",body:unknown={promoCode:"FORMATION20",expectedAmount:120000})=>send(buyer+product+"/checkout","POST",body,user);
    assert.equal((await checkout("bob","",{promoCode:"FORMATION20",amount:1})).status,400);
    assert.equal((await checkout("bob","",{promoCode:"FORMATION20",expectedAmount:1})).status,409);
    assert.equal(creates,0);
    await patch(false);assert.equal((await checkout("bob")).status,400);assert.equal(creates,0);
    await patch(true);disableDuringQuote=true;assert.equal((await checkout("race")).status,409);assert.equal(creates,0);
    await patch(true);
    const purchase=await json(await checkout("alice"));assert.equal(purchase.status,"PENDING");
    assert.equal(creates,1);
    const stored=await pg.query<any>("SELECT * FROM consulting_course_live_attempts WHERE learner_id='alice'");
    assert.equal(stored.rows[0].amount_xaf,120000);assert.equal(stored.rows[0].discount_xaf,30000);
    assert.equal(stored.rows[0].original_amount_xaf,150000);assert.equal(stored.rows[0].payment_conversion.baseAmount,120000);
    assert.deepEqual(checkouts.get(stored.rows[0].checkout_id).amounts,[{country:"KEN",currency:"KES",amount:"24000"},{country:"CMR",currency:"XAF",amount:"120000"}]);
    await patch(false);
    assert.equal((await json(await checkout("alice"))).redirectUrl,purchase.redirectUrl);assert.equal(creates,1);
    assert.equal((await checkout("alice","",{})).status,409);
    const pending=await json(await send(buyer,"GET",undefined,"alice"));assert.equal(pending.promo.code,"FORMATION20");assert.equal(pending.checkoutAmount,120000);
    providerStatus="COMPLETED";mismatch=true;
    const rejected=await json(await send(buyer,"GET",undefined,"alice"));assert.equal(rejected.status,"PENDING");assert.equal(rejected.verificationDelayed,true);
    mismatch=false;assert.equal((await json(await send(buyer,"GET",undefined,"alice"))).status,"COMPLETED");
    assert.equal((await send(buyer+"/modules/accueil-01","GET",undefined,"alice")).status,303);
    assert.equal((await send(buyer+"/modules/accueil-01","GET",undefined,"bob")).status,403);
    assert.equal((await json(await send(buyer+"/coaching","GET",undefined,"alice"))).status,"UNPAID");
    providerStatus="WAITING_PAYMENT";
    assert.equal((await json(await checkout("bob","/coaching",{promoCode:fixed.code,expectedAmount:45000}))).status,"PENDING");
    const full=await json(await checkout("carol","",{}));assert.equal(full.status,"PENDING");
    assert.equal((await pg.query<any>("SELECT amount_xaf,discount_xaf FROM consulting_course_live_attempts WHERE learner_id='carol'")).rows[0].amount_xaf,150000);
    await patch(true);
    const before=creates;
    const parallel=await Promise.all([checkout("duplicate"),checkout("duplicate")]);
    for(const response of parallel)assert.equal(response.status,200);
    assert.equal((await pg.query("SELECT checkout_id FROM consulting_course_live_attempts WHERE learner_id='duplicate'")).rows.length,1);
    assert.equal(new Set([...checkouts.values()].slice(before).map(a=>a.checkoutId)).size,1);
    timeout=true;assert.equal((await checkout("timeout")).status,503);
    const timeoutCount=creates;assert.equal((await json(await checkout("timeout"))).status,"PENDING");assert.equal(creates,timeoutCount,"No second checkout after an uncertain provider response");
    await json(await checkout("expired"));providerStatus="EXPIRED";
    assert.equal((await json(await send(buyer,"GET",undefined,"expired"))).status,"EXPIRED");
    await patch(false);assert.equal((await checkout("expired")).status,400);
    providerStatus="WAITING_PAYMENT";assert.equal((await json(await checkout("expired","",{}))).status,"PENDING");
    const purchases=await json(await send("/api/platform-admin/consulting-purchases"));
    const discounted=purchases.items.find((x:any)=>x.promo_code==="FORMATION20" && x.status==="COMPLETED");
    assert.equal(discounted.discount_xaf,30000);assert.equal(discounted.settlement.amount,"24000");
    assert.equal(discounted.settlement.currency,"KES");
    const audit=await pg.query<any>("SELECT * FROM consulting_promo_events WHERE promo_id=$1 ORDER BY version",[promo.id]);
    assert.equal(audit.rows.length,promo.version);assert(audit.rows.every(r=>r.actor_id==="admin"));
    // Audit failure must roll back activation and creation, not merely log a warning.
    await pg.exec(`CREATE FUNCTION reject_promo_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'fixture audit failure'; END $$;
      CREATE TRIGGER reject_promo_audit BEFORE INSERT ON consulting_promo_events FOR EACH ROW EXECUTE FUNCTION reject_promo_audit();`);
    assert.equal((await send(api+"/"+promo.id,"PATCH",{active:true,version:promo.version})).status,503);
    assert.equal((await pg.query<any>("SELECT active FROM consulting_promos WHERE id=$1",[promo.id])).rows[0].active,false);
    assert.equal((await send(api,"POST",{...newCode,code:"ROLLBACK"})).status,503);
    assert.equal((await pg.query("SELECT id FROM consulting_promos WHERE code='ROLLBACK'")).rows.length,0);
    await migrate("migrations/20261203_consulting_promos.sql");
    assert.equal((await pg.query<any>("SELECT amount_xaf FROM consulting_course_live_attempts WHERE learner_id='alice'")).rows[0].amount_xaf,120000);
  } finally {
    globalThis.fetch=request;process.env=originalEnv;http.closeAllConnections();
    await new Promise<void>(resolve=>http.close(()=>resolve()));await pg.close();
  }
});
