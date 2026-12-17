import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {parseEnv} from 'node:util';
import {modelConfig,modelUpdated} from '../src/web/model-config.js';

test('local model settings preserve other values, mask keys and require a new key for a changed address',async t=>{
  const root=mkdtempSync(join(process.env.PI_SCRATCH_DIR||tmpdir(),'xm-conf-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const file=join(root,'.env');
  writeFileSync(file,'# keep\r\nOTHER=ok\r\nAI_KEY=\r\n');
  let updates=0,status='已停止';
  const control=action=>{if(action===modelUpdated)updates++;return {status};};
  const config=(action,p)=>modelConfig(action,p,control,file);
  const input={base:'https://example.invalid/v1/',model:'sample',vision:'true',transcribe:'',key:'dummy#123'};
  assert.equal(config('modelSettings').configured,false);
  assert.equal(config('modelSave',input).restarting,false);
  assert.deepEqual(config('modelSettings'),{base:'https://example.invalid/v1',model:'sample',vision:'true',transcribe:'',configured:true});
  const blank={...input,key:''};
  for(const base of ['http://example.invalid','https://different.invalid','https://example.invalid/v2','https://example.invalid/v1?key=1']){
    assert.throws(()=>config('modelTest',{...blank,base}),/接口/);
    assert.throws(()=>config('modelSave',{...blank,base}),/接口/);
  }
  assert.throws(()=>config('modelSave',{...input,key:'a\nOTHER=b'}),/Key/);
  status='启动中';assert.throws(()=>config('modelSave',input),/等待/);
  status='运行中';assert.equal(config('modelSave',{...blank,model:'updated'}).restarting,true);
  assert.equal(updates,2);
  const text=readFileSync(file,'utf8');assert.ok(text.startsWith('# keep\r\nOTHER=ok\r\n'));
  assert.equal(parseEnv(text).AI_KEY,input.key);
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    assert.equal(url,'https://example.invalid/v1/chat/completions');assert.equal(options.redirect,'error');
    assert.equal(options.headers.Authorization,'Bearer '+input.key);
    return Response.json({choices:[{message:{content:'OK'}}]});
  });
  assert.deepEqual(await config('modelTest',blank),{ok:true});
  fetch.mock.mockImplementation(async()=>new Response('private provider error',{status:401}));
  await assert.rejects(config('modelTest',input),/拒绝访问/);
  assert.equal(readFileSync(file,'utf8'),text);
});

test('saving first-run model settings creates .env from the example',t=>{
  const root=mkdtempSync(join(process.env.PI_SCRATCH_DIR||tmpdir(),'xm-conf-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const file=join(root,'.env');
  const control=action=>({status:'已停止'});
  const input={base:'https://example.invalid/v1',model:'sample',vision:'true',transcribe:'',key:'dummy123'};
  assert.equal(existsSync(file),false);
  assert.deepEqual(modelConfig('modelSave',input,control,file),{restarting:false});
  assert.deepEqual(modelConfig('modelSettings',{},control,file),{base:input.base,model:input.model,vision:'true',transcribe:'',configured:true});
  const saved=parseEnv(readFileSync(file,'utf8'));
  assert.equal(saved.AI_KEY,input.key);
  assert.equal(saved.AI_MODEL,input.model);
});

test('model list accepts only connection settings, reuses keys only at the same URL and filters provider data',async t=>{
  const root=mkdtempSync(join(process.env.PI_SCRATCH_DIR||tmpdir(),'xm-list-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const file=join(root,'.env'),base='https://example.invalid/v1',source=`AI_BASE_URL=${base}\nAI_KEY=saved-value\n`;
  writeFileSync(file,source);
  const list=(url=base,key='')=>modelConfig('modelList',{base:url,key},()=>assert.fail(),file);
  const mock=t.mock.method(globalThis,'fetch',async()=>Response.json({data:[{id:'b'},{id:'a'},{id:'b'},{id:'saved-value'},null,{id:'bad\nname'},{id:5}]}));
  assert.throws(()=>list(base+'/other'),/重新填写/);
  assert.equal(mock.mock.callCount(),0);
  assert.deepEqual(await list(),{models:['a','b']});
  const [url,opts]=mock.mock.calls[0].arguments;
  assert.equal(url,base+'/models');assert.equal(opts.headers.Authorization,'Bearer saved-value');assert.equal(opts.redirect,'error');assert.equal(opts.body,undefined);
  mock.mock.mockImplementation(async()=>Response.json({data:[]}));
  assert.deepEqual(await list('https://other.invalid/','new-key'),{models:[]});
  assert.equal(mock.mock.calls[1].arguments[1].headers.Authorization,'Bearer new-key');
  for(const status of [401,403,404,200]){
    mock.mock.mockImplementation(async()=>new Response('provider details',{status}));
    await assert.rejects(list(),status===401||status===403?/拒绝读取/:/未能读取/);
  }
  assert.equal(readFileSync(file,'utf8'),source);
});
