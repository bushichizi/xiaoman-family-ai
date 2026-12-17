import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {open} from '../src/db/index.js';
import {manage} from '../src/family/index.js';
import {createAgent} from '../src/agent/index.js';
import {model} from '../src/agent/model.js';
import {data,cleanup} from '../src/web/data.js';

async function fixture(t) {
  const dir=mkdtempSync(join(process.env.PI_SCRATCH_DIR||tmpdir(),'xm-db-'));
  const x={now:Date.parse('2026-01-01T15:59:00Z'),requests:[]};
  t.after(()=>{x.db.close();rmSync(dir,{recursive:true,force:true});});
  const ask=async(msg,history)=>{
    x.requests.push({msg,history});
    if(msg.text==='故障') throw Error('provider');
    return {answer:'好的',question:msg.text,tokens:12};
  };
  x.restart=()=>{
    x.db?.close(); x.db=open(join(dir,'test.sqlite'));
    x.handle=createAgent(x.db,ask,()=>x.now);
  };
  x.restart();
  let n=0;
  x.send=(key,text,id=String(++n))=>x.handle({key,text,id});
  x.admin=(...args)=>manage(x.db,args,x.now);
  for(const home of ['a','b']) {
    x.admin('create',home);
    for(const role of ['reader','member']) {
      const key=home+role[0];
      const reply=await x.send(key,'你好');
      assert.match(reply,/配对码/);
      x.admin('bind',home,reply.match(/[a-f0-9]{10}/)[0],key,role);
    }
  }
  assert.equal(x.requests.length,0);
  return x;
}

test('welcome and help work before and after binding without charging or consuming privacy',async t=>{
  const {send,requests,db}=await fixture(t);
  const status=await send('ar','共享设置');
  assert.equal(status.split('\n').length,2);
  assert.match(status,/今日日报/);
  assert.match(status,/共享聊天记录/);
  const first=await send('guest','你好');
  assert.match(first,/配对码 [a-f0-9]{10}/);
  const guide=await send('guest','帮助');
  assert.match(guide,/小满快捷指令/);
  assert.doesNotMatch(guide,/家庭 a 的日报接收人/);
  await send('am','共享聊天记录');await send('am','确认共享聊天记录');
  await send('am','这条不分享');
  const hello=await send('am','你好');
  assert.doesNotMatch(hello,/配对码/);
  for(const greeting of [first,hello,await send('am','您好！')]) {
    for(const word of ['帮助','右上角','修改备注','置顶聊天']) assert.ok(greeting.includes(word));
  }
  const reply=await send('am','帮助');
  assert.equal(hello,'你好呀，我是小满 AI 🌱\n快捷指令发「帮助」查看！\n\n可以在右上角「⚙」给我修改备注和置顶聊天，下次方便找我呢');
  assert.ok(reply.startsWith('小满快捷指令') && reply.length<200);
  for(const word of ['结束文件','新话题','查看记忆','清空记忆','共享设置','今日日报','这条不分享','撤回共享']) assert.ok(reply.includes(word));
  assert.equal(requests.length,0);
  assert.equal(db.get('SELECT COUNT(*) n FROM usage').n,0);
  assert.equal(await send('am','你好，怎么做饭？'),'好的');
  assert.equal(requests.length,1);
  assert.equal(db.get('SELECT COUNT(*) n FROM chats').n,0);
});

