import test from "node:test";
import assert from "node:assert/strict";
import { request, createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createApp } from "../server.js";
import { readConfig } from "../server-utils.js";
import { readSupportConfig, installSupportAgent } from "../support-agent.js";

const reference = "QB-DEMO-APPROVED-TEST";
const env = { PORT:"8000",HOST:"127.0.0.1",NODE_ENV:"development",SUPABASE_URL:"https://fictional-test.supabase.co",
  SUPABASE_PUBLISHABLE_KEY:"sb_publishable_fictional",SUPABASE_SECRET_KEY:"sb_secret_fictional",SESSION_SECRET:"a".repeat(96),
  SUPPORT_AGENT_ENABLED:"true",SUPPORT_AGENT_SECRET:"b".repeat(64),SUPPORT_DEMO_ORDER_REFERENCE:reference };

test("support configuration is disabled by default and requires separate strong-format credentials and one reference", () => {
  assert.deepEqual(readSupportConfig({}),{enabled:false});
  assert.deepEqual(readSupportConfig({SUPPORT_AGENT_ENABLED:"false",SUPPORT_AGENT_SECRET:"bad"}),{enabled:false});
  assert.equal(readConfig(env).supportAgent.orderReference,reference);
  for (const change of [{SUPPORT_AGENT_ENABLED:"yes"},{NODE_ENV:"production"},{HOST:"0.0.0.0"},
    {SUPPORT_AGENT_SECRET:"short"},{SUPPORT_AGENT_SECRET:"x".repeat(64)}, {SUPPORT_AGENT_SECRET:"a".repeat(96)},
    {SUPPORT_AGENT_SECRET:"b".repeat(64),N8N_WEBHOOK_SECRET:"b".repeat(64)},
    {SUPPORT_DEMO_ORDER_REFERENCE:""},{SUPPORT_DEMO_ORDER_REFERENCE:"QB-DEMO-1\nPRIVATE"},
    {SUPPORT_DEMO_ORDER_REFERENCE:"x".repeat(81)}]) {
    assert.throws(()=>readSupportConfig({...env,...change}),error=>!error.message.includes("PRIVATE"));
  }
});

