import test from "node:test";
import assert from "node:assert/strict";
import {createApiClient} from "../src/api-client.mjs";
const json = (data,status=200) => new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json"}});

test("API adapter requires an explicit secure or loopback destination",()=>{
  for(const baseUrl of ["http://example.com","https://user:password@example.com","https://example.com?token=x","file:///tmp/service"]){
    assert.throws(()=>createApiClient({baseUrl}));
  }
  assert.doesNotThrow(()=>createApiClient({baseUrl:"http://127.0.0.1:8787"}));
});
test("anonymous adapter refuses private requests without making a network call",async()=>{
  let called=false;const api=createApiClient({baseUrl:"http://localhost:8787",fetchImpl:async()=>{called=true;return json({});}});
  await assert.rejects(()=>api.listPings(),{code:"authentication_required"});
  assert.equal(called,false);
});
test("authentication token stays in memory and is attached only after verification",async()=>{
  const calls=[];const api=createApiClient({baseUrl:"http://localhost:8787",fetchImpl:async(url,opts)=>{
    calls.push({url,opts});return url.endsWith("/verify")?json({token:"test-session",account:{id:"account-1"}}):json({pings:[]});
  }});
  const result=await api.verifyOtp("challenge","654321","Example");
  assert.equal(result.token,undefined);
  assert.equal(calls[0].opts.headers.Authorization,undefined);
  await api.listPings();
  assert.equal(calls[1].opts.headers.Authorization,"Bearer test-session");
  assert.equal(calls[1].opts.credentials,"omit");
  api.clearSession();
  assert.equal(api.hasSession(),false);
  await assert.rejects(()=>api.me(),{code:"authentication_required"});
});
test("expired session clears locally and preserves field error codes",async()=>{
  const api=createApiClient({baseUrl:"http://localhost:8787",fetchImpl:async(url)=>url.endsWith("/verify")?json({token:"old"}):json({error:"session_expired",fields:["session"]},401)});
  await api.verifyOtp("challenge","654321");
  await assert.rejects(()=>api.me(),{status:401,code:"session_expired",fields:["session"]});
  assert.equal(api.hasSession(),false);
});
test("clearing a session during verification prevents a late response from signing in",async()=>{
  let resolve;const api=createApiClient({baseUrl:"http://localhost:8787",fetchImpl:()=>new Promise(r=>{resolve=r;})});
  const pending=api.verifyOtp("challenge","654321");
  api.clearSession();resolve(json({token:"late"}));
  await assert.rejects(()=>pending,{code:"authentication_superseded"});
  assert.equal(api.hasSession(),false);
});