test('file questions are private, scoped, metered and grouped until expiry',async t=>{
  const x=await fixture(t);
  const {db,send,requests}=x;
  let n=0;
  const upload=(body)=>x.handle({key:'am',id:'file'+(++n),type:'text/plain',text:'',buffer:Buffer.from(body)});
  await send('am','共享问题原文');await send('am','确认共享问题原文 1');
  await send('am','共享聊天记录');await send('am','确认共享聊天记录');
  assert.match(await upload('材料甲'),/^好的[\s\S]*继续追问/);
  assert.match(requests[0].msg.text,/分析这份文件/);
  assert.equal(db.get('SELECT calls FROM usage').calls,1);
  await send('am','总结');await send('am','再详细一些');
  assert.equal(requests.at(-1).msg.doc.text,'材料甲');
  assert.equal(requests.at(-1).history.length,4);
  assert.equal(db.get('SELECT calls FROM usage').calls,3);
  assert.equal(db.get('SELECT count(*) n FROM chats').n,0);
  assert.equal(db.get('SELECT count(*) n FROM shares').n,0);
  for(const key of ['ar','bm']) {
    await send(key,'总结');assert.equal(requests.at(-1).msg.doc,undefined);
  }
  await upload('材料乙');await send('am','总结');
  assert.match(requests.at(-1).msg.doc.text,/文件1.*材料甲.*文件2.*材料乙/s);
  assert.match(requests.at(-2).msg.text,/对比/);
  assert.equal(requests.at(-1).history.length,6);
  await send('am','结束文件');await send('am','总结');
  assert.equal(requests.at(-1).msg.doc,undefined);
  assert.deepEqual(requests.at(-1).history,[]);
  assert.equal(db.get('SELECT count(*) n FROM chats').n,1);
  assert.equal(db.get('SELECT count(*) n FROM shares').n,1);
  await upload('材料丙');x.now+=800000;await upload('材料丁');await upload('材料戊');
  assert.match(await upload('材料己'),/最多 3 份/);
  x.now+=100000;
  assert.match(await send('am','总结'),/失效/);
  await upload('材料丁');await send('am','撤回共享');await send('am','总结');
  assert.equal(requests.at(-1).msg.doc,undefined);
});

test('private default, consent, topic-only, one-off privacy, reader isolation and withdrawal',async t=>{
  const {send,db}=await fixture(t);
  await send('am','血压多少');
  assert.match(await send('am','共享摘要'),/ar/);
  await send('am','确认共享摘要 1');
  await send('am','膝盖疼痛');
  const report=await send('ar','今天家里问了什么？');
  assert.match(report,/健康 × 1/);
  assert.doesNotMatch(report,/血压|膝盖/);
  assert.match(await send('am','今日日报'),/只有/);
  await send('am','共享问题原文');
  await send('am','确认共享问题原文 1');
  await send('am','这条不分享');
  await send('am','私密1');
  await send('am','这条不分享 私密2');
  await send('am','怎么煮饭');
  const full=await send('ar','今日日报');
  assert.match(full,/怎么煮饭/);
  assert.doesNotMatch(full,/私密|健康/);
  assert.doesNotMatch(await send('br','今日日报'),/煮饭/);
  await send('am','仅自己可见');
  assert.equal(db.all('SELECT * FROM shares').length,0);
});

test('restart, duplicate suppression, context, error refund, ignored legacy quota and local midnight',async t=>{
  const x=await fixture(t);
  const {admin,send,requests}=x;
  x.db.run('UPDATE homes SET quota=2 WHERE home=?','a');
  assert.match(await send('am','故障'),/暂时/);
  await send('am','问题','dup');
  await send('bm','另一个家庭');
  assert.deepEqual(requests.at(-1).history,[]);
  await send('am','继续');
  assert.equal(requests.at(-1).history[0].content,'问题');
  x.restart();
  assert.equal(await send('am','问题','dup'),'');
  for(let i=0;i<31;i++)assert.equal(await send('ar','你好，怎么做饭？'),'好的');
  assert.equal(admin('usage').find(r=>r.name==='ar').calls,31);
  assert.equal(admin('usage').find(r=>r.name==='am').tokens,24);
  x.now+=60000;
  assert.equal(await send('ar','你好，怎么做饭？'),'好的');
  assert.match(await send('ar','今日日报'),/2026-01-02/);
});

test('revocation in flight and replacement reader cannot inherit consent',async t=>{
  const {send,admin,db}=await fixture(t);
  await send('am','共享问题原文');
  await send('am','确认共享问题原文 1');
  const reply=send('am','不能留下');
  await send('am','撤回共享'); await reply;
  assert.equal(db.all('SELECT * FROM shares').length,0);
  await send('am','共享问题原文');
  await send('am','确认共享问题原文 1');
  await send('am','之前的问题');
  assert.match(await send('ar','今日日报'),/之前的问题/);
  await send('am','共享问题原文');
  admin('revoke','a','ar');
  assert.match(await send('ar','今日日报'),/配对码/);
  const code=(await send('new','你好')).match(/[a-f0-9]{10}/)[0];
  admin('bind','a',code,'new','reader');
  assert.match(await send('am','确认共享问题原文 1'),/new/);
  await send('am','新问题');
  assert.match(await send('new','今日日报'),/还没有/);
});

