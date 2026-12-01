import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {deploymentGate} from '../server/analysis-quota.mjs';
import {createAnalysisMiddleware, readAnalysisConfig, analyzeWithOpenAI} from '../server/contract-analysis.mjs';
import {Readable} from 'node:stream';

test('服务商、端点、密钥和处理说明成组选择，禁止将 OpenAI 密钥隐式送到其他服务商',async()=>{
  for (const [provider,host] of [['deepseek','api.deepseek.com'],['qwen','dashscope.aliyuncs.com'],['gemini','generativelanguage.googleapis.com']]) {
    const base={LLM_PROVIDER:provider,LLM_MODEL:'test-model',LLM_RETENTION_NOTICE:'运营者按账户条款填写的处理说明。'};
    assert.equal(readAnalysisConfig({...base,OPENAI_API_KEY:'another-provider'}).apiKey,'');
    assert.equal(readAnalysisConfig({...base,LLM_API_KEY:'x',LLM_RETENTION_NOTICE:''}).apiKey,'');
    assert.equal(readAnalysisConfig({...base,LLM_API_KEY:'x',LLM_BASE_URL:'https://bad.test/v1'}).apiKey,'');
    const config=readAnalysisConfig({...base,LLM_API_KEY:'synthetic'});
    let calls=0;
    await analyzeWithOpenAI({scope:'excerpt',segments:[],promises:[]},config,{fetchImpl:async(url:string,opts:RequestInit)=>{
      calls++;assert.equal(new URL(url).hostname,host);
      assert.equal(JSON.parse(String(opts.body)).store,undefined);
      return Response.json({choices:[{finish_reason:'stop',message:{content:'{"candidates":[]}'}}]});
    }});
    assert.equal(calls,1);
  }
});

test('独立接口同源授权、设备与全站配额，重试不重复计数，重启后保留',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'jujian-quota-'));
 const origin='https://tenant.example';
 const env={JUJIAN_ORIGIN:origin,JUJIAN_DEVICE_DAILY:'1',JUJIAN_DAILY_LIMIT:'2',JUJIAN_QUOTA_DB:join(dir,'daily.db')};
 let gate=deploymentGate(env), calls=0;
 const conf={model:'fake',apiKey:'fake'};
 function handler(){return createAnalysisMiddleware({gate,config:conf,fetchImpl:async()=>{
   calls++; return Response.json({choices:[{finish_reason:'stop',message:{content:'{"candidates":[]}'}}]});
 }});}
 let serve=handler();
 async function request(method:string,body?:any,cookie?:string,source=origin){
   const headers:any={host:'tenant.example',origin:source,'content-type':'application/json',cookie};
   const req=Object.assign(Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]),{method,url:'/api/contract-analysis',headers,socket:{remoteAddress:'127.0.0.1'}});
   let status=0, reply:any, setCookie='';
   await serve(req,{setHeader(_name:string,value:string){setCookie=value.split(';')[0];},writeHead(s:number){status=s;},end(s:string){reply=JSON.parse(s);}},()=>assert.fail());
   return {status,reply,setCookie};
 }
 try {
   const alice=await request('GET'), bob=await request('GET');
   assert.notEqual(alice.setCookie,bob.setCookie);
   const data={requestId:'r1',scope:'excerpt',confirmed:true,policyVersion:alice.reply.policyVersion,segments:[{id:'s1',text:'示例'}],promises:[]};
   assert.equal((await request('POST',data,alice.setCookie,'https://other.example')).status,403);
   assert.equal((await request('POST',data)).status,403);
   assert.equal((await request('POST',data,alice.setCookie)).status,200);
   assert.equal((await request('POST',data,alice.setCookie)).status,200);
   assert.equal((await request('POST',{...data,requestId:'r2'},alice.setCookie)).status,429);
   assert.equal((await request('POST',data,bob.setCookie)).status,200);
   assert.equal(calls,2);
   gate.close();gate=deploymentGate(env);serve=handler();
   const third=await request('GET');
   assert.equal((await request('POST',data,third.setCookie)).status,429);
   assert.equal((await request('POST',data,alice.setCookie)).status,429);
 } finally {gate.close();await rm(dir,{recursive:true,force:true});}
});
