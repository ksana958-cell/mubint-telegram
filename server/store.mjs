import { DatabaseSync, backup } from 'node:sqlite';
import { normalizeGroup } from './shared/schedule.mjs';
import { matchesSport } from './shared/student.mjs';
import { mkdirSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { mkdir, rename, readdir, rm } from 'node:fs/promises';
export const defaultSettings = { appearance: 'system', changeAlerts: true, morningEnabled: false, morningTime: '07:30', schoolDaysOnly: true, cleanChat: 'smart', seasonMode: 'auto', animations: true, lessonLead: -1, examLead: -1, weeklyDigest:false, overdueAlerts:false, quietEnabled:false, quietStart:'23:00', quietEnd:'07:00' };
export class Store {
  constructor(path) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.path = path;
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', chat_id TEXT, group_code TEXT NOT NULL DEFAULT '', sport TEXT NOT NULL DEFAULT 'all', notifications INTEGER NOT NULL DEFAULT 1);
      CREATE TABLE IF NOT EXISTS homework (user_id TEXT NOT NULL, group_code TEXT NOT NULL, lesson_key TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(user_id,group_code,lesson_key));
      CREATE TABLE IF NOT EXISTS days (date TEXT PRIMARY KEY, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS changes (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, detected_at TEXT NOT NULL, body TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS changes_date ON changes(date);
      CREATE TABLE IF NOT EXISTS state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS outbox (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0, next_attempt INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS settings (user_id TEXT PRIMARY KEY, body TEXT NOT NULL, change_cursor INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS photos (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, mime TEXT NOT NULL, data BLOB NOT NULL, created_at TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS photos_owner ON photos(user_id);
      CREATE TABLE IF NOT EXISTS telegram_messages (user_id TEXT NOT NULL, chat_id TEXT NOT NULL, message_id INTEGER NOT NULL, kind TEXT NOT NULL, sent_at INTEGER NOT NULL, body TEXT NOT NULL, next_attempt INTEGER NOT NULL DEFAULT 0, deleted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(chat_id,message_id));
      CREATE INDEX IF NOT EXISTS telegram_cleanup ON telegram_messages(deleted,next_attempt,sent_at);
      CREATE TABLE IF NOT EXISTS study_items (user_id TEXT NOT NULL, group_code TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(user_id,group_code,id));
      CREATE TABLE IF NOT EXISTS study_files (user_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, data BLOB NOT NULL, PRIMARY KEY(user_id,id));
      CREATE TABLE IF NOT EXISTS notification_reads (user_id TEXT NOT NULL, change_id INTEGER NOT NULL, PRIMARY KEY(user_id,change_id));
    `);
    // Additive migration: existing homework JSON and delivery history stay intact.
    for (const user of this.users()) this.ensureSettings(user.id);
  }
  state(key, fallback = null) { const row = this.db.prepare('SELECT value FROM state WHERE key=?').get(key); return row ? JSON.parse(row.value) : fallback; }
  setState(key, value) { this.db.prepare('INSERT INTO state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, JSON.stringify(value)); }
  user(id) { return this.db.prepare('SELECT * FROM users WHERE id=?').get(id); }
  touchUser(user) { this.db.prepare('INSERT INTO users(id,name) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name').run(user.id, user.name || ''); this.ensureSettings(user.id); return this.user(user.id); }
  startUser(user, chatId) { this.touchUser(user); this.db.prepare('UPDATE users SET chat_id=?,notifications=1 WHERE id=?').run(String(chatId), user.id); }
  preferences(id, group, sport) {
    const old = this.user(id);
    this.db.prepare('UPDATE users SET group_code=?,sport=? WHERE id=?').run(group, sport, id);
    if (old?.group_code !== group || old?.sport !== sport) this.setChangeCursor(id, this.latestChangeId());
  }
  users() { return this.db.prepare('SELECT * FROM users').all(); }
  ensureSettings(id) { this.db.prepare('INSERT OR IGNORE INTO settings(user_id,body,change_cursor) VALUES(?,?,?)').run(id, JSON.stringify(defaultSettings), this.latestChangeId()); }
  settings(id) { const row = this.db.prepare('SELECT body FROM settings WHERE user_id=?').get(id); return { ...defaultSettings, ...(row ? JSON.parse(row.body) : {}) }; }
  updateSettings(id, values) {
    this.ensureSettings(id);
    const before = this.settings(id), next = { ...before, ...values };
    this.db.prepare('UPDATE settings SET body=? WHERE user_id=?').run(JSON.stringify(next), id);
    if (before.changeAlerts !== next.changeAlerts) this.setChangeCursor(id, this.latestChangeId());
    return next;
  }
  latestChangeId() { return this.db.prepare('SELECT COALESCE(MAX(id),0) AS id FROM changes').get().id; }
  changeCursor(id) { return this.db.prepare('SELECT change_cursor FROM settings WHERE user_id=?').get(id)?.change_cursor || 0; }
  setChangeCursor(id, value) { this.db.prepare('UPDATE settings SET change_cursor=? WHERE user_id=?').run(value, id); }
  changesSince(id) { return this.db.prepare('SELECT id,body FROM changes WHERE id>? ORDER BY id LIMIT 3000').all(id).map(r => ({ id: r.id, change: JSON.parse(r.body) })); }
  records(user, group) { return this.db.prepare('SELECT body FROM homework WHERE user_id=? AND group_code=?').all(user, group).map(r => JSON.parse(r.body)); }
  record(user, group, key) { const row = this.db.prepare('SELECT body FROM homework WHERE user_id=? AND group_code=? AND lesson_key=?').get(user, group, key); return row ? JSON.parse(row.body) : null; }
  allHomework() { return this.db.prepare('SELECT user_id,body FROM homework').all().map(r => ({ userId: r.user_id, record: JSON.parse(r.body) })); }
  putRecord(user, record) {
    const previous = this.record(user, record.group, record.lessonKey);
    this.db.prepare('INSERT INTO homework VALUES(?,?,?,?) ON CONFLICT(user_id,group_code,lesson_key) DO UPDATE SET body=excluded.body').run(user, record.group, record.lessonKey, JSON.stringify(record));
    for (const id of previous?.photos || []) if (!(record.photos || []).includes(id)) this.deletePhoto(user, id);
  }
  deleteRecord(user, group, key) {
    const previous = this.record(user, group, key);
    this.db.prepare('DELETE FROM homework WHERE user_id=? AND group_code=? AND lesson_key=?').run(user, group, key);
    for (const id of previous?.photos || []) this.deletePhoto(user, id);
  }
  photo(user, id) { return this.db.prepare('SELECT * FROM photos WHERE user_id=? AND id=?').get(user, id); }
  ownsPhoto(user, id) { return !!this.db.prepare('SELECT id FROM photos WHERE user_id=? AND id=?').get(user, id); }
  photoBytes(user) { return this.db.prepare('SELECT COALESCE(SUM(length(data)),0) AS n FROM photos WHERE user_id=?').get(user).n; }
  putPhoto(user, id, mime, bytes, createdAt) { this.db.prepare('INSERT INTO photos VALUES(?,?,?,?,?)').run(id, user, mime, bytes, createdAt); }
  photoReferenced(user, id) { return [...this.db.prepare('SELECT body FROM homework WHERE user_id=?').all(user),...this.db.prepare('SELECT body FROM study_items WHERE user_id=?').all(user)].some(r => (JSON.parse(r.body).photos || []).includes(id)); }
  deletePhoto(user, id) { if (this.photoReferenced(user, id)) return false; this.db.prepare('DELETE FROM photos WHERE user_id=? AND id=?').run(user, id); return true; }
  cleanPhotos(now) {
    const cutoff = new Date(now.getTime() - 86400000).toISOString();
    const used = new Set(this.allHomework().flatMap(({ userId, record }) => (record.photos || []).map(id => JSON.stringify([userId, id]))));
    for(const row of this.db.prepare('SELECT user_id,body FROM study_items').all())for(const id of JSON.parse(row.body).photos||[])used.add(JSON.stringify([row.user_id,id]));
    for (const row of this.db.prepare('SELECT id,user_id FROM photos WHERE created_at<?').all(cutoff)) {
      if (!used.has(JSON.stringify([row.user_id, row.id]))) this.db.prepare('DELETE FROM photos WHERE user_id=? AND id=?').run(row.user_id, row.id);
    }
  }
  day(date) { const row = this.db.prepare('SELECT body FROM days WHERE date=?').get(date); return row ? JSON.parse(row.body) : null; }
  putDay(day) { this.db.prepare('INSERT INTO days VALUES(?,?) ON CONFLICT(date) DO UPDATE SET body=excluded.body').run(day.date, JSON.stringify(day)); }
  days(after, end) { return this.db.prepare('SELECT body FROM days WHERE date>? AND date<=? ORDER BY date').all(after, end).map(r => JSON.parse(r.body)); }
  putChange(change) { this.db.prepare('INSERT INTO changes(date,detected_at,body) VALUES(?,?,?)').run(change.date, change.detectedAt, JSON.stringify(change)); }
  changes(after) { return this.db.prepare('SELECT body FROM changes WHERE date>=? ORDER BY detected_at DESC,id DESC LIMIT 3000').all(after).map(r => JSON.parse(r.body)); }
  rememberMessage(userId, chatId, messageId, kind, now, body = {}) {
    if (!Number.isSafeInteger(messageId) || messageId <= 0 || String(chatId) !== String(userId)) return;
    this.db.prepare('INSERT OR IGNORE INTO telegram_messages(user_id,chat_id,message_id,kind,sent_at,body) VALUES(?,?,?,?,?,?)').run(String(userId),String(chatId),messageId,kind,now,JSON.stringify(body));
  }
  readChanges(userId, ids) {
    const insert=this.db.prepare('INSERT OR IGNORE INTO notification_reads(user_id,change_id) VALUES(?,?)');
    this.db.exec('BEGIN');
    try { for(const id of ids) insert.run(userId,id); this.db.exec('COMMIT'); }
    catch(e){this.db.exec('ROLLBACK');throw e;}
  }
  isChangeRead(userId,id) { return !!this.db.prepare('SELECT 1 FROM notification_reads WHERE user_id=? AND change_id=?').get(userId,id); }
  notificationPage(userId, group, sport, before = Number.MAX_SAFE_INTEGER, limit = 100) {
    // All historical changes remain available; use a cursor rather than a fixed seven-day window.
    const all=this.db.prepare('SELECT id,body FROM changes WHERE id<? ORDER BY id DESC').iterate(before);
    const rows=[];
    for(const row of all) {
      const change=JSON.parse(row.body);
      if(!change.groups.some(g=>normalizeGroup(g)===normalizeGroup(group)) || ![change.before,change.after].filter(Boolean).some(l=>matchesSport(l,sport))) continue;
      rows.push({id:row.id,change,read:this.isChangeRead(userId,row.id)});
      if(rows.length>=limit+1) break;
    }
    const more=rows.length>limit; if(more) rows.pop();
    return {rows,next:more ? rows.at(-1).id : null};
  }
  enqueue(id, userId, body) { this.db.prepare('INSERT OR IGNORE INTO outbox(id,user_id,body) VALUES(?,?,?)').run(id, userId, JSON.stringify(body)); }
  async backup(date) {
    if (this.path === ':memory:') return;
    if (!/^20\d{2}-\d{2}-\d{2}$/.test(date)) throw new Error('Invalid backup date');
    const dir=join(dirname(this.path),'backups'), name=basename(this.path)+'.'+date+'.sqlite';
    await mkdir(dir,{recursive:true,mode:0o700});
    const temp=join(dir,name+'.tmp'), target=join(dir,name);
    await rm(temp,{force:true});
    try {
      await backup(this.db,temp);
      const copy=new DatabaseSync(temp,{readOnly:true});
      try { if (copy.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw new Error('Backup integrity check failed'); } finally {copy.close();}
      await rename(temp,target);
      this.setState('backup',{date,status:'ok',checkedAt:new Date().toISOString()});
      const names=(await readdir(dir)).filter(n=>n.startsWith(basename(this.path)+'.') && /\.20\d{2}-\d{2}-\d{2}\.sqlite$/.test(n)).sort().reverse();
      for(const old of names.slice(7)) await rm(join(dir,old),{force:true});
    } catch(e) { this.setState('backup',{date,status:'error',checkedAt:new Date().toISOString()}); throw e; } finally {await rm(temp,{force:true});}
  }
  close() { this.db.close(); }
}
