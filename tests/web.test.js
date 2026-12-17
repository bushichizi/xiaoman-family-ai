import test from 'node:test';
import assert from 'node:assert/strict';
import {open} from '../src/db/index.js';
import {data,cleanup} from '../src/web/data.js';
import {command} from '../src/sharing/index.js';

test('管理页按家庭和成员隔离，全文查询、分页、用量与到期清理',t=>{
  const db=open(':memory:');t.after(()=>db.close());
  const now=Date.now(),day=86400000;
  const call=(action,args={})=>data(db,action,{home:'甲',...args},now);
  assert.equal(call('overview').homes.length,0);
  for(const home of ['甲','乙'])call('create',{home});
  for(const [name,home] of [['妈妈','甲'],['爸爸','甲'],['妈妈','乙']]){
    db.run('INSERT INTO pending VALUES(?,?,?)','123456789a',home+name,now+600000);
    call('bind',{home,name,role:'member',code:'123456789A'});
  }
  const members=db.all('SELECT * FROM members ORDER BY id');
  for(const m of members){
    for(const text of ['共享聊天记录','确认共享聊天记录'])command(db,m,'2026-01-01',text,now-3*day);
    db.run('INSERT INTO chats VALUES(NULL,?,?,?,?,?,?)',m.id,'2026-01-01',now-day*2,now+day*28,'旧问题','旧答案');
  }
  for(let i=0;i<32;i++)db.run('INSERT INTO chats VALUES(NULL,?,?,?,?,?,?)',1,'2026-01-03',now,now+day*30,`提问${i}`,'Hello');
  assert.equal(call('chats',{member:'3'}).length,0);
  assert.equal(call('chats',{member:'2'}).length,1);
  assert.equal(call('chats',{day:'2026-01-01'}).length,2);
  assert.equal(call('chats',{query:'提问31'}).length,1);
  const rows=call('chats',{query:'hello'});assert.equal(rows.length,31);
  assert.equal(call('chats',{query:'Hello',before:rows[29].id}).length,2);
  assert.throws(()=>call('quota',{quota:40}),/未知操作/);
  assert.equal('quota' in call('overview').current,false);
  assert.throws(()=>call('retention',{days:31}));
  call('retention',{days:1});call('retention',{days:30});
  assert.equal(call('chats',{day:'2026-01-01'}).length,0);
  cleanup(db,now+day);assert.equal(call('chats').length,0);
  assert.equal(call('chats',{home:'乙'}).length,1);
  assert.throws(()=>call('revoke',{member:3,name:'妈妈'}));
  call('revoke',{home:'乙',member:3,name:'妈妈'});
  assert.equal(db.get('SELECT COUNT(*) n FROM chats').n,0);
});