test('consent requires a fresh matching request and can only be used once',async t=>{
  const x=await fixture(t);
  const send=text=>x.send('am',text);
  const confirm='确认共享摘要 1';
  assert.match(await send(confirm),/无效/);
  await send('共享摘要');
  x.now+=600000;
  assert.match(await send(confirm),/过期/);
  await send('共享摘要');
  await send('撤回共享');
  assert.match(await send(confirm),/无效/);
  await send('共享问题原文');
  assert.match(await send(confirm),/无效/);
  assert.match(await send('共享设置'),/仅自己可见/);
  await send('共享摘要');
  assert.match(await send(confirm),/已设置/);
  assert.match(await send(confirm),/无效/);
});

test('OpenAI-compatible images, WAV, fallback and remote error',async t=>{
  const env={AI_KEY:'mock',AI_MODEL:'chat',AI_VISION:'true',AI_TRANSCRIBE:'asr',AI_BASE_URL:'https://mock.invalid/v1'};
  const ask=model(env), calls=[];
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    calls.push([url.pathname,opts.body]);
    if (calls.length>3) return new Response(null,{status:503});
    return Response.json({text:'语音问题',choices:[{message:{content:'回答'}}],usage:{total_tokens:33}});
  });
  const photo={type:'image/*',buffer:Buffer.from('ffd8ff00','hex')};
  assert.equal((await ask(photo,[])).tokens,33);
  assert.match(calls[0][1],/data:image\/jpeg/);
  assert.equal((await ask({type:'audio/wav',buffer:Buffer.from('sample')},[])).question,'语音问题');
  assert.equal(calls[1][0],'/v1/audio/transcriptions');
  assert.equal(calls[1][1].get('file').name,'voice.wav');
  assert.match(calls[2][1],/语音问题/);
  env.AI_VISION='false';
  assert.match((await ask(photo,[])).error,/看图/);
  await assert.rejects(ask({text:'你好'},[]));
});

test('administrator history is opt-in, private-safe and removed on withdrawal or unbinding',async t=>{
  const {db,send,admin}=await fixture(t);
  const rows=()=>db.all('SELECT * FROM chats');
  await send('am','共享问题原文');
  await send('am','确认共享问题原文 1');
  await send('am','仅日报');
  assert.match(await send('am','确认共享聊天记录'),/无效/);
  assert.equal(rows().length,0);
  for (const action of ['撤回聊天记录','仅自己可见','移除']) {
    await send('am','共享聊天记录');
    await send('am','确认共享聊天记录');
    await send('am','这条不分享 私密');
    await send('am','这条不分享');
    await send('am','私密');
    await send('am','正常');
    assert.deepEqual(rows().map(r=>[r.question,r.answer]),[['正常','好的']]);
    const inflight=send('am','待返回');
    if(action==='移除') admin('revoke','a','am'); else await send('am',action);
    await inflight;
    assert.equal(rows().length,0);
  }
});

test('automatic CSV analysis counts batches once, refunds failures and stops after cancellation',async t=>{
  const x=await fixture(t);
  const handle=createAgent(x.db,model({AI_MODEL:'test',AI_KEY:'test',AI_BASE_URL:'https://mock.invalid'}),()=>x.now);
  const upload=id=>handle({id,key:'am',type:'text/csv',text:'',buffer:Buffer.from('a'.repeat(24001)+'末项')});
  const usage=()=>({...x.db.get('SELECT calls,tokens FROM usage')});
  const bodies=[];
  t.mock.method(globalThis,'fetch',async(_,opts)=>{
    bodies.push(JSON.parse(opts.body).messages.at(-1).content);
    if(bodies.length===6) throw Error('provider');
    if(bodies.length===7) {
      assert.match(await handle({key:'am',id:'busy',text:'继续'}),/还在分析/);
      await handle({key:'am',id:'cancel',text:'结束文件'});
    }
    if(bodies.length===8) x.now+=900001;
    return Response.json({choices:[{message:{content:'结果'+bodies.length}}],usage:{total_tokens:10}});
  });
  assert.match(await upload('ok'),/^结果4/);
  assert.match(bodies[0],/统计口径/);assert.match(bodies[2],/末项/);assert.match(bodies[3],/结果3/);
  assert.equal(await upload('ok'),'');assert.deepEqual(usage(),{calls:1,tokens:40});
  assert.match(await upload('fail'),/未能完成/);assert.deepEqual(usage(),{calls:1,tokens:50});
  assert.equal(await upload('stop'),'');assert.deepEqual(usage(),{calls:1,tokens:60});
  assert.match(await upload('expired'),/超时/);assert.deepEqual(usage(),{calls:1,tokens:70});
});

