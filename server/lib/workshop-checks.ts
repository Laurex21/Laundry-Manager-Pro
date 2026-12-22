import assert from "node:assert/strict";
import type { PGlite } from "@electric-sql/pglite";
import type { Pool } from "pg";
import { readFileSync } from "node:fs";

type Call = (actor: string,path: string,expected: number,body?: object,site?: number|null,query?: object)=>Promise<any>;
export async function testWorkshop(call: Call, pg: PGlite, pool: Pool) {
  // Use the same isolated database and authenticated route harness as the cancellation tests.
  const migration=readFileSync("migrations/20261222_workshop_assignments.sql","utf8");
  await pg.exec(migration);
  await pg.exec(migration);
  await pg.exec(`INSERT INTO orders(id,site_id,customer_id,status,created_by_employee_id,intake)
    VALUES (101,10,1,'sorting',1,'{"lines":[{"quantity":"3","unit":"kg","express":true},{"quantity":"2","unit":"piece"}]}'),
           (102,10,1,'stain_treatment',null,null),(103,10,1,'drying',null,null),
           (104,10,1,'received',null,null),(105,10,1,'ready',null,null);
    INSERT INTO machines(id,site_id,user_id,name,type,capacity_kg,status)
    VALUES (201,10,'owner','L1','washer',8,'active'),(202,10,'owner','S1','dryer',10,'active'),
    (203,10,'owner','Maintenance','washer',8,'maintenance');
    CREATE UNIQUE INDEX IF NOT EXISTS idx_one_active_cycle_per_machine ON production_cycles(machine_id) WHERE status IN ('preparing','running');`);
  const exec = async (sql:string,args:unknown[]=[])=>{
    const result=await pg.query(sql,args);
    return {...result,rowCount:result.rows.length||result.affectedRows};
  };
  const oldConnect=pool.connect, oldQuery=pool.query;
  Object.assign(pool,{connect:async()=>({query:exec,release(){}}),query:exec});
  try {
    const read=(actor:string)=>call(actor,"/api/workshop",200,undefined,10,{site:10});
    const admin=await read("owner");
    const order=(board:any,id=101)=>board.orders.find((x:any)=>x.id===id);
    assert.equal(order(admin).express,true);
    assert.equal(Number(order(admin).kg),3);
    assert.equal(Number(order(admin).pieces),2);
    assert(!order(admin,5));
    assert(!("totalAmount" in order(admin)));
    const op=(await read("operator"));
    const me=op.employees.find((e:any)=>e.mine);
    assert(me && !op.canAssign && admin.canAssign);
    assert(!op.employees.some((e:any)=>e.name==="Autre agence"));
    assert.deepEqual(Object.keys(me).sort(),["id","mine","name"]);
    assert.deepEqual((await read("custom")).employees,[]);
    await call("owner","/api/workshop",403,undefined,10,{site:11});
    const assign="/api/workshop/assignments";
    const body={siteId:10,employeeId:me.id,orders:[{id:101,version:null},{id:102,version:null}]};
    for(const role of ["operator","custom"]) await call(role,assign,403,body);
    await call("manager",assign,403,{...body,siteId:11},11);
    await call("owner",assign,409,{...body,employeeId:9999});
    await call("owner",assign,409,{...body,orders:[...body.orders,{id:5,version:null}]});
    await call("owner",assign,409,{...body,orders:[{id:105,version:null}]});
    assert.equal((await call("manager",assign,200,body)).changed,2);
    await call("owner",assign,409,body);
    const after=order(await read("operator"));
    assert.equal(after.employeeId,me.id);
    await call("owner",assign,200,{...body,employeeId:null,orders:[{id:101,version:after.version}]});
    assert.equal(order(await read("owner")).employeeId,null);
    assert.equal((await pg.query<any>("SELECT created_by_employee_id FROM orders WHERE id=101")).rows[0].created_by_employee_id,1);
    await pg.exec(`UPDATE orders SET requires_garment_verification=true WHERE id IN (101,105);
      INSERT INTO garment_items (id,order_id,item_name,quantity) VALUES
        (301,105,'Chemise',3),(302,105,'Pantalon',1),(303,101,'Robe',1),(304,104,'Tunique',2);`);
    const garment = (id:number,action:string)=>"/api/garment-items/"+id+"/"+action;
    const check = (id:number,quantity:number,phase="quality",code=200,actor="operator",previous?:number)=>
      call(actor,garment(id,"verification"),code,{phase,quantity,expectedQuantity:previous});
    const flag = (id:number,code=200)=>call("operator",garment(id,"return"),code,{returnStage:"ironing",returnNotes:"Pli à reprendre"});
    const resolve = (id:number,code=200)=>call("manager",garment(id,"resolve"),code,{});
    await check(303,1,"quality",409);
    await check(301,1,"quality",403,"custom");
    await check(301,1,"quality",200,"operator",0);
    await check(301,2,"quality",409,"manager",0);
    await check(301,2,"handover");
    await check(302,1);
    const ready=()=>read("owner").then(b=>order(b,105));
    const progress=await ready();
    assert.deepEqual([progress.garmentCount,progress.handoverCount,progress.qualityCount],[4,2,2]);
    const bulk="/api/workshop/105/check-all";
    const counts={siteId:10,phase:"quality",lines:[{id:301,quantity:3,expectedQuantity:1},{id:302,quantity:1,expectedQuantity:1}]};
    await call("custom",bulk,403,counts);
    await call("manager",bulk,403,{...counts,siteId:11});
    await call("operator",bulk,409,{...counts,lines:counts.lines.slice(0,1)});
    await call("operator",bulk,409,{...counts,lines:[counts.lines[0],{...counts.lines[1],expectedQuantity:0}]});
    assert.equal((await ready()).qualityCount,2);
    assert.equal((await call("manager",bulk,200,counts)).changed,1);
    assert.deepEqual((await pg.query("SELECT quality_checked_by FROM garment_items WHERE order_id=105 ORDER BY id")).rows.map((x:any)=>x.quality_checked_by),["manager","operator"]);
    assert.equal((await ready()).handoverCount,2);
    await flag(301);
    await call("owner",bulk,409,{...counts,lines:[{...counts.lines[0],expectedQuantity:0},counts.lines[1]]});
    await flag(301,409);
    await check(301,2,"quality",409);
    const flagged=await ready();
    assert.deepEqual([flagged.reworkCount,flagged.qualityCount,flagged.handoverCount],[3,1,0]);
    await call("operator","/api/orders/105/deliver",409,{});
    await resolve(301);
    await resolve(301,409);
    assert.equal((await ready()).rework,false);
    await check(301,2);
    await flag(304);
    await call("operator","/api/orders/104/deliver",409,{});
    await call("operator","/api/orders/104/status",409,{status:"delivered"});
    await resolve(304);
    const path="/api/production-cycles";
    const create=(machineId:number,stage:string,code=201)=>call("manager",path,code,{machineId,stage,plannedDurationMinutes:35});
    const candidates=()=>call("manager",path+"/candidates",200);
    const load=(id:number,orderId:number,weightKg:number,code=200)=>call("manager",path+"/"+id+"/orders",code,{orderId,weightKg});
    const run=(id:number,action:string,code=200)=>call("manager",path+"/"+id+"/"+action,code,{});
    await create(203,"washing",400);
    await call("operator",path,403,{machineId:201,stage:"washing"});
    await call("owner","/api/orders/101/status",409,{status:"washing",machineId:203});
    const wash=(await create(201,"washing")).id;
    await create(201,"washing",409);
    await call("owner","/api/machines/201/usage",409,{weightProcessed:1});
    await call("owner","/api/orders/104/status",409,{status:"washing",machineId:202});
    await call("owner","/api/orders/104/status",409,{status:"washing",machineId:201});
    await load(wash,101,3);
    await flag(303,409);
    await load(wash,102,6,400);
    await load(wash,102,5);
    await call("owner","/api/machines/201",409,{status:"maintenance"});
    await call("owner","/api/orders/101/status",409,{status:"drying"});
    await pg.exec("UPDATE machines SET status='maintenance' WHERE id=201");
    await run(wash,"start",409);
    await pg.exec("UPDATE machines SET status='active' WHERE id=201");
    await run(wash,"start");
    assert(!(await candidates()).some((x:any)=>x.id===101));
    await run(wash,"complete");
    await run(wash,"complete",409);
    assert.equal(order(await read("manager")).waitingForDryer,true);
    assert.equal(order(await read("manager"),103).waitingForDryer,false);
    assert((await candidates()).some((x:any)=>x.id===101&&x.waitingForDryer));
    const dry=(await create(202,"drying")).id;
    await load(dry,103,2,400);
    await load(dry,101,3);
    await run(dry,"start");
    await run(dry,"complete");
    assert.equal(order(await read("operator")).status,"ironing");
    await check(303,1,"handover",409);
    await check(303,1);
    await call("operator","/api/orders/105/deliver",200,{});
    await flag(301,409);
    assert.equal(await ready(),undefined);
    console.log("Atelier: partial counts, concurrent editing, rework, legacy orders and delivery passed");
    assert.equal((await pg.query("SELECT * FROM machine_usage WHERE machine_id IN (201,202)")).rows.length,2);
    await call("owner","/api/orders/104/status",409,{status:"washing",machineId:201,weightProcessed:"9"});
    await call("owner","/api/orders/104/status",200,{status:"washing",machineId:201,weightProcessed:"3"});
    assert.equal((await pg.query("SELECT * FROM machine_usage WHERE order_id=104")).rows.length,1);
    console.log("Atelier: assignment conflicts, agency isolation, roles, machine availability and wash-to-dry workflow passed");
  } finally {pool.connect=oldConnect;pool.query=oldQuery}
}
