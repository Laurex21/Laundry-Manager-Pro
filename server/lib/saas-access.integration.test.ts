import { cancelledMembershipMarker, generateSubscriberReceiptHTML } from './subscription-receipt';
import { cancellationBanner } from '../../shared/receipt-cancellation';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createServer } from 'node:http';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import * as schema from '../../shared/schema';
import { saasSelection } from '../../shared/saas-plans';
// Keep timestamp-without-time-zone fixtures identical to the UTC CI/runtime.
process.env.TZ='UTC';
process.env.DATABASE_URL='postgresql://unused:unused@127.0.0.1:1/isolated_test';
process.env.SAAS_BILLING_MODE='sandbox';process.env.NODE_ENV='test';
const pg=new PGlite();const testDb=drizzle(pg,{schema});
const {db,pool}=await import('../db');
for(const method of ['select','insert','update','delete','execute','transaction'] as const)(db as any)[method]=(testDb as any)[method].bind(testDb);
const query=async(text:string,params?:any[])=>{const r=await pg.query(text,params);return {rows:r.rows,rowCount:r.affectedRows};};
(pool as any).query=query;(pool as any).connect=async()=>({query,release:()=>{}});
const {saasStore,saasEnabled}=await import('./saas-runtime');
const {applySaasAccess,standardSaasSettings,routeFeature}=await import('./saas-access');
const {storage}=await import('../storage');
try{
 for(const statement of await generateMigration(generateDrizzleJson({}),generateDrizzleJson(schema)))await pg.exec(statement);
 await testDb.insert(schema.users).values([{id:'owner',organisationId:1},{id:'staff',organisationId:1,userType:'staff'},{id:'other',organisationId:2}]);
 await testDb.insert(schema.organisations).values([{id:1,name:'Test',ownerId:'owner'},{id:2,name:'Other',ownerId:'other'}]);
 await testDb.insert(schema.sites).values([{id:10,organisationId:1,name:'Primary'},{id:11,organisationId:1,name:'History'},{id:20,organisationId:2,name:'Foreign'}]);
 await testDb.insert(schema.siteMembers).values([{siteId:10,userId:'owner',role:'owner'},{siteId:11,userId:'owner',role:'owner'},{siteId:10,userId:'staff',role:'operator'}]);
 await saasStore.ensure(1);let state=await saasStore.current(1);
 state={...state,phase:'starter',plan:'starter',activeStaffIds:[],activeSiteIds:[10]};
 await query('UPDATE saas_accounts SET state=$2::jsonb WHERE organisation_id=$1',[1,JSON.stringify(state)]);
 async function access(path:string,method='GET',userId='owner',siteId:number|null=10){const req:any={userId,organisationId:1,method,path,siteId,authorizedSiteIds:[10,11],organisationSiteIds:[10,11],siteScope:siteId?[siteId]:[10,11],organisationSiteScope:[10,11]};let code=200;let payload:any;const res:any={status:(c:number)=>{code=c;return res;},json:(p:any)=>{payload=p;return res;}};const passed=await applySaasAccess(req,res);return{req,code,payload,passed};}
 assert.equal((await access('/api/orders','GET','owner',11)).passed,true); // Historical reads survive.
 assert.equal((await access('/api/orders','POST','owner',11)).code,403);
 const historicStatus=await access('/api/orders/1/status','PATCH','owner',11);assert.equal(historicStatus.payload.code,'SAAS_SITE_READ_ONLY');
 const activeStatus=await access('/api/orders/1/status','PATCH','owner',10);assert.equal(activeStatus.passed,true);
 assert.equal((await access('/api/analytics/customer-behavior')).payload.code,'SAAS_FEATURE_REQUIRED');
 assert.equal((await access('/api/customer-follow-ups')).payload.code,'SAAS_FEATURE_REQUIRED');
 assert.equal((await access('/api/customer-follow-ups/1/events','POST')).payload.code,'SAAS_FEATURE_REQUIRED');
 assert.equal((await access('/api/customer-follow-ups/1','GET','owner',11)).payload.code,'SAAS_SITE_READ_ONLY');
 const followUp=await access('/api/analytics/customer-follow-up-summary','GET','owner',null);assert.equal(followUp.passed,true);assert.deepEqual(followUp.req.siteScope,[10]);
 assert.equal((await access('/api/analytics/customer-follow-up-summary','GET','owner',11)).payload.code,'SAAS_SITE_READ_ONLY');
 assert.equal((await access('/api/analytics/customer-follow-up-summary/extra')).code,403);
 assert.equal((await access('/api/analytics/customer-follow-up-summary','POST')).code,403);
 assert.equal((await access('/api/analytics/storage-occupancy','GET','owner',11)).payload.code,'SAAS_SITE_READ_ONLY');
 const scope=await access('/api/orders/old/status','PATCH');assert.deepEqual(scope.req.authorizedSiteIds,[10]);
 assert.equal((await access('/api/orders','GET','staff')).code,403); // Existing staff session revoked.
 assert.equal((await access('/api/auth/user','GET','staff')).req.saasSuspended,true);
 for(const path of ['/api/reports','/api/machines','/api/analytics/kpis','/api/employees'])assert.equal((await access(path)).code,403,path);
 assert.equal((await access('/api/daily-site-reports')).passed,true);
 assert.equal((await access('/api/daily-site-reports/draft','POST')).code,403);
 for(const path of ['/api/orders','/api/customers','/api/payments/ledger','/api/garment-returns','/api/settings'])assert.equal((await access(path)).passed,true,path);
 assert.equal(routeFeature('/api/pilotage/overview','GET'),'machines','Overview retains the existing paid-plan boundary');
 assert.equal(routeFeature('/api/subscriptions/3/payments','POST'),null,'Existing customer contract payments must remain recordable');
 assert.equal(routeFeature('/api/customers/3/subscription','POST'),'memberships');
 assert.equal(routeFeature('/api/subscriptions/3/renew','POST'),'memberships');
 const settings={businessName:'Company',phone:'000',logoBase64:'saved-logo',receiptHeaderColor:'#123456',receiptQrCodeBase64:'saved-qr',receiptFooterNote:'Saved note'};
 assert.match(standardSaasSettings(settings,'starter').logoBase64!,/^data:image\/svg\+xml;base64,/);assert.equal(settings.logoBase64,'saved-logo');assert.equal(standardSaasSettings(settings,'pro').logoBase64,'saved-logo');
 // Quotas are enforced inside the actual existing site's storage transaction.
 await assert.rejects(storage.createSite(1,{name:'Blocked',address:'',city:'',phone:''}),/BUSINESS_REQUIRED/);
 assert.equal((await query('SELECT * FROM sites WHERE organisation_id=1')).rows.length,2);
 await testDb.insert(schema.customers).values({id:1,siteId:11,name:'Demo',phone:'000',address:'Test'});
 await testDb.insert(schema.orders).values({id:1,customerId:1,siteId:11});
 await testDb.insert(schema.customers).values({id:2,siteId:10,name:'Synthetic active customer',phone:'000',address:'Test'});
 await testDb.insert(schema.orders).values({id:2,customerId:2,siteId:10,status:'received'});
 const untouched=await storage.getOrder(1);
 if(historicStatus.passed) await storage.updateOrderStatus(1,'washing',undefined,'owner');
 assert.deepEqual(await storage.getOrder(1),untouched,'Read-only refusal leaves the historical order unchanged');
 const moved=await storage.updateOrderStatus(2,'washing',undefined,'owner');assert.equal(moved?.status,'washing','Active Starter site can advance a genuine order');
 assert.equal((await storage.getOrder(2))?.status,'washing');
 const {privateKey,publicKey}=crypto.generateKeyPairSync('ec',{namedCurve:'P-256'});
 globalThis.fetch=async(input:any)=>{if(String(input)==='https://api.sandbox.pawapay.io/v2/public-key/http')return new Response(JSON.stringify([{id:'route-test',key:publicKey.export({type:'spki',format:'pem'}).toString()}]));throw Error('Unexpected external request in isolated test');};
 const {registerSaasRoutes}=await import('./saas-routes');
 const handlers=new Map<string,Function>();
 const app:any={get:(path:string,...fn:Function[])=>handlers.set('GET '+path,fn[fn.length-1]),post:(path:string,...fn:Function[])=>handlers.set('POST '+path,fn[fn.length-1])};registerSaasRoutes(app);
 async function snapshot(html:string,org=1,team={},kind='deposit',width?:58|80){let status=200;let result:any;const res:any={status:(c:number)=>{status=c;return res;},json:(value:any)=>{result=value;return res;},sendStatus:(c:number)=>{status=c;return res;}};
 await handlers.get('POST /api/receipt-snapshots')!({...team,saas:state,organisationId:org,authorizedSiteIds:org===1?[10,11]:[20],body:{orderId:1,kind,width,html}},res);return{status,result};}
 const original='<html><body>Receipt before downgrade</body></html>';
 assert.equal((await snapshot(original)).result.html,original);
 assert.equal((await snapshot('<html><body>Changed settings</body></html>')).result.html,original,'First issued receipt remains immutable');
 const restricted={customTeamSite:11,teamProfile:{title:"Lecture",permissions:{orders:"read"}}};
 const limitedCopy="<html><body>Order items only</body></html>";
 assert.equal((await snapshot(limitedCopy,1,restricted)).result.html,limitedCopy);
 assert.equal((await snapshot(limitedCopy)).result.html,original);
 assert.equal((await snapshot(original,2)).status,404,'Receipt archive cannot cross organisation boundaries');
 const legacyMember = '<html><body><strong class="payment-status paid">Payé</strong></body></html>';
 for (const width of [undefined,58,80] as const) {
   const corrected = `<html><body><section ${cancelledMembershipMarker}>Aucun versement · ${width ?? 'A4'}</section></body></html>`;
   const memberCopy = (html: string) => snapshot(html,1,{},'subscriber',width);
   assert.equal((await memberCopy(legacyMember)).result.html,legacyMember);
   assert.equal((await memberCopy(corrected)).result.html,corrected);
   assert.equal((await memberCopy(corrected.replace('Aucun versement','Changed'))).result.html,corrected);
   assert.equal((await memberCopy(legacyMember)).result.html,legacyMember);
   assert.equal((await snapshot(corrected,2,{},'subscriber',width)).status,404);
   const render = (orderOnly: boolean) => generateSubscriberReceiptHTML({
     order: { id: 1, entryDate: '2026-12-01' }, customer: { name: 'Client' }, items: [],
     subscription: { status: 'cancelled' }, plan: { name: 'Test', recurringPrice: 15000 },
     coverage: { extraAmount: 0 }, orderOnly,
   }, width);
   const reprint = render(false);
   assert.doesNotMatch(reprint, /Entièrement couvert/);
   assert.equal((await memberCopy(reprint)).result.html,reprint);
   assert.equal((await memberCopy(reprint.replace('Client','Changed'))).result.html,reprint);
   assert.equal((await memberCopy(corrected)).result.html,corrected);
   assert.equal((await memberCopy(legacyMember)).result.html,legacyMember);
   const teamCopy = (html: string) => snapshot(html,1,restricted,'subscriber',width);
   assert.equal((await teamCopy(limitedCopy)).result.html,limitedCopy);
   assert.equal((await teamCopy(render(true))).result.html,render(true));
   assert.equal((await teamCopy(limitedCopy)).result.html,limitedCopy);
   assert.equal((await snapshot(reprint,2,{},'subscriber',width)).status,404);
 }
 const cancelledHtml = `<html><body>${cancellationBanner("fr")}Copy</body></html>`;
 assert.equal((await snapshot(cancelledHtml)).status,409,'An active order cannot archive a cancelled copy');
 await query("UPDATE orders SET status='cancelled' WHERE id=1");
 assert.equal((await snapshot(original)).status,409,'Reject a stale receipt showing a balance');
 assert.equal((await snapshot(cancelledHtml)).result.html,cancelledHtml);
 const otherCancelled = cancelledHtml.replace('Copy','Restricted copy');
 assert.equal((await snapshot(otherCancelled)).result.html,cancelledHtml);
 assert.equal((await snapshot(otherCancelled,1,restricted)).result.html,otherCancelled);
 await query("UPDATE orders SET status='received' WHERE id=1");
 assert.equal((await snapshot(original)).result.html,original,'The pre-cancellation archive is unchanged');
 assert.equal((await access('/api/receipt-snapshots','POST','owner',11)).passed,true,'Historical receipt download remains available');
 // Real signed deposit callbacks identify the invoice through metadata. They
 // reconcile the checkout, never create a second paid entitlement from a body.
 const quoted=await saasStore.createQuote(1,saasSelection('pro'));
 const pending=await saasStore.reserveCheckout(1,quoted.id);
 await saasStore.recordCheckout(1,quoted.id,'route-code','https://checkout.sandbox.pawapay.io/route-code');
 await saasStore.applyProviderResult(pending.checkout_id!,{checkoutId:pending.checkout_id,checkoutCode:'route-code',status:'COMPLETED',amount:String(pending.total_xaf),currency:'XAF',country:'CMR',deposit:{status:'COMPLETED',amount:String(pending.total_xaf),currency:'XAF',country:'CMR'}});
 const paidState=await saasStore.current(1);
 process.env.SAAS_SANDBOX_CALLBACK_ORIGIN='https://isolated-test.replit.dev:3003';
 async function signedDeposit(amount:string){
  const body={depositId:crypto.randomUUID(),status:'COMPLETED',amount,currency:'XAF',country:'CMR',metadata:{invoiceId:quoted.id}};
  const rawBody=Buffer.from(JSON.stringify(body));const created=Math.floor(Date.now()/1000);
  const params=`("@method" "@authority" "@path" "signature-date" "content-digest" "content-type");alg="ecdsa-p256-sha256";keyid="route-test";created=${created};expires=${created+60}`;
  const headers:any={'content-type':'application/json','signature-date':new Date().toISOString(),'content-digest':`sha-512=:${crypto.createHash('sha512').update(rawBody).digest('base64')}:`,'signature-input':`sig-pp=${params}`};
  const base=`"@method": POST\n"@authority": isolated-test.replit.dev:3003\n"@path": /api/saas/sandbox/callback\n"signature-date": ${headers['signature-date']}\n"content-digest": ${headers['content-digest']}\n"content-type": application/json\n"@signature-params": ${params}`;
  headers.signature=`sig-pp=:${crypto.sign('sha256',Buffer.from(base),privateKey).toString('base64')}:`;
  let status=200;let result:any;const res:any={status:(code:number)=>{status=code;return res;},sendStatus:(code:number)=>{status=code;return res;},json:(value:any)=>{result=value;return res;}};
  await handlers.get('POST /api/saas/sandbox/callback')!({method:'POST',path:'/api/saas/sandbox/callback',headers,rawBody,body,is:()=>true,get:()=> 'isolated-test.replit.dev'},res);
  return{status,result};
 }
 assert.equal((await signedDeposit(String(pending.total_xaf)+'.00')).status,200);
 assert.equal((await signedDeposit(String(pending.total_xaf)+'.00')).status,200);
 assert.deepEqual(await saasStore.current(1),paidState,'Duplicate signed deposit notifications never extend the cycle twice');
 assert.equal((await signedDeposit('1.00')).status,409,'Mismatched deposit amount cannot reconcile another invoice');
 delete process.env.SAAS_SANDBOX_CALLBACK_ORIGIN;
 // The compatibility flag does not activate the new schema or provider in production.
 process.env.NODE_ENV='production';assert.equal(saasEnabled(),false);process.env.NODE_ENV='test';
 assert.equal(saasSelection('business',1,0).extraSites,1);
 // A new synthetic account gets Business even while all payments are disabled.
 process.env.SAAS_BILLING_MODE='disabled';process.env.SAAS_BUSINESS_LAUNCH_ENABLED='true';
 process.env.SALES_EMAIL_ENABLED='false';process.env.XPRESSPRO_AUTOMATIC_MAINTENANCE_SUSPENDED='true';process.env.SAAS_DEFERRED_ORGANISATION_IDS='3,100,112,193';
 const runtime=await import('./saas-runtime');
 const createdAt=new Date();
 await testDb.insert(schema.users).values({id:'new-business-owner',email:'business-trial@example.invalid',organisationId:9001});
 await testDb.insert(schema.organisations).values({id:9001,name:'Fictitious Business trial',ownerId:'new-business-owner',createdAt});
 await testDb.insert(schema.sites).values({id:9001,organisationId:9001,name:'Fictitious trial site'});
 const trial=await runtime.saasForOrganisation(9001,'new-business-owner');
 assert.equal(trial?.plan,'business');assert.equal(trial?.phase,'trialing');
 assert.equal(Date.parse(trial!.trialEndsAt!)-createdAt.getTime(),30*86400000);
 assert.equal(runtime.saasEnabled(),false);assert.equal(runtime.saasOrganisationEnabled(9001),false);
 assert.equal(runtime.saasOrganisationAccessEnabled(9001),true);
 for(const id of [3,100,112,193])assert.equal(runtime.saasOrganisationAccessEnabled(id),false);
 assert.deepEqual(await runtime.saasForOrganisation(9001,'new-business-owner'),trial,'Repeated login must not extend the trial');
 let blocked=200;const response:any={status:(c:number)=>{blocked=c;return response;},json:()=>response};
 await handlers.get('POST /api/saas/quote')!({userId:'new-business-owner',organisationId:9001,body:{plan:'pro'}},response);
 assert.equal(blocked,404,'Payment route stays disabled during Business trial');
 console.log('PASS disabled billing: new Business trial exactly 30 days, stable expiry, paid routes disabled, four exclusions retained');
 console.log('PASS SaaS access: archived sites, direct mutation scopes, open staff sessions, premium APIs, standard receipts, atomic site quota and production opt-out');

 // Exercise the registered settings handlers with the authenticated organisation context.
 process.env.SESSION_SECRET = 'isolated-receipt-settings-fixture-secret';
 const { registerRoutes } = await import('../routes');
 const settingsApp = express();
 await registerRoutes(createServer(), settingsApp);
 await pg.exec(`CREATE TABLE security_audit_events (
   organisation_id integer, site_id integer, actor_user_id text, action text, target_type text, target_id text,
   before_state jsonb, after_state jsonb, request_id text, ip_hash text, user_agent text
 )`);
 await testDb.insert(schema.businessSettings).values({ userId: 'owner', businessName: 'Marque enregistrée' });
 async function settingsRequest(method: 'get' | 'put', userId: string, plan?: string, body?: object) {
   const route = settingsApp.router.stack.find((layer: any) => layer.route?.path === '/api/settings' && layer.route.methods[method]).route;
   const req = { session: { userId }, saas: plan ? { plan } : undefined, body, ip: '127.0.0.1', get: () => 'test' };
   let status = 200;
   let result: any;
   const res = { status(code: number) { status = code; return res; }, json(value: any) { result = value; } };
   await route.stack.at(-1).handle(req, res);
   return { status, result };
 }
 for (const plan of [undefined, 'starter']) {
   assert.equal((await settingsRequest('get', 'owner', plan)).result.businessName, 'XpressPro');
   const rename = await settingsRequest('put', 'owner', plan, { businessName: 'Nouvelle marque', city: 'Douala' });
   assert.equal(rename.status, 403);
   assert.equal(rename.result.code, 'SAAS_CUSTOMIZATION_REQUIRED');
 }
 const basic = await settingsRequest('put', 'owner', 'starter', { phone: '000' });
 assert.equal(basic.status, 200);
 assert.equal(basic.result.businessName, 'XpressPro');
 const [stored] = (await query("SELECT business_name, city, phone FROM business_settings WHERE user_id='owner'")).rows;
 assert.equal(stored.business_name, 'Marque enregistrée');
 assert.notEqual(stored.city, 'Douala');
 assert.equal(stored.phone, '000');
 assert.equal((await settingsRequest('get', 'owner', 'pro')).result.businessName, stored.business_name);
 for (const plan of ['pro', 'business']) {
   const rename = await settingsRequest('put', 'owner', plan, { businessName: 'Marque ' + plan });
   assert.equal(rename.status, 200);
   assert.equal(rename.result.businessName, 'Marque ' + plan);
 }
 // The legacy subscription belongs to the owner even when an employee requests a receipt.
 await testDb.insert(schema.plans).values({ id: 781, slug: 'pro', name: 'Pro', price: '15000' });
 await testDb.insert(schema.subscriptions).values({ userId: 'owner', planId: 781 });
 assert.equal((await settingsRequest('get', 'staff')).result.businessName, 'Marque business');
 assert.equal((await settingsRequest('get', 'owner', 'starter')).result.businessName, 'XpressPro');
 assert.equal((await settingsRequest('put', 'owner', 'starter', { businessName: 'Refusé' })).status, 403);
 assert.equal((await settingsRequest('put', 'staff', 'pro', { businessName: 'Refusé' })).status, 403);
 console.log('PASS Starter and legacy settings read/write, preserved paid name, owner and staff plan resolution');
}finally{await pg.close();await pool.end();delete process.env.SAAS_BILLING_MODE;}