async function fixture(t,{enabled=true}={}) {
  const calls=[];
  const state={status:"pending",failure:false,result:undefined};
  const server=createApp(readConfig({...env,SUPPORT_AGENT_ENABLED:String(enabled)}),{fetchImpl:async(url,options)=>{
    calls.push({url,options});
    if (url.includes("/rest/v1/meals?")) {
      assert.equal(options.headers.apikey,env.SUPABASE_PUBLISHABLE_KEY);
      assert(url.includes("is_available=eq.true"));
      return {ok:true,json:async()=>[{id:"classic-burger",name:"Classic Burger",description:"Fictional burger.",category:"Burgers",image_reference:"assets/images/classic-burger.jpg",price_fcfa:2500,is_available:true}]};
    }
    assert(url.endsWith("/rpc/quickbite_support_demo_order_status"));
    assert.equal(options.headers.apikey,env.SUPABASE_SECRET_KEY);
    assert.equal(options.method,"POST");
    assert.deepEqual(JSON.parse(options.body),{p_order_reference:reference});
    assert(!Object.values(options.headers).includes(env.SUPPORT_AGENT_SECRET));
    if(state.failure) throw new Error("PRIVATE DATABASE DETAILS");
    return {ok:true,json:async()=>state.result===undefined?{order_reference:reference,status:state.status,simulated:true,
      recipient_name:"PRIVATE NAME",confirmation_token_hash:"PRIVATE TOKEN"}:state.result};
  }}).listen(0,"127.0.0.1");
  await new Promise(resolve=>server.once("listening",resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  function send(path,{method="GET",secret=env.SUPPORT_AGENT_SECRET,body,host="localhost:8000"}={}) {
    return new Promise((resolve,reject)=>{
      const encoded=body===undefined?undefined:JSON.stringify(body);
      const req=request({hostname:"127.0.0.1",port:server.address().port,path,method,headers:{Host:host,
        ...(secret===null?{}:{"X-QuickBite-Support-Secret":secret}),
        ...(encoded===undefined?{}:{Origin:"http://localhost:8000","Content-Type":"application/json","Content-Length":Buffer.byteLength(encoded)})}},res=>{
        let raw="";res.on("data",part=>raw+=part);res.on("end",()=>{let json;try{json=JSON.parse(raw);}catch{}resolve({status:res.statusCode,headers:res.headers,json,raw});});
      });
      req.setTimeout(5000,()=>req.destroy(new Error("Local test timeout")));req.on("error",reject);req.end(encoded);
    });
  }
  return {send,calls,state,path:`/api/support/demo-order-status?order_reference=${reference}`};
}

test("disabled support tool returns 404 without database access or sessions",async t=>{
  const f=await fixture(t,{enabled:false});
  const result=await f.send(f.path);
  assert.equal(result.status,404);assert.equal(f.calls.length,0);assert(!result.headers["set-cookie"]);
});

test("public catalogue remains available without a support secret and uses current available database meals",async t=>{
  const f=await fixture(t);
  const result=await f.send("/api/meals",{secret:null});
  assert.equal(result.status,200);assert.equal(result.json[0].price_fcfa,2500);assert.equal(result.json[0].is_available,true);
});

test("numeric IPv4 host permits exactly the two GET tools and preserves support authentication",async t=>{
  const f=await fixture(t);
  const host="127.0.0.1:8000";
  const catalogue=await f.send("/api/meals",{host,secret:null});
  assert.equal(catalogue.status,200);assert.equal(catalogue.json[0].price_fcfa,2500);
  assert.equal((await f.send(f.path,{host,secret:null})).status,401);
  assert.equal((await f.send(f.path,{host,secret:"wrong"})).status,401);
  const approved=await f.send(f.path,{host});
  assert.equal(approved.status,200);assert.deepEqual(approved.json,{order_reference:reference,status:"pending",simulated:true});
  assert.equal(approved.headers["cache-control"],"no-store");assert(!approved.headers["set-cookie"]);
  assert.equal((await f.send("/api/support/demo-order-status?order_reference=QB-DEMO-OTHER",{host})).status,404);
});

test("numeric host exception does not extend to pages, sessions, writes or administrator APIs",async t=>{
  const f=await fixture(t);
  const host="127.0.0.1:8000";
  for(const path of ["/","/admin.html","/api/admin/orders","/api/checkout-state","/api/support/demo-order-status/","/api/meals/"]) {
    assert.equal((await f.send(path,{host})).status,400);
  }
  for(const [path,method]of [[f.path,"POST"],[f.path,"PATCH"],[f.path,"DELETE"],["/api/session","POST"],["/api/orders","POST"],["/api/meals","POST"]]) {
    assert.equal((await f.send(path,{host,method,body:{}})).status,400);
  }
  assert.equal(f.calls.length,0);
});

test("tool host allowlist rejects other hosts, ports, IPv6 and deceptive localhost suffixes",async t=>{
  const f=await fixture(t);
  for(const host of ["evil.example:8000","localhost.evil.example:8000","127.0.0.1.evil.example:8000","127.0.0.1:9000","127.0.0.1","[::1]:8000","192.0.2.1:8000"]) {
    assert.equal((await f.send("/api/meals",{host})).status,400);
    assert.equal((await f.send(f.path,{host})).status,400);
  }
  assert.equal(f.calls.length,0);
});

test("disabled support remains inaccessible through the numeric loopback hostname",async t=>{
  const f=await fixture(t,{enabled:false});
  assert.equal((await f.send(f.path,{host:"127.0.0.1:8000"})).status,404);
  assert.equal(f.calls.length,0);
});

test("native fetch reaches both tools over numeric IPv4 URLs without overriding the Host header",async t=>{
  let app;
  const server=createServer((req,res)=>app(req,res)).listen(0,"127.0.0.1");
  await new Promise(resolve=>server.once("listening",resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const port=server.address().port;
  app=createApp(readConfig({...env,PORT:String(port)}),{fetchImpl:async url=>({ok:true,json:async()=>url.includes("/rest/v1/meals?")
    ? [{id:"classic-burger",price_fcfa:2500,is_available:true}]
    : {order_reference:reference,status:"pending",simulated:true}})});
  assert.equal(server.address().address,"127.0.0.1");
  const catalogue=await fetch(`http://127.0.0.1:${port}/api/meals`);
  assert.equal(catalogue.status,200);assert.equal((await catalogue.json())[0].price_fcfa,2500);
  const result=await fetch(`http://127.0.0.1:${port}/api/support/demo-order-status?order_reference=${reference}`,{
    headers:{"X-QuickBite-Support-Secret":env.SUPPORT_AGENT_SECRET}});
  assert.equal(result.status,200);assert.deepEqual(await result.json(),{order_reference:reference,status:"pending",simulated:true});
});

test("support tool requires the header; a secret in a query parameter cannot authenticate",async t=>{
  const f=await fixture(t);
  for(const path of [f.path,`${f.path}&secret=${"c".repeat(64)}`]) assert.equal((await f.send(path,{secret:null})).status,401);
  assert.equal((await f.send(f.path,{secret:"wrong"})).status,401);
  assert.equal(f.calls.length,0);
});

test("only the approved reference reaches SQL; missing/repeated/injected queries fail",async t=>{
  const f=await fixture(t);
  for(const path of ["/api/support/demo-order-status",`${f.path}&order_reference=QB-DEMO-OTHER`,`${f.path}&other=1`,
    "/api/support/demo-order-status?order_reference=", "/api/support/demo-order-status?order_reference=%27%20OR%201%3D1"]) assert.equal((await f.send(path)).status,400);
  assert.equal((await f.send("/api/support/demo-order-status?order_reference=QB-DEMO-OTHER")).status,404);
  assert.equal(f.calls.length,0);
});

test("approved tool returns exactly three fields and fresh statuses with no-store and no cookies",async t=>{
  const f=await fixture(t);
  for(const status of ["pending","preparing","out_for_delivery","delivered","cancelled"]){
    f.state.status=status;
    const result=await f.send(f.path);
    assert.equal(result.status,200);assert.deepEqual(result.json,{order_reference:reference,status,simulated:true});
    assert.equal(result.headers["cache-control"],"no-store");assert(!result.headers["set-cookie"]);
    assert(!result.raw.includes("PRIVATE"));assert(!result.raw.includes(env.SUPPORT_AGENT_SECRET));
  }
  assert.equal(f.calls.length,5);
});

test("support tool cannot write orders or authorize admin/guest endpoints",async t=>{
  const f=await fixture(t);
  for(const method of ["POST","PATCH","DELETE","PUT"]){
    const result=await f.send(f.path,{method,body:{status:"cancelled"}});
    assert.equal(result.status,405);assert.equal(result.headers.allow,"GET");
  }
  assert.equal((await f.send("/api/admin/orders")).status,401);
  assert.equal((await f.send("/api/orders/33333333-3333-4333-8333-333333333333")).status,401);
  assert.equal(f.calls.length,0);
});

test("missing orders, unexpected records and upstream failures never expose data",async t=>{
  const f=await fixture(t);
  f.state.result=null;assert.equal((await f.send(f.path)).status,404);
  for(const result of [{order_reference:"QB-DEMO-OTHER",status:"pending",simulated:true},
    {order_reference:reference,status:"refunded",simulated:true},{order_reference:reference,status:"pending",simulated:false}]){
    f.state.result=result;assert.equal((await f.send(f.path)).status,503);
  }
  f.state.failure=true;const failure=await f.send(f.path);
  assert.equal(failure.status,503);assert(!failure.raw.includes("PRIVATE"));
});

test("support limiter bounds repeated requests without touching the database",async t=>{
  const f=await fixture(t);
  for(let n=0;n<30;n++) assert.equal((await f.send(f.path,{secret:"wrong"})).status,401);
  const limited=await f.send(f.path);assert.equal(limited.status,429);assert(limited.headers["retry-after"]);assert.equal(f.calls.length,0);
});

test("non-loopback support access is denied before authentication or database calls",async()=>{
  let handler;installSupportAgent({all:(path,fn)=>{handler=fn;}},{supportAgent:readSupportConfig(env)},{fetchImpl:()=>assert.fail("Unexpected database read")});
  const res={set(){return this;},status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
  await handler({socket:{remoteAddress:"192.0.2.1"}},res);assert.equal(res.code,404);
});

test("support SQL grants only backend execution and selects a minimal simulated projection",async()=>{
  const sql=await readFile(new URL("../supabase/13_support_demo_status.sql",import.meta.url),"utf8");
  assert.match(sql,/STABLE SECURITY DEFINER SET search_path = pg_catalog/);
  assert.match(sql,/TO service_role, quickbite_backend/);
  assert(!/\b(INSERT|UPDATE|DELETE|CREATE POLICY)\b/i.test(sql));
  for(const privateField of ["recipient_name","recipient_phone","delivery_address","confirmation_token_hash"]) assert(!sql.includes(privateField));
});
