import {randomBytes} from 'node:crypto';
import {dateIn} from '../db/index.js';
import {welcome} from '../sharing/help.js';

export function pairing(db,key,now) {
  db.run('DELETE FROM pending WHERE expiry<=?',now);
  db.run('INSERT OR IGNORE INTO pending VALUES(?,?,?)',randomBytes(5).toString('hex'),key,now+600000);
  const {code}=db.get('SELECT code FROM pending WHERE key=?',key);
  return welcome(code);
}
function label(value) {
  if (!/^[\p{L}\p{N}_-]{1,24}$/u.test(value||'')) throw Error('名称须为 1 到 24 个字母、汉字、数字、下划线或短横线');
  return value;
}
function limit(value) {
  if (!/^\d{1,6}$/.test(value)) throw Error('请输入每日问题上限 0 到 999999');
  return Number(value);
}
export function manage(db,[cmd,a,b,c,d],now=Date.now()) {
  return db.atomic(()=>{
    if (cmd==='create') {
      const zone=c||'Asia/Shanghai';
      dateIn(zone,now);
      db.run('INSERT INTO homes VALUES(?,?,?)',label(a),zone,limit(b??'30'));
    } else if (cmd==='bind') {
      const pending=db.get('SELECT key FROM pending WHERE code=? AND expiry>?',b||'',now);
      if (!pending || !['reader','member'].includes(d)) throw Error('配对码失效或角色错误');
      db.run('INSERT INTO members(key,home,name,reader) VALUES(?,?,?,?)',pending.key,label(a),label(c),Number(d==='reader'));
      db.run('DELETE FROM pending WHERE code=?',b);
    } else if (cmd==='quota') {
      if (!db.run('UPDATE homes SET quota=? WHERE home=?',limit(b),label(a)).changes) throw Error('家庭不存在');
    } else if (cmd==='revoke') {
      const m=db.get('DELETE FROM members WHERE home=? AND name=? RETURNING reader',label(a),label(b));
      if (!m) throw Error('成员不存在');
      if (m.reader) {
        db.run('DELETE FROM shares WHERE member IN (SELECT id FROM members WHERE home=?)',a);
        db.run("UPDATE members SET mode='off',revision=revision+1 WHERE home=?",a);
      }
    } else if (cmd==='list') {
      return db.all(`SELECT home,zone,quota,name,reader,mode FROM homes LEFT JOIN members USING(home)`);
    } else if (cmd==='usage') {
      return db.all(`SELECT u.home,day,member,name,calls,tokens FROM usage u LEFT JOIN members m ON m.id=u.member ORDER BY day DESC`);
    } else throw Error('create HOME [LIMIT] [ZONE] | bind HOME CODE NAME reader|member | revoke HOME NAME | quota HOME LIMIT | list | usage');
    return '已完成';
  });
}
