import {createCipheriv} from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {channelRuntime,identity} from '../src/agent/channel.js';
import {open} from '../src/db/index.js';
import {createAgent} from '../src/agent/index.js';
import cfg from '../config/openclaw.example.json' with {type:'json'};

test('Tencent gateway polls, authorizes owner, dispatches text and voice, replies and resumes',async t=>{
  const dir=mkdtempSync(join(process.env.PI_SCRATCH_DIR||tmpdir(),'xm-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  Object.assign(process.env,{OPENCLAW_STATE_DIR:dir,OPENCLAW_OAUTH_DIR:dir,OPENCLAW_LOG_LEVEL:'fatal'});
  const {weixinPlugin:p}=await import('@tencent-weixin/openclaw-weixin/dist/src/channel.js');
  const {saveWeixinAccount}=await import('@tencent-weixin/openclaw-weixin/dist/src/auth/accounts.js');
  const accountId='test-im-bot', userId='owner@im.wechat';
  saveWeixinAccount(accountId,{token:'test',userId});
  const account=p.config.resolveAccount(cfg,accountId);
  assert.ok(account.configured);
  const inputs=[],outputs=[],errors=[],cursors=[];
  const db=open(':memory:');
  t.after(()=>db.close());
  db.run("INSERT INTO homes VALUES('test','UTC',5)");
  db.run("INSERT INTO members(key,home) VALUES(?,'test')",identity('openclaw-weixin',accountId,userId));
  const analyze=createAgent(db,async msg=>{
    await new Promise(resolve=>setTimeout(resolve,3100));
    return {question:msg.text,answer:'模拟分析完成'};
  });
  const messages=[{type:1,text_item:{text:'文字'}},{type:3,voice_item:{text:'语音'}},{type:1,text_item:{text:'陌生人'}}];
  const key=Buffer.alloc(16,5);
  const cipher=createCipheriv('aes-128-ecb',key,null);
  const sample=Buffer.concat([cipher.update('样本内容'),cipher.final()]);
  messages.push({type:4,file_item:{file_name:'sample.TXT',media:{encrypt_query_param:'sample',aes_key:key.toString('base64')}}});
  let stop;
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    if(String(url).includes('/download?')) return new Response(sample);
    const body=JSON.parse(opts.body||'{}');
    if (String(url).includes('getupdates')) {
      cursors.push(body.get_updates_buf);
      if(cursors.length>1) stop.abort();
      return Response.json({ret:0,get_updates_buf:'cursor',msgs:cursors.length>1?[]:messages.map((item,i)=>({
        message_id:i+10,from_user_id:i===2?'other':userId,create_time_ms:Date.now(),context_token:'mock',item_list:[item]}))});
    }
    if(String(url).includes('sendmessage')) outputs.push(body.msg);
    return Response.json({ret:0});
  });
  for(let i=0;i<2;i++) {
    stop=new AbortController();
    const timer=setTimeout(()=>stop.abort(),12000);
    await p.gateway.startAccount({cfg,account,accountId,abortSignal:stop.signal,
      runtime:{log(){},error:e=>{errors.push(e);stop.abort();}},setStatus(){},
      channelRuntime:channelRuntime(async (msg,notify)=>{
        inputs.push(msg);
        return msg.buffer?analyze(msg,notify):'收到'+msg.text;
      })});
    clearTimeout(timer);
  }
  assert.deepEqual(errors,[]);
  const texts=outputs.map(msg=>msg.item_list[0].text_item.text);
  assert.equal(texts.length,4);
  assert.deepEqual(texts.slice(0,2),['收到文字','收到语音']);
  assert.match(texts[2],/文件处理中/);
  assert.doesNotMatch(texts[2],/sample|样本内容/);
  assert.match(texts[3],/^模拟分析完成/);
  assert.ok(outputs.slice(2).every(msg=>msg.to_user_id===userId && msg.context_token==='mock'));
  assert.equal(db.get('SELECT calls FROM usage').calls,1);
  assert.equal(inputs[2].extension,'txt');
  assert.equal(inputs[2].buffer.toString(),'样本内容');
  assert.equal(inputs[0].key,identity('openclaw-weixin',accountId,userId));
  assert.equal(inputs[0].id,'10');
  assert.equal(cursors.at(-1),'cursor');
});

