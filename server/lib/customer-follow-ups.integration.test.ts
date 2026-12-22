import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {drizzle} from 'drizzle-orm/pglite';
import {generateDrizzleJson,generateMigration} from 'drizzle-kit/api';
import * as schema from '../../shared/schema';
import {CustomerFollowUps} from './customer-follow-ups';
import {registerCustomerFollowUpRoutes} from './customer-follow-up-routes';
import {followUpInput} from '../../shared/customer-follow-up';
process.env.XPRESSPRO_AUTOMATIC_MAINTENANCE_SUSPENDED='true';
process.env.SAAS_BILLING_MODE='disabled';
process.env.DATABASE_URL='postgresql://unused:unused@127.0.0.1:1/follow_up_isolated';
process.env.SALES_EMAIL_ENABLED='false';
process.env.SAAS_DEFERRED_ORGANISATION_IDS='3,100,112,193';
globalThis.fetch=async()=>{throw Error('NETWORK_FORBIDDEN')};
const {routeFeature}=await import('./saas-access');
const pg=new PGlite(),db=drizzle(pg,{schema});let calls=0;
const store=new CustomerFollowUps({query:async(sql,args)=>{calls++;const r=await pg.query(sql,args);return{rows:r.rows}}});
try{
 for(const sql of await generateMigration(generateDrizzleJson({}),generateDrizzleJson(schema)))await pg.exec(sql);
 await db.insert(schema.users).values([{id:'owner',firstName:'Laure',lastName:'Test'},{id:'employee',firstName:'Marc'},{id:'foreign'}]);
 await db.insert(schema.organisations).values([{id:1,name:'QA',ownerId:'owner'},{id:2,name:'Foreign',ownerId:'foreign'}]);
 await db.insert(schema.sites).values([{id:10,name:'QA',organisationId:1},{id:11,name:'History',organisationId:1},{id:20,name:'Foreign',organisationId:2}]);
 const ago=(n:number)=>new Date(Date.now()-n*86400000);
 await db.insert(schema.customers).values([{id:1,name:'Overdue',phone:'000',address:'Test',siteId:10,visitCount:8,avgDaysBetweenVisits:'10',lastVisitAt:ago(30)},
 {id:2,name:'Foreign',phone:'000',address:'Test',siteId:20,visitCount:8,avgDaysBetweenVisits:'10',lastVisitAt:ago(30)},
 {id:3,name:'Recent',phone:'000',address:'Test',siteId:10,visitCount:8,avgDaysBetweenVisits:'10',lastVisitAt:ago(1)},
 {id:4,name:'Unpriced history',phone:'000',address:'Test',siteId:10,visitCount:8,avgDaysBetweenVisits:'10',lastVisitAt:ago(30)}]);
 await db.insert(schema.orders).values([
  ...[1000,2000,3000].map((amount,i)=>({id:100+i,customerId:1,siteId:10,status:'delivered',totalAmount:String(amount),createdAt:ago(50-i*10)})),
  {id:103,customerId:1,siteId:10,status:'cancelled',totalAmount:'9000000',createdAt:ago(1)},
  {id:104,customerId:1,siteId:20,status:'delivered',totalAmount:'9000000',createdAt:ago(1)},
  {id:105,customerId:1,siteId:10,status:'received',totalAmount:'9000000',createdAt:ago(-10)},
  {id:106,customerId:4,siteId:10,status:'delivered',totalAmount:'500',createdAt:ago(30)},
 ]);
 const before=await db.select().from(schema.customers);const usersBefore=await db.select().from(schema.users);const ordersBefore=await db.select().from(schema.orders);
 const migration=readFileSync('migrations/20261103_customer_follow_ups.sql','utf8');await pg.exec(migration);await pg.exec(migration);
 assert.deepEqual(await db.select().from(schema.customers),before,'migration is additive and repeatable');
 assert.deepEqual(await db.select().from(schema.users),usersBefore);assert.deepEqual(await db.select().from(schema.orders),ordersBefore);
 assert.deepEqual((await store.list([10])).map(c=>c.id),[1,4]);assert.deepEqual(await store.list([]),[]);
 const estimate=(await store.detail([10],1)).customer;
 assert.equal(estimate.averageOrderAmount,2000);
 assert.equal(estimate.monthlyRevenueAtRisk,6000,'individual basket × 30 / interval, excluding cancelled/future/foreign orders');
 assert.equal((await store.detail([10,20],1)).customer.monthlyRevenueAtRisk,6000,'all-sites view does not mix another site into this customer estimate');
 assert.equal((await store.detail([10],4)).customer.monthlyRevenueAtRisk,null,'partial history is unknown, not zero');
 assert.equal((await store.detail([10],3)).customer.monthlyRevenueAtRisk,0,'recent customers have no current revenue at risk');
 assert.deepEqual(await db.select().from(schema.orders),ordersBefore,'estimation reads do not modify orders');
 await assert.rejects(store.detail([10],2),/CUSTOMER_NOT_FOUND/);
 const input={id:crypto.randomUUID(),channel:'call',outcome:'return_planned',note:'Customer plans a return this week.',nextReminderDate:null};
 await assert.rejects(store.record([10],null,1,'owner',input),/SELECT_SITE_REQUIRED/);
 await assert.rejects(store.record([10],10,2,'owner',input),/CUSTOMER_NOT_FOUND/);
 await assert.rejects(store.record([10],10,1,'owner',{...input,nextReminderDate:'2020-01-01'}),/REMINDER_IN_PAST/);
 assert.throws(()=>followUpInput.parse({...input,actorName:'Impersonated',createdAt:'2000-01-01'}));
 assert.throws(()=>followUpInput.parse({...input,note:'x'.repeat(2001)}));
 const saved=await store.record([10],10,1,'owner',input);
 assert.equal(saved.actorName,'Laure Test');assert.ok(saved.createdAt);assert.equal(saved.outcome,'return_planned');
 assert.deepEqual(await store.record([10],10,1,'owner',input),saved,'retry cannot duplicate a contact');
 await assert.rejects(store.record([10],10,1,'owner',{...input,note:'Different payload'}),/FOLLOW_UP_CONFLICT/);
 await assert.rejects(store.record([10],10,1,'employee',input),/FOLLOW_UP_CONFLICT/);
 let detail=await store.detail([10],1);assert.equal(detail.customer.status,'return_planned');assert.equal(detail.events.length,1);
 assert.equal((await store.detail([10],1)).events.length,1,'opening a page never creates a contact');
 const after=new Date(new Date(saved.createdAt).getTime()+1000),now=new Date(after.getTime()+1000);
 await pg.query("INSERT INTO orders(id,customer_id,site_id,status,created_at) VALUES (1,1,10,'cancelled',$1::timestamp)",[after.toISOString()]);
 assert.equal((await store.detail([10],1,now)).customer.status,'return_planned','a cancelled order is not a confirmed return');
 await pg.query("INSERT INTO orders(id,customer_id,site_id,status,created_at) VALUES (2,1,20,'received',$1::timestamp)",[after.toISOString()]);
 assert.equal((await store.detail([10],1,now)).customer.status,'return_planned','a foreign-site order cannot confirm a return');
 await pg.query("INSERT INTO orders(id,customer_id,site_id,status,created_at) VALUES (3,1,10,'received',$1::timestamp)",[after.toISOString()]);
 assert.equal((await store.detail([10],1,new Date(saved.createdAt))).customer.status,'return_planned','future orders cannot confirm a return');
 assert.equal((await store.detail([10],1,now)).customer.status,'returned');
 assert.equal((await store.detail([10],1,now)).customer.daysSinceLastVisit,0,'a confirmed fresh return cannot display a stale absence');
 assert.equal((await store.detail([10],1,now)).customer.atRisk,false);assert.ok((await store.list([10],now)).some(c=>c.status==='returned'),'returned contacts remain in history');
 assert.equal((await store.detail([10],1,now)).customer.monthlyRevenueAtRisk,0,'a confirmed return removes the current opportunity without erasing history');
 await pg.exec("SET TIME ZONE 'Africa/Douala'");assert.equal((await store.detail([10],1,now)).customer.status,'returned','UTC order timestamps are compared correctly in the business timezone');
 const nextDay=new Date(Date.now()+2*86400000).toISOString().slice(0,10);
 const employeeEvent=await store.record([10],10,1,'employee',{...input,id:crypto.randomUUID(),outcome:'unavailable',note:'Fictional customer unavailable; call back later.',nextReminderDate:nextDay});
 assert.equal(employeeEvent.nextReminderDate,nextDay);assert.equal(employeeEvent.actorName,'Marc');
 await pg.query("DELETE FROM users WHERE id='employee'");
 assert.ok((await store.detail([10],1)).events.some(e=>e.id===employeeEvent.id&&e.actorName==='Marc'),'removing a staff account retains the immutable audit name');
 assert.deepEqual(await db.select().from(schema.customers),before,'no denormalized customer fields changed');
 assert.equal(routeFeature('/api/customer-follow-ups','GET'),'reports');assert.equal(routeFeature('/api/customer-follow-ups/1/events','POST'),'reports');
 const routes=new Map<string,any[]>();const app:any={get:(p:string,...f:any[])=>routes.set('GET '+p,f),post:(p:string,...f:any[])=>routes.set('POST '+p,f)};
 let plan='starter';const auth=(req:any,res:any,next:any)=>req.userId?next():res.status(401).json({code:'AUTH_REQUIRED'});
 registerCustomerFollowUpRoutes(app,auth as any,store,async()=>plan);
 async function request(key:string,req:any){const response:any={code:200,value:null,status(c:number){this.code=c;return this},json(value:any){this.value=value;return this}};let next=false;const [a,b]=routes.get(key)!;a(req,response,()=>next=true);if(next)await b(req,response);return response;}
 const req={siteScope:[10],siteId:10,userId:'owner',params:{id:'1'},body:input};const n=calls;
 assert.equal((await request('GET /api/customer-follow-ups',req)).code,403);
 assert.equal((await request('GET /api/customer-follow-ups/:id',req)).code,403);
 assert.equal((await request('POST /api/customer-follow-ups/:id/events',req)).code,403);
 assert.equal(calls,n,'Starter refusal occurs before reading the customer list');
 assert.equal((await request('GET /api/customer-follow-ups',{...req,userId:null})).code,401);
 plan='pro';assert.equal((await request('GET /api/customer-follow-ups',req)).code,200);
 assert.equal((await request('GET /api/customer-follow-ups/:id',{...req,params:{id:'2'}})).code,404);
 plan='business';assert.equal((await request('POST /api/customer-follow-ups/:id/events',{...req,siteId:null})).code,400);
 assert.equal((await request('GET /api/customer-follow-ups',req)).code,200);
 // The enhanced workspace must also read legacy rows before the time migration.
 const rich={...req,query:{relations:'1'}};
 const snapshot=await request('GET /api/customer-follow-ups',rich);
 assert.equal(snapshot.code,200);
 assert.equal(snapshot.value.length,3);
 assert.equal(snapshot.value.find((c:any)=>c.id===1).relations.orders.balance,6000);
 const timeSql=readFileSync('migrations/20261222_customer_reminder_time.sql','utf8');
 await pg.exec(timeSql);await pg.exec(timeSql);
 const timed={...input,id:crypto.randomUUID(),nextReminderDate:nextDay,nextReminderAt:nextDay+'T10:30:00+01:00'};
 const reminder=await store.record([10],10,1,'owner',timed);
 assert.equal(reminder.nextReminderAt,nextDay+'T09:30:00.000Z');
 assert.equal(reminder.id,(await store.record([10],10,1,'owner',timed)).id);
 await assert.rejects(store.record([10],10,1,'owner',{...timed,nextReminderAt:null}),/FOLLOW_UP_CONFLICT/);
 assert.throws(()=>followUpInput.parse({...timed,nextReminderDate:null}));
 await assert.rejects(store.record([10],10,1,'owner',timed,new Date(nextDay+'T12:15:00Z')),/REMINDER_IN_PAST/);
 await db.insert(schema.orders).values([
   {id:202,orderReference:'XP-26-TEST',customerId:3,siteId:10,status:'ready',readyAt:ago(2),totalAmount:'8000',paymentStatus:'partial',createdAt:ago(3)},
   {id:203,customerId:3,siteId:10,status:'ready',totalAmount:'5000',createdAt:ago(1)},
   {id:204,customerId:3,siteId:10,status:'cancellation_requested',totalAmount:'100000',createdAt:ago(4)},
   {id:205,customerId:3,siteId:20,status:'ready',totalAmount:'40000',createdAt:ago(4)},
 ]);
 await db.insert(schema.garmentItems).values({orderId:203,itemName:'Test',returnedForTreatment:true});
 await db.insert(schema.payments).values({orderId:202,amount:'3500',method:'Cash'});
 await db.insert(schema.subscriptionPlans).values({id:10,organisationId:1,name:'Test Plan',billingCycle:'monthly',durationDays:30,recurringPrice:'10000'});
 await db.insert(schema.customerSubscriptions).values({customerId:3,organisationId:1,subscriptionPlanId:10,membershipNumber:'MEM-QA',startDate:ago(25).toISOString().slice(0,10),expiryDate:nextDay});
 const profile=async(custom?:Record<string,string>)=>(await request('GET /api/customer-follow-ups/:id',{
   ...rich,params:{id:'3'},...(custom?{customTeamSite:10,teamProfile:{permissions:custom}}:{})
 })).value.customer.relations;
 const full=await profile();
 assert.equal(full.orders.count,2);assert.equal(full.orders.balance,4500);
 assert.equal(full.orders.paid,3500);assert.equal(full.orders.ready,1);
 assert.equal(full.orders.firstReady.orderReference,'XP-26-TEST');assert.equal(full.membership.expiry,nextDay);
 const restricted=await profile({customers:'read',orders:'read'});
 assert.equal(restricted.orders.balance,undefined);assert.equal(restricted.orders.firstReady.balance,null);
 assert.equal(restricted.membership,undefined);assert.equal((await profile({})).orders,undefined);
 const client=(await request('GET /api/customer-follow-ups/:id',rich)).value;
 assert.equal(client.customer.nextReminderAt,reminder.nextReminderAt);
 assert.equal(client.events.find((e:any)=>e.id===employeeEvent.id).nextReminderAt,null);
 const {pool}=await import('../db');await pool.end();
 console.log('PASS follow-up workspace: repeatable additive migration, scoped SQL, audit identity and timestamp, strict input, duplicate retry, immutable customer data, actual-order return, cancelled/future/foreign refusal, Starter/API/auth boundaries and all-sites read-only; no production/network/email');
}finally{await pg.close()}
