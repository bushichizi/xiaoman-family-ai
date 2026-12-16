import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';

export function open(file='.local/family.sqlite') {
  if (file.startsWith('.local/')) mkdirSync('.local',{recursive:true});
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON;
    CREATE TABLE IF NOT EXISTS homes(home TEXT PRIMARY KEY, zone TEXT NOT NULL, quota INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS pending(code TEXT PRIMARY KEY, key TEXT UNIQUE, expiry INTEGER);
    CREATE TABLE IF NOT EXISTS members(
      id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT UNIQUE, home TEXT REFERENCES homes,
      name TEXT, reader INTEGER, mode TEXT DEFAULT 'off', revision INTEGER DEFAULT 0,
      privateNext INTEGER DEFAULT 0, UNIQUE(home,name));
    CREATE UNIQUE INDEX IF NOT EXISTS recipient ON members(home) WHERE reader=1;
    CREATE TABLE IF NOT EXISTS elder_mode(member INTEGER PRIMARY KEY REFERENCES members ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS seen(key TEXT, msg TEXT, PRIMARY KEY(key,msg));
    CREATE TABLE IF NOT EXISTS usage(home TEXT, day TEXT, member INTEGER, calls INTEGER DEFAULT 0,
      tokens INTEGER DEFAULT 0, PRIMARY KEY(home,day,member));
    CREATE TABLE IF NOT EXISTS consent(member INTEGER PRIMARY KEY REFERENCES members ON DELETE CASCADE, since INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS retention(home TEXT PRIMARY KEY REFERENCES homes, days INTEGER NOT NULL CHECK(days BETWEEN 1 AND 30));
    CREATE TABLE IF NOT EXISTS chats(id INTEGER PRIMARY KEY AUTOINCREMENT, member INTEGER NOT NULL REFERENCES consent ON DELETE CASCADE,
      day TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL, question TEXT NOT NULL, answer TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS chat_member ON chats(member,id);
    CREATE INDEX IF NOT EXISTS chat_expiry ON chats(expires);
    CREATE TABLE IF NOT EXISTS chat_sessions(chat INTEGER PRIMARY KEY REFERENCES chats ON DELETE CASCADE,
      session TEXT NOT NULL, tokens INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS session_lookup ON chat_sessions(session);
    CREATE TABLE IF NOT EXISTS memory(member INTEGER PRIMARY KEY REFERENCES members ON DELETE CASCADE,
      since INTEGER NOT NULL, notes TEXT NOT NULL DEFAULT '[]');
    CREATE TABLE IF NOT EXISTS shares(member INTEGER REFERENCES members ON DELETE CASCADE,
      day TEXT, topic TEXT, question TEXT);`);
  return {
    get:(sql,...args)=>db.prepare(sql).get(...args),
    all:(sql,...args)=>db.prepare(sql).all(...args),
    run:(sql,...args)=>db.prepare(sql).run(...args),
    atomic(fn) {
      db.exec('BEGIN IMMEDIATE');
      try {const result=fn(); db.exec('COMMIT'); return result;}
      catch(e) {db.exec('ROLLBACK'); throw e;}
    },
    close:()=>db.close()
  };
}
export function dateIn(zone,now) {
  return new Intl.DateTimeFormat('sv-SE',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