test('long answers continue once, preserve usage and reach WeChat in paragraphs',async t=>{
  const {model}=await import('../src/agent/model.js');
  const ask=model({AI_MODEL:'test',AI_KEY:'test',AI_BASE_URL:'https://mock.invalid/v1'});
  const calls=[];
  const first='### **午餐**\n| 日期 | 搭配 |\n|---|---|\n| 周一 | 豆腐 |\n| 周二 | 鸡蛋 |\n| 周三 | 青';
  const rest='菜 |\n| 周四 | 牛肉 |\n| 周五 | 鱼 |\n| 周六 | 土豆 |\n| 周日 | 鸡肉 |\n'+'🍅'.repeat(500)+'\n\n'+'饭'.repeat(4100);
  t.mock.method(globalThis,'fetch',async (_,opts)=>{
    calls.push(JSON.parse(opts.body));
    return Response.json({choices:[{message:{content:calls.length===1?first:rest},finish_reason:calls.length===1?'length':'stop'}],usage:{total_tokens:200}});
  });
  const {answer,tokens}=await ask({text:'一周午餐'},[]);
  assert.equal(calls.length,2);
  assert.ok(calls.every(c=>c.max_tokens===4096));
  assert.equal(calls[1].messages.at(-2).content,first);
  assert.equal(tokens,400);
  assert.match(answer,/周三\n搭配：青菜/);
  assert.match(answer,/周日/);
  assert.doesNotMatch(answer,/[|#*]|还没写完/);
  assert.ok(answer.endsWith('饭'.repeat(4100)));
  const parts=[];
  await channelRuntime(async()=>answer).reply.dispatchReplyFromConfig({ctx:{Provider:'openclaw-weixin',AccountId:'mock',From:'user',ChatType:'direct',MessageSidFull:'1'},dispatcher:{deliver:({text})=>parts.push(text)}});
  assert.ok(parts[0].endsWith('\n\n'));
  assert.ok(parts.every(p=>Array.from(p).length<=900));
  assert.equal(parts.join(''),answer);
});

test('second length limit or failed continuation keeps partial text and warns',async t=>{
  const {model}=await import('../src/agent/model.js');
  const ask=model({AI_MODEL:'test',AI_KEY:'test',AI_BASE_URL:'https://mock.invalid/v1'});
  let calls=0;
  t.mock.method(globalThis,'fetch',async()=>{
    if(++calls===4) throw Error('offline');
    return Response.json({choices:[{message:{content:'部分'},finish_reason:'length'}]});
  });
  assert.match((await ask({text:'测试'},[])).answer,/部分部分.*还没写完/s);
  assert.match((await ask({text:'测试'},[])).answer,/部分.*还没写完/s);
  assert.equal(calls,4);
});

test('SILK decode and media labels reach the model as attachments',async t=>{
  const {encode}=await import('silk-wasm');
  const {silkToWav}=await import('@tencent-weixin/openclaw-weixin/dist/src/media/silk-transcode.js');
  const wav=await silkToWav(Buffer.from((await encode(Buffer.alloc(48000),24000)).data));
  assert.equal(wav.toString('ascii',0,4),'RIFF');
  const {model}=await import('../src/agent/model.js');
  const ask=model({AI_BASE_URL:'https://mock.invalid/v1',AI_KEY:'test',AI_MODEL:'test',AI_TRANSCRIBE:'test',AI_VISION:'true'});
  const calls=[];
  t.mock.method(globalThis,'fetch',async (url,opts)=>{
    calls.push(opts.body);
    return Response.json({text:'模拟转写',choices:[{message:{content:'收到'}}]});
  });
  const runtime=channelRuntime(async msg=>(await ask(msg,[])).answer);
  for(const [Body,MediaType,data] of [['[语音]','audio/wav',wav],['[图片]','image/*',Buffer.from('ffd8ff00','hex')]]) {
    const {path}=await runtime.media.saveMediaBuffer(data);
    await runtime.reply.dispatchReplyFromConfig({ctx:{Provider:'openclaw-weixin',AccountId:'a',From:'m',ChatType:'direct',MessageSidFull:Body,Body,MediaPath:path,MediaType},dispatcher:{deliver:({text})=>assert.equal(text,'收到')}});
  }
  assert.ok(calls[0] instanceof FormData);
  assert.match(calls[1],/模拟转写/);
  assert.match(calls[2],/image_url/);
});

test('document media buffer accepts 32 MiB and rejects larger files',async()=>{
  const sizes=[];
  const runtime=channelRuntime(msg=>{sizes.push(msg.buffer?.length);});
  const size=32*1024**2;
  for(const bytes of [size,size+1]) {
    const {path}=await runtime.media.saveMediaBuffer(Buffer.alloc(bytes),'text/plain','',0,'sample.txt');
    await runtime.reply.dispatchReplyFromConfig({ctx:{Provider:'openclaw-weixin',ChatType:'direct',AccountId:'a',From:'b',MessageSidFull:String(bytes),MediaPath:path,MediaType:'text/plain',Body:'[文件]'}});
  }
  assert.deepEqual(sizes,[size,undefined]);
});