test('20 turns, older excerpts, 24h idle boundary and authorized session counts',async t=>{
  const x=await fixture(t),{send,requests,db}=x;
  const list=(p={})=>data(db,'sessions',{home:'a',...p},x.now);
  await send('am','授权前');await send('am','共享聊天记录');await send('am','确认共享聊天记录');
  for(let i=1;i<=22;i++)await send('am','轮次'+i+'。');
  const h=requests.at(-1).history;
  assert.equal(h.length,42);assert.match(h[0].content,/摘要.*轮次1。/s);assert.equal(h[2].content,'轮次2。');
  x.now+=86399999;await send('am','继续');assert.equal(requests.at(-1).history.length,42);
  x.now+=86400000;await send('am','重新开始');assert.deepEqual(requests.at(-1).history,[]);
  await send('am','这条不分享 临时');await send('am','新话题');await send('am','独立');
  assert.deepEqual(list().map(r=>[r.messages,r.tokens]),[[2,12],[2,12],[46,276]]);
  assert.equal(list({member:1}).length,0);assert.equal(list({home:'b'}).length,0);
  const group=list()[2].id;
  assert.equal(data(db,'chats',{home:'a',group},x.now).length,23);
  assert.equal(data(db,'chats',{home:'b',group},x.now).length,0);
  await send('am','清空记忆');assert.equal(list().length,3);
  data(db,'retention',{home:'a',days:1},x.now);assert.equal(list().length,2);
  cleanup(db,x.now+86400000);assert.equal(db.all('select * from chat_sessions').length,0);
});

test('opt-in preferences survive restart but stay out of files, private turns and other members',async t=>{
  const x=await fixture(t),{send,requests}=x;
  assert.match(await send('am','记住 苹果'),/未开启/);
  await send('am','开启长期记忆');x.now+=600000;assert.match(await send('am','确认开启长期记忆'),/过期/);
  await send('am','开启长期记忆');assert.match(await send('ar','确认开启长期记忆'),/无效/);
  await send('am','确认开启长期记忆');assert.match(await send('am','确认开启长期记忆'),/无效/);
  await send('am','记住 苹果');assert.match(await send('am','记住 苹果'),/已保存/);
  assert.match(await send('am','记住 '+'甲'.repeat(4096)),/不足/);
  x.restart();await send('am','新话题');await send('am','早餐');assert.match(requests.at(-1).history[0].content,/苹果/);
  await send('ar','早餐');assert.deepEqual(requests.at(-1).history,[]);
  await send('am','这条不分享');assert.match(await send('am','记住 梨'),/不保存/);
  await send('am','隐私');assert.deepEqual(requests.at(-1).history,[]);
  await x.handle({key:'am',id:'doc',type:'text/plain',text:'',buffer:Buffer.from('资料')});
  assert.deepEqual(requests.at(-1).history,[]);assert.match(await send('am','记住 梨'),/不保存/);
  await send('am','结束文件');await send('am','继续');assert.equal(requests.at(-1).history.at(-2).content,'早餐');
  const pending=send('am','旧问题');await send('am','清空记忆');assert.equal(await pending,'');
  await send('am','继续');assert.deepEqual(requests.at(-1).history,[]);assert.match(await send('am','查看记忆'),/未开启/);
  await send('am','开启长期记忆');await send('am','确认开启长期记忆');x.admin('revoke','a','am');
  assert.equal(x.db.all('select * from memory').length,0);
});

test('reply mode is personal, durable, free and deleted on unbinding',async t=>{
  const x=await fixture(t),{send,requests}=x;
  const help=await send('am','帮助');
  for(const word of ['长辈模式','标准模式','简单说','详细说','一步一步教我']) assert.ok(help.includes(word));
  await send('am','这条不分享');
  assert.match(await send('am','长辈模式'),/长辈模式/);
  assert.equal(x.db.get('SELECT count(*) n FROM usage').n,0);
  x.restart();
  assert.match(await send('am','详细说'),/私密/);
  assert.equal(x.db.get("SELECT privateNext FROM members WHERE key='am'").privateNext,1);
  await send('am','单独的问题');
  assert.equal(requests.at(-1).msg.elder,true);
  assert.match(await send('am','简单说'),/完整问题/);
  await send('ar','其他成员');assert.equal(requests.at(-1).msg.elder,false);
  await send('am','标准模式');await send('am','普通问题');
  assert.equal(requests.at(-1).msg.elder,false);
  await send('am','长辈模式');x.admin('revoke','a','am');
  assert.equal(x.db.get('SELECT count(*) n FROM elder_mode').n,0);
  const code=(await send('am','长辈模式')).match(/[a-f0-9]{10}/)[0];
  x.admin('bind','a',code,'am','member');await send('am','重新绑定');
  assert.equal(requests.at(-1).msg.elder,false);
});

