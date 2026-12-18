import {dateIn} from '../db/index.js';
import {manage} from '../family/index.js';

export function cleanup(db,now=Date.now()) {
  db.run('DELETE FROM chats WHERE expires<=?',now);
}

export function data(db,action,p,now=Date.now()) {
  const home=p.home;
  if (action==='overview') {
    const homes=db.all('SELECT home,zone,quota,COALESCE(days,30) days FROM homes LEFT JOIN retention USING(home) ORDER BY homes.rowid');
    const current=homes.find(h=>h.home===home)??homes[0];
    if (!current) return {homes,members:[]};
    const day=dateIn(current.zone,now);
    const members=db.all(`SELECT m.id,m.name,m.reader,m.mode,c.since,COALESCE(u.calls,0) calls,COALESCE(u.tokens,0) tokens
      FROM members m LEFT JOIN consent c ON m.id=c.member LEFT JOIN usage u ON u.member=m.id AND u.day=?
      WHERE m.home=? ORDER BY m.reader DESC,m.id`,day,current.home);
    const {used,tokens}=db.get('SELECT COALESCE(SUM(calls),0) used,COALESCE(SUM(tokens),0) tokens FROM usage WHERE home=? AND day=?',current.home,day);
    return {homes,current,day,members,used,tokens};
  }
  if (action==='create') return manage(db,['create',home,p.quota,p.zone]);
  if (!db.get('SELECT 1 FROM homes WHERE home=?',home)) throw Error('家庭不存在，请刷新页面');
  if (action==='bind') return manage(db,['bind',home,p.code.trim().toLowerCase(),p.name,p.role]);
  if (action==='quota') return manage(db,['quota',home,p.quota]);
  if (action==='revoke') {
    const m=db.get('SELECT name FROM members WHERE home=? AND id=?',home,p.member);
    if (!m || m.name!==p.name) throw Error('成员已变更，请刷新');
    return manage(db,['revoke',home,m.name]);
  }
  if (action==='retention') {
    const days=Number(p.days);
    if (!Number.isInteger(days)||days<1||days>30) throw Error('保存期限为 1 到 30 天');
    return db.atomic(()=>{
      db.run('INSERT OR REPLACE INTO retention VALUES(?,?)',home,days);
      db.run(`UPDATE chats SET expires=MIN(expires,created+?) WHERE member IN (SELECT id FROM members WHERE home=?)`,days*86400000,home);
      cleanup(db,now);
      return '已保存';
    });
  }
  if (action==='usage') return db.all(`SELECT day,COALESCE(name,'已移除成员') name,calls,tokens FROM usage u LEFT JOIN members m ON m.id=u.member
    WHERE u.home=? AND day IN (SELECT DISTINCT day FROM usage WHERE home=? ORDER BY day DESC LIMIT 30) ORDER BY day DESC,member`,home,home);
  if(action==='sessions') {
    const {member='',before=Number.MAX_SAFE_INTEGER}=p;
    return db.all(`SELECT MAX(c.id) id,m.id member,m.name,MIN(c.created) first,MAX(c.created) last,
      COUNT(*)*2 messages,SUM(s.tokens) tokens FROM chats c JOIN chat_sessions s ON s.chat=c.id
      JOIN consent a ON a.member=c.member JOIN members m ON m.id=c.member
      WHERE m.home=? AND c.expires>? AND (?='' OR m.id=?) GROUP BY m.id,s.session
      HAVING MAX(c.id)<? ORDER BY MAX(c.id) DESC LIMIT 31`,home,now,member,member,before);
  }
  if (action==='chats') {
    const {member='',day='',query='',before=Number.MAX_SAFE_INTEGER}=p;
    return db.all(`SELECT c.id,c.created,c.day,m.name,c.question,c.answer FROM chats c JOIN consent a ON a.member=c.member JOIN members m ON m.id=c.member
      WHERE m.home=? AND c.expires>? AND c.id<? AND (?='' OR m.id=?) AND (?='' OR c.day=?)
      AND (?='' OR EXISTS (SELECT 1 FROM chat_sessions s JOIN chat_sessions ref USING(session)
        WHERE s.chat=c.id AND ref.chat=?))
      AND (instr(lower(c.question),lower(?)) OR instr(lower(c.answer),lower(?))) ORDER BY c.id DESC LIMIT 31`,
      home,now,before,member,member,day,day,p.group??'',p.group??'',query,query);
  }
  throw Error('未知操作');
}
