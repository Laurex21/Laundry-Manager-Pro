import { strict as assert } from "node:assert";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { Readable } from "node:stream";
import { test } from "node:test";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import type { Pool } from "pg";
import { themes } from "./consulting-course-catalogue";
import { registerConsultingPilot } from "./consulting-pilot";
import { registerConsultingPurchasesAdmin } from "./consulting-purchases-admin";
import { registerLaunchAdmin } from "./consulting-launch";
import { courseMode } from "./consulting-course-payments";

test("live course uses its own verified purchases, links and single-use access grant", async () => {
  const originalEnv = { ...process.env };
  const realFetch = globalThis.fetch;
  const pg = new PGlite();
  const app = express();
  app.use(express.json());
  const db = { query: async (sql: string, values?: unknown[]) => {
    const r = await pg.query(sql, values);
    return { rows: r.rows, rowCount: r.rows.length };
  } } as unknown as Pick<Pool, "query">;
  const http = app.listen(0, "127.0.0.1");
  try {
    assert.equal(courseMode({NODE_ENV:"development", REPLIT_DEPLOYMENT:"1"}), null);
    Object.assign(process.env, { NODE_ENV:"production", REPLIT_DEPLOYMENT:"1", SAAS_BILLING_MODE:"live",
      SAAS_LIVE_ENABLED:"true", SAAS_DATABASE_ENVIRONMENT:"production", SAAS_DEFERRED_ORGANISATION_IDS:"3,100,112,193",
      PAWAPAY_PRODUCTION_API_TOKEN:"fixture-live-only", PAWAPAY_SANDBOX_API_TOKEN:"fixture-sandbox-only",
      SAAS_PRODUCTION_ORIGIN:"https://app.xpressclean.cm" });
    await pg.exec("CREATE TABLE users(id varchar PRIMARY KEY); CREATE TABLE organisations(id integer PRIMARY KEY,owner_id varchar); INSERT INTO users VALUES ('alice'),('bob'),('former'); INSERT INTO organisations VALUES (100,'former');");
    const ddl = readFileSync("migrations/20261128_consulting_course_sales.sql","utf8");
    await pg.exec(ddl);
    await pg.exec(ddl);
    await pg.exec("INSERT INTO users VALUES ('historique'); INSERT INTO consulting_course_live_attempts(checkout_id,learner_id,status,amount_xaf,confirmed_at) VALUES ('00000000-0000-0000-0000-000000000123','historique','COMPLETED',100000,now());");
    await pg.exec(readFileSync("migrations/20261129_consulting_course_price.sql","utf8"));
    await pg.exec(readFileSync("script/development/consulting-pilot.sql","utf8"));
    await pg.exec("INSERT INTO consulting_course_sandbox_attempts(checkout_id,learner_id,status,confirmed_at) VALUES ('00000000-0000-0000-0000-000000000777','bob','COMPLETED',now())");
    await pg.exec(readFileSync("migrations/20261129_consulting_advisory_live.sql","utf8"));
    await pg.exec(readFileSync("migrations/development/20261129_consulting_advisory_sandbox.sql","utf8"));
    await pg.exec("ALTER TABLE users ADD COLUMN email text");
    registerConsultingPurchasesAdmin(app, (req,res,next) => req.headers.user === "admin" ? next() : res.sendStatus(403), db);
    registerLaunchAdmin(app, (req,res,next) => req.headers.user === "admin" ? next() : res.sendStatus(403), db);
    registerConsultingPilot(app, (req,res,next) => {
      if (!req.headers.user) { res.sendStatus(401); return; }
      Object.assign(req,{session:{userId:req.headers.user},organisationId:Number(req.headers.org || 1)});
      next();
    }, db, {filename:"support-test.txt", open: () => Readable.from(["Document fictif du cours"])});
    if (!http.listening) await once(http,"listening");
    const addr = http.address();
    assert.ok(addr && typeof addr !== "string");
    const api = 'http://127.0.0.1:' + addr.port + '/api/consulting-pilot';
    const get = (user: string, path="", method="GET", org="1") =>
      realFetch(api + path,{method,headers:{user,org},redirect:"manual"});
    await pg.exec(readFileSync("migrations/20261128_consulting_coaching_live.sql","utf8"));
    await pg.exec(readFileSync("migrations/development/20261128_consulting_coaching_sandbox.sql","utf8"));
    await pg.exec(readFileSync("migrations/development/20261130_consulting_international_sandbox.sql","utf8"));
    const migration = readFileSync("migrations/20261130_consulting_international_live.sql","utf8");
    await pg.exec(migration);
    await pg.exec(migration);
    await pg.exec(readFileSync("migrations/20261203_consulting_promos.sql","utf8"));
    await pg.exec("UPDATE users SET email=id || '@example.test'");
    let creates = 0;
    let quotes = 0;
    let returnPath = "/mes-formations";
    let checkout = "";
    let waiting = false;
    let expectedAmount = "150000";
    globalThis.fetch = async (input,init) => {
      const url = String(input);
      if (url.startsWith("https://api.frankfurter.dev/")) {
        assert.equal(new Headers(init?.headers).has("Authorization"),false);
        return Response.json([{base:"XAF",quote:"KES",rate:0.215,date:new Date().toISOString().slice(0,10)}]);
      }
      assert.equal(new URL(url).origin,"https://api.pawapay.io");
      assert.equal(new Headers(init?.headers).get("Authorization"),"Bearer fixture-live-only");
      const amount = {country:"CMR",currency:"XAF",amount:expectedAmount};
      if (url.endsWith("/v2/active-conf")) {
        quotes++;
        const country = (country:string,currency:string) => ({country,providers:[{currencies:[{currency,operationTypes:[
          {DEPOSIT:{status:"OPERATIONAL",minAmount:"1",maxAmount:"1000000",decimalsInAmount:"NONE"}}
        ]}]}]});
        return Response.json({countries:[country("CMR","XAF"),country("KEN","KES")]});
      }
      const local = {country:"KEN",currency:"KES",amount:String(Number(expectedAmount)*0.215)};
      if (init?.method === "POST") {
        creates++;
        const request = JSON.parse(String(init.body));
        checkout = request.checkoutId;
        assert.deepEqual(request.amounts,[local,amount]);
        assert.deepEqual(request.countries,["KEN","CMR"]);
        assert.equal(request.returnUrl,"https://app.xpressclean.cm"+returnPath);
        return Response.json({status:"ACCEPTED",checkoutId:checkout,checkoutCode:"test",redirectUrl:"https://checkout.pawapay.io/test"});
      }
      assert.ok(url.endsWith("/" + checkout));
      return Response.json({status:"FOUND",data:{checkoutId:checkout,clientReferenceId:checkout,checkoutCode:"test",status:waiting ? "WAITING_PAYMENT" : "COMPLETED",amounts:[amount,local],deposit:{...local,status:"COMPLETED"}}});
    };
    assert.equal((await realFetch(api)).status,401);
    const list = await (await get("alice")).json();
    const lessons = themes.flatMap(t=>t.lessons);
    assert.equal(list.amount,150000);
    assert.equal((await get("historique","/document")).status,200);
    assert.equal(list.mode,"live");
    assert.equal(list.materialAvailable,false);
    assert.equal((await realFetch(api+"/document")).status,401);
    assert.equal((await get("bob","/document")).status,403);
    assert.equal(list.themes.length,7);
    assert.equal(lessons.length,57);
    const first = "/modules/" + lessons[0].id;
    assert.equal((await get("bob",first)).status,403);
    for (const org of ["3","100","112","193"]) assert.equal((await get("alice","/checkout","POST",org)).status,403);
    assert.equal((await get("former","/checkout","POST")).status,403);
    assert.equal((await get("alice","/checkout","POST")).status,503);
    assert.equal(creates,0);
    for (const lesson of lessons) await pg.query("INSERT INTO consulting_course_live_videos VALUES ($1,'example0001')",[lesson.id]);
    const result = await (await get("alice","/checkout","POST")).json();
    assert.equal(result.redirectUrl,"https://checkout.pawapay.io/test");
    waiting = true;
    assert.equal((await (await get("alice","/checkout","POST")).json()).redirectUrl,result.redirectUrl);
    assert.equal(quotes,1);
    assert.equal(creates,1);
    waiting = false;
    expectedAmount = "100";
    assert.equal((await (await get("alice")).json()).status,"PENDING");
    assert.equal((await get("alice",first)).status,403);
    expectedAmount = "150000";
    assert.equal((await (await get("alice")).json()).status,"COMPLETED");
    const document = await get("alice","/document");
    assert.equal(document.status,200);
    assert.match(document.headers.get("Content-Disposition") ?? "",/attachment;.*support-test.txt/);
    assert.match(document.headers.get("Cache-Control") ?? "",/private, no-store/);
    assert.equal(await document.text(),"Document fictif du cours");
    assert.equal((await (await get("alice")).json()).materialAvailable,true);
    assert.equal((await get("bob","/document")).status,403);
    assert.equal((await get("alice","/document","GET","3")).status,403);
    for (const lesson of lessons) assert.equal((await get("alice","/modules/" + lesson.id)).status,303);
    assert.equal((await get("bob",first)).status,403);
    assert.equal((await (await get("alice","/checkout","POST")).json()).status,"COMPLETED");
    assert.equal(creates,1);

    // Buying the course preserves its own access only. Coaching has a separate checkout.
    const coaching = "/coaching";
    assert.equal((await (await get("alice", coaching)).json()).contact,null);
    assert.equal((await get("alice",coaching+"/checkout","POST","100")).status,403);
    expectedAmount = "50000";
    returnPath = "/formation/accompagnement";
    assert.equal((await (await get("bob",coaching+"/checkout","POST")).json()).status,"PENDING");
    expectedAmount = "150000";
    const unverified = await (await get("bob",coaching)).json();
    assert.equal(unverified.contact,null);
    assert.equal(unverified.status,"PENDING");
    expectedAmount = "50000";
    const paidCoaching = await (await get("bob",coaching)).json();
    assert.equal(paidCoaching.status,"COMPLETED");
    assert.equal(paidCoaching.amount,50000);
    assert.equal(paidCoaching.contact,"237651638889");
    assert.equal((await get("bob",first)).status,403);
    assert.equal((await get("bob","/document")).status,403);
    assert.equal((await (await get("bob",coaching+"/checkout","POST")).json()).status,"COMPLETED");
    assert.equal(creates,2);
    expectedAmount = "10000";
    returnPath = "/formation/consultation";
    assert.equal((await (await get("alice","/consultation")).json()).contact,null);
    assert.equal((await (await get("alice","/consultation/checkout","POST")).json()).status,"PENDING");
    assert.equal((await (await get("alice","/consultation")).json()).contact,"237651638889");
    expectedAmount = "25000";
    returnPath = "/formation/plan-de-lancement";
    assert.equal((await get("alice","/launch/project")).status,403);
    assert.equal((await (await get("alice","/launch/checkout","POST")).json()).status,"PENDING");
    assert.equal((await (await get("alice","/launch")).json()).status,"COMPLETED");
    const sendBrief = () => realFetch(api+"/launch/project",{method:"POST",headers:{user:"alice","Content-Type":"application/json"},
      body:JSON.stringify({city:"Douala",budget:1200000,stage:"Recherche du local"})});
    assert.equal((await sendBrief()).status,201);
    assert.equal((await sendBrief()).status,409);
    assert.equal((await (await get("alice","/launch/project")).json()).project_city,"Douala");
    assert.equal((await get("alice","/launch/project/document")).status,404);
    const admin = new URL("/api/platform-admin/consulting-launch-projects",api);
    assert.equal((await realFetch(admin,{headers:{user:"alice"}})).status,403);
    const queue = await (await realFetch(admin,{headers:{user:"admin"}})).json();
    assert.equal(queue[0].checkout_id,checkout);
    const pdf = "%PDF-1.4\nexemple\n%%EOF";
    const deliver = (user:string,body:string) => realFetch(admin+"/"+checkout+"/document",{method:"PUT",headers:{user,"Content-Type":"application/pdf"},body});
    assert.equal((await deliver("alice",pdf)).status,403);
    assert.equal((await deliver("admin","invalide")).status,400);
    assert.equal((await deliver("admin",pdf)).status,204);
    assert.equal((await deliver("admin",pdf)).status,409);
    assert.equal((await get("bob","/launch/project/document")).status,404);
    assert.equal((await get("alice","/launch/project/document","GET","112")).status,403);
    assert.equal(await (await get("alice","/launch/project/document")).text(),pdf);
    assert.equal((await (await get("alice","/launch/checkout","POST")).json()).status,"COMPLETED");
    assert.equal(creates,4);
    assert.equal(quotes,4);
    const purchases = new URL("/api/platform-admin/consulting-purchases",api);
    const adminGet = (query="") => realFetch(purchases+query,{headers:{user:"admin"}});
    assert.equal((await realFetch(purchases,{headers:{user:"alice"}})).status,403);
    assert.equal((await adminGet("?product=invalid")).status,400);
    const all = await adminGet();
    assert.match(all.headers.get("Cache-Control") ?? "",/no-store/);
    const {items,mode} = await all.json();
    assert.equal(mode,"live");
    assert.equal(items.length,5);
    assert.equal(items.filter((r:any)=>r.settlement.currency==="KES").length,4);
    const historic = items.find((r:any)=>r.amount_xaf===100000);
    assert.deepEqual(historic.settlement,{country:"CMR",currency:"XAF",amount:"100000"});
    const filtered = await (await adminGet("?product=launch&search=ALICE&status=COMPLETED")).json();
    assert.equal(filtered.items.length,1);
    assert.deepEqual(filtered.items[0].settlement,{country:"KEN",currency:"KES",amount:"5375"});
    assert.equal(filtered.items[0].checkout_id,checkout);
    assert(!("checkout_code" in filtered.items[0]));
    assert.equal((await (await adminGet("?status=PENDING")).json()).items.length,0);
  } finally {
    globalThis.fetch = realFetch;
    process.env = originalEnv;
    http.closeAllConnections();
    await new Promise<void>(resolve=>http.close(()=>resolve()));
    await pg.close();
  }
});