test('one-off styles use only live turns and keep file answers separate',async t=>{
  const x=await fixture(t),{send,requests,db}=x;
  await send('am','开启长期记忆');await send('am','确认开启长期记忆');await send('am','记住 示例');
  await send('am','共享聊天记录');await send('am','确认共享聊天记录');
  assert.match(await send('am','简单说'),/完整问题/);
  assert.equal(requests.length,0);
  await send('am','普通问题');await send('am','长辈模式');
  await send('am','这条不分享，私密问题');await send('am','详细说');
  assert.equal(requests.at(-1).history.at(-2).content,'普通问题');
  assert.equal(requests.at(-1).msg.followUp,'详细说');
  await x.handle({key:'am',id:'doc',type:'text/plain',text:'',buffer:Buffer.from('材料')});
  await send('am','一步一步教我');
  const {history,msg}=requests.at(-1);
  assert.equal(msg.doc.text,'材料');assert.equal(msg.elder,true);
  assert.equal(msg.followUp,'一步一步教我');assert.equal(history.length,2);
  assert.match(history[0].content,/分析这份文件/);
  assert.equal(db.get('SELECT count(*) n FROM chats').n,2);
  x.now+=900000;assert.match(await send('am','简单说'),/失效/);
  await send('am','简单说');assert.equal(requests.at(-1).history.at(-2).content,'详细说');
  await send('am','普通追问');assert.equal(requests.at(-1).msg.followUp,undefined);
  x.now+=86400000;assert.match(await send('am','详细说'),/完整问题/);
  assert.equal(db.get('SELECT sum(calls) n FROM usage').n,7);
});

test('model receives one-turn style instructions without changing question text',async t=>{
  const x=await fixture(t);
  const prompts=[];
  t.mock.method(globalThis,'fetch',async(_,options)=>{
    prompts.push(JSON.parse(options.body).messages);
    return Response.json({choices:[{message:{content:'模拟回答'}}]});
  });
  x.handle=createAgent(x.db,model({AI_KEY:'test',AI_BASE_URL:'https://mock.invalid',AI_MODEL:'test'}),()=>x.now);
  await x.send('am','普通问题');assert.doesNotMatch(prompts[0][0].content,/长辈模式/);
  await x.send('am','长辈模式');
  for(const [text,pattern] of [['简单说',/概括要点/],['详细说',/具体例子/],['一步一步教我',/顺序编号/]]) {
    await x.send('am',text);
    const messages=prompts.at(-1);
    assert.match(messages[0].content,pattern);assert.match(messages[0].content,/长辈模式/);
    assert.equal(messages.at(-2).content,'模拟回答');assert.equal(messages.at(-1).content,text);
  }
  await x.send('am','别的问题');assert.doesNotMatch(prompts.at(-1)[0].content,/仅本次/);
});

test('progress spans reading and analysis, ignores delivery errors and stops on cancellation',async t=>{
  const x=await fixture(t),{db}=x;
  t.mock.timers.enable({apis:['setTimeout']});
  const tick=ms=>t.mock.timers.tick(ms);
  let notices=0;
  const notify=async()=>{notices++;throw Error('offline');};
  const file={key:'am',id:'fast',text:'',type:'text/plain',buffer:Buffer.from('材料')};
  await x.handle(file,notify);tick(4000);assert.equal(notices,0);
  const slow=x.handle({...file,id:'slow'},notify);
  tick(2999);assert.equal(notices,0);tick(1);assert.equal(notices,1);
  tick(4000);assert.match(await slow,/好的/);assert.equal(notices,1);
  const failed=x.handle({key:'am',id:'error',text:'故障'},notify);
  tick(3000);assert.match(await failed,/未能处理文件/);assert.equal(notices,2);
  const pending=x.handle({key:'am',id:'later',text:'简单说'},notify);
  await x.send('am','结束文件');tick(4000);
  assert.equal(await pending,'');assert.equal(notices,2);
  assert.equal(db.get('SELECT calls FROM usage').calls,2);
});
