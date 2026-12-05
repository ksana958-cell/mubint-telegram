import { createHash } from 'node:crypto';
import { cleanTelegramChat } from './clean-chat.mjs';
import { studySnapshot } from './study.mjs';
import { addDays, forGroup, normalizeGroup } from './shared/schedule.mjs';
import { reminderDue, matchesSport, changedFields } from './shared/student.mjs';
const scheduleRule = 'adaptive-v2.1';
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const shortDate = date => new Intl.DateTimeFormat('ru-RU', { timeZone: 'UTC', day: 'numeric', month: 'long' }).format(new Date(`${date}T12:00:00Z`));
const trimMessage = text => text.length > 4000 ? text.slice(0, 3920) + '\n…Все подробности в приложении.' : text;
const minute = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
export function moscowClock(now = new Date()) {
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Moscow', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
  return { date, time, after730: time >= '07:30' };
}
export function scheduleSlot(now, anchor = '2026-10-12') {
  const { date, time } = moscowClock(now);
  const available = time >= '20:00' ? date : addDays(date, -1);
  return available < anchor ? null : available;
}
export function monitorInterval(now) {
  const {time}=moscowClock(now), h=Number(time.slice(0,2));
  return (h>=6 && h<9 ? 5 : h>=9 && h<18 ? 10 : h>=18 && h<23 ? 30 : 120)*60000;
}
function taskSummary(record) {
  const lines = [record.content, ...(record.checklist || []).map(x => `${x.done ? '☑' : '☐'} ${x.text}`)];
  if (record.photos?.length) lines.push(`📷 Фото задания: ${record.photos.length}. Открой ДЗ, чтобы посмотреть.`);
  return lines.filter(Boolean).join('\n');
}
export function queueReminders(store, schedule, now = new Date()) {
  const { date, after730 } = moscowClock(now);
  if (!after730) return;
  for (const { userId, record: original } of store.allHomework()) {
    const record = schedule.syncRecord(userId, original), user = store.user(userId);
    if (!user?.chat_id || !user.notifications || record.done || !record.remind || !record.dueDate || record.dueDate<date) continue;
    const offsets=record.reminderOffsets??[record.reminderDays??3],sent=record.sentReminderOffsets??(record.remindedAt?offsets:[]);
    const eligible=offsets.filter(n=>!sent.includes(n)&&record.dueDate<=addDays(date,n)).sort((a,b)=>a-b);
    if(!eligible.length)continue;
    const offset=eligible[0];
    const id = hash([userId, record.group, record.lessonKey, record.version, ...(record.reminderOffsets?.length>1?[offset]:[])]);
    store.enqueue(id, userId, { type: 'homework', group: record.group, key: record.lessonKey, version: record.version, offset, eligible,
      text: trimMessage(`📚 ДЗ к ${shortDate(record.dueDate)}\n${record.title ? record.title+'\n' : ''}${record.subject}${record.lessonType ? ' · '+record.lessonType : ''}\nГруппа ${record.group}\n\n${taskSummary(record)}`) });
  }
}
export function queueChanges(store, now = new Date()) {
  const { date, time } = moscowClock(now);
  for (const user of store.users()) {
    const settings = store.settings(user.id);
    if (!user.notifications || !user.chat_id || !user.group_code || !settings.changeAlerts) { store.setChangeCursor(user.id, store.latestChangeId()); continue; }
    const rows = store.changesSince(store.changeCursor(user.id));
    if (!rows.length) continue;
    const byDate = new Map();
    for (const row of rows) {
      const c = row.change, variants = [c.before, c.after].filter(Boolean);
      if (c.date < date || (c.date === date && variants.every(l => l.end <= time)) || !c.groups.some(g => normalizeGroup(g) === normalizeGroup(user.group_code)) || !variants.some(l => matchesSport(l, user.sport))) continue;
      const list = byDate.get(c.date) || []; list.push(row); byDate.set(c.date, list);
    }
    store.db.exec('BEGIN');
    try {
      // Combine dates from one check, but split long batches so every event has a visible summary.
      const header=`🔔 Изменения расписания\nГруппа ${user.group_code}\n\n`;
      let batch=[], size=header.length;
      const flush=()=>{
        if(!batch.length)return;
        const changeIds=batch.map(r=>r.id), date=batch.at(-1).date;
        store.enqueue(hash(['schedule',user.id,changeIds]),user.id,{type:'schedule',date,group:user.group_code,sport:user.sport,changeIds,
          text:header+batch.map(r=>r.line).join('\n\n')});
        batch=[];size=header.length;
      };
      for(const [day,changes] of [...byDate.entries()].sort(([a],[b])=>a.localeCompare(b)))for(const {id,change:c} of changes){
        const l=c.after||c.before;
        const description=c.kind==='changed'?changedFields(c).map(f=>`${f.label}: ${f.before} → ${f.after}`).join('\n'):`${l.start}–${l.end} · ${l.type} · ${l.room||'аудитория не указана'}`;
        const line=trimMessage(`${shortDate(day)} · ${c.kind==='added'?'➕ Добавлено':c.kind==='removed'?'❌ Убрано из расписания':'🔄 Изменено'}: ${l.subject}\n${description}`).slice(0,3200);
        if(size+line.length+2>3800)flush();
        batch.push({id,date:day,line});size+=line.length+2;
      }
      flush();
      store.setChangeCursor(user.id, rows.at(-1).id);
      store.db.exec('COMMIT');
    } catch (e) { store.db.exec('ROLLBACK'); throw e; }
  }
}
export async function queueDigests(store, schedule, now = new Date()) {
  const { date, time } = moscowClock(now);
  const candidates = store.users().filter(user => {
    const s = store.settings(user.id), since = minute(time) - minute(s.morningTime);
    return user.notifications && user.chat_id && user.group_code && s.morningEnabled && since >= 0 && since <= 120 && store.state(`digest:${user.id}`) !== date;
  });
  if (!candidates.length) return;
  // A single shared source request, independent of the number of subscribers.
  if (now.getTime() - store.state('digest-source-attempt', 0) < 60000) return;
  store.setState('digest-source-attempt', now.getTime());
  const day = await schedule.getDay(date);
  if (day.status === 'unavailable') return; // A source failure must never become "no classes".
  for (const candidate of candidates) {
    // Settings may have changed while fetching the source.
    const user = store.user(candidate.id), s = store.settings(candidate.id);
    if (!user?.notifications || !user.chat_id || !user.group_code || !s.morningEnabled || time < s.morningTime || minute(time) - minute(s.morningTime) > 120) continue;
    const lessons = forGroup(day.lessons, user.group_code).filter(l => !l.cancelled && matchesSport(l, user.sport)).sort((a,b) => a.start.localeCompare(b.start));
    // Only a fresh response can prove that today has no classes.
    if (!lessons.length && day.status !== 'live') continue;
    store.db.exec('BEGIN');
    try {
      if (lessons.length || !s.schoolDaysOnly) {
        const tasks = store.records(user.id, user.group_code).map(r => schedule.syncRecord(user.id, r)).filter(r => !r.done && r.dueDate === date);
        const first = lessons[0], last = lessons.at(-1);
        const timetable = lessons.length ? `📅 Занятий: ${lessons.length}\n🕒 Учебный день: ${first.start}–${last.end}\n\nПервая пара: ${first.subject}\n${first.online ? 'Онлайн' : 'Аудитория'}: ${first.room || 'не указана'}` : 'На сегодня занятия не опубликованы.';
        const homework = tasks.length ? `\n\n📚 ДЗ на сегодня:\n${tasks.map(r => `• ${r.subject}: ${taskSummary(r).slice(0, 250)}`).join('\n')}` : '\n\nДЗ на сегодня в приложении нет.';
        store.enqueue(hash(['digest', user.id, date]), user.id, { type: 'digest', date, group: user.group_code, sport: user.sport, morningTime: s.morningTime,
          text: trimMessage(`☀️ Доброе утро! ${shortDate(date)}\nГруппа ${user.group_code}\n\n${timetable}${homework}${day.status !== 'live' ? '\n\n⚠️ Источник недоступен: расписание из сохранённой копии.' : ''}`) });
      }
      store.setState(`digest:${user.id}`, date);
      store.db.exec('COMMIT');
    } catch (e) { store.db.exec('ROLLBACK'); throw e; }
  }
}
export function quietAt(settings,time){
 if(!settings.quietEnabled||settings.quietStart===settings.quietEnd)return false;
 return settings.quietStart<settings.quietEnd?time>=settings.quietStart&&time<settings.quietEnd:time>=settings.quietStart||time<settings.quietEnd;
}
export function queueStudyNotifications(store,now=new Date()){
 const {date,time}=moscowClock(now),current=minute(time);
 for(const user of store.users()){
  if(!user.notifications||!user.chat_id||!user.group_code)continue;
  const settings=store.settings(user.id),group=user.group_code,sport=user.sport;
  const enqueue=(type,identity,body)=>store.enqueue(hash([type,user.id,identity]),user.id,{type,group,sport,date,...body});
  const day=store.day(date),lessons=forGroup(day?.status==='unavailable'?[]:day?.lessons||[],group).filter(l=>!l.cancelled&&matchesSport(l,sport));
  if(settings.lessonLead>0)for(const l of lessons){
   const delta=minute(l.start)-current;
   if(delta>0&&delta<=settings.lessonLead)enqueue('lesson',[date,l.start,l.subject,l.type],{lesson:l,lead:settings.lessonLead,text:'⏰ Скоро пара\n'+l.subject+'\n'+l.start+' · '+(l.room||'Аудитория не указана')});
  }
  if(current>=450&&(settings.examLead>0||settings.weeklyDigest||settings.overdueAlerts)){
   const snapshot=studySnapshot(store,user.id,group,sport,date);
   if(settings.examLead>0)for(const l of snapshot.exams.filter(l=>l.date>=date&&l.date<=addDays(date,settings.examLead)&&(l.date!==date||l.start>time)&&!/консультаци/i.test(l.type))){
    if(snapshot.items.some(i=>i.kind==='exam'&&i.examKey===l.examKey&&i.done))continue;
    enqueue('exam',[l.date,l.examKey,settings.examLead],{lesson:l,lead:settings.examLead,text:'🎓 Приближается '+l.type.toLowerCase()+'\n'+l.subject+'\n'+shortDate(l.date)+' · '+l.start});
   }
   const tasks=store.records(user.id,group);
   if(settings.overdueAlerts)for(const r of tasks.filter(r=>!r.done&&r.dueDate&&r.dueDate<date&&r.dueDate>=addDays(date,-7))){
    enqueue('overdue',[r.lessonKey,r.dueDate],{key:r.lessonKey,due:r.dueDate,text:'📚 Просрочено: '+(r.title||r.subject)+'\nСрок: '+shortDate(r.dueDate)});
   }
   if(settings.weeklyDigest&&new Date(date+'T12:00:00Z').getUTCDay()===0&&current>=1080){
    const from=addDays(date,-6),next=addDays(date,7),due=tasks.filter(r=>r.dueDate>=from&&r.dueDate<=date);
    const count=(a,b)=>snapshot.lessons.filter(l=>l.date>=a&&l.date<=b).length;
    const known=(a,b)=>snapshot.knownDays.filter(d=>d>=a&&d<=b).length;
    enqueue('weekly',date,{text:'📊 Итоги недели\n'+shortDate(from)+' — '+shortDate(date)+'\nПар по расписанию: '+count(from,date)+' (известно '+known(from,date)+'/7 дней)\nДЗ к этой неделе: '+due.filter(r=>r.done).length+'/'+due.length+' выполнено\nСледующая неделя: '+count(addDays(date,1),next)+' известных пар ('+known(addDays(date,1),next)+'/7 дней)'});
   }
  }
 }
}
function studyStale(store,body,user,settings,clock){
 if(!user||user.group_code!==body.group||user.sport!==body.sport)return true;
 if(body.type==='weekly')return !settings.weeklyDigest||body.date!==clock.date;
 if(body.type==='overdue'){const r=store.record(user.id,body.group,body.key);return !settings.overdueAlerts||!r||r.done||r.dueDate!==body.due||r.dueDate>=clock.date||r.dueDate<addDays(clock.date,-7);}
 const l=body.lesson,lead=body.type==='lesson'?settings.lessonLead:settings.examLead;
 if(!l||lead!==body.lead||lead<=0)return true;
 const day=store.day(l.date);
 if(!day||day.status==='unavailable'||!forGroup(day.lessons,body.group).some(x=>!x.cancelled&&matchesSport(x,body.sport)&&x.subject===l.subject&&x.type===l.type&&x.start===l.start))return true;
 if(body.type==='lesson')return l.date!==clock.date||minute(l.start)<=minute(clock.time);
 return l.date<clock.date||(l.date===clock.date&&l.start<=clock.time)||studySnapshot(store,user.id,body.group,body.sport,clock.date).items.some(i=>i.kind==='exam'&&i.examKey===l.examKey&&i.done);
}
export async function deliverOutbox(store, telegram, now = new Date()) {
  const clock = moscowClock(now);
  const pending = store.db.prepare("SELECT * FROM outbox WHERE status='pending' AND next_attempt<=? ORDER BY rowid LIMIT 15").all(now.getTime());
  for (const item of pending) {
    const body = JSON.parse(item.body), user = store.user(item.user_id), settings = store.settings(item.user_id);
    const record = body.type === 'homework' ? store.record(item.user_id, body.group, body.key) : null;
    const stale = body.type === 'homework' ? !record || record.version !== body.version || record.done || !record.remind || (record.sentReminderOffsets??(record.remindedAt?(record.reminderOffsets??[record.reminderDays??3]):[])).includes(body.offset??record.reminderDays??3) || !record.dueDate || record.dueDate < clock.date
      : body.type === 'schedule' ? !settings.changeAlerts || body.date < clock.date || user?.group_code !== body.group || user?.sport !== body.sport
      : body.type === 'digest' ? !settings.morningEnabled || settings.morningTime !== body.morningTime || body.date !== clock.date || minute(clock.time) - minute(body.morningTime) > 120 || user?.group_code !== body.group || user?.sport !== body.sport
      : ['lesson','exam','weekly','overdue'].includes(body.type) ? studyStale(store,body,user,settings,clock) : true;
    if (stale || !user?.notifications || !user?.chat_id) { store.db.prepare("UPDATE outbox SET status='cancelled' WHERE id=?").run(item.id); continue; }
    if(body.type==='homework'&&body.offset!==undefined&&record?.reminderOffsets?.some(n=>n<body.offset&&record.dueDate<=addDays(clock.date,n)&&!(record.sentReminderOffsets||[]).includes(n))){store.db.prepare("UPDATE outbox SET status='cancelled' WHERE id=?").run(item.id);continue;}
    if(body.type!=='schedule'&&quietAt(settings,clock.time)){store.db.prepare('UPDATE outbox SET next_attempt=? WHERE id=?').run(now.getTime()+60000,item.id);continue;}
    try {
      const sent = await telegram.call('sendMessage', { chat_id: user.chat_id, text: body.text,
        reply_markup: telegram.keyboard(['homework','overdue','exam'].includes(body.type) ? 'homework' : body.type === 'schedule' ? 'changes' : 'today', body.date || record?.dueDate) });
      const current = body.type === 'homework' ? store.record(item.user_id, body.group, body.key) : null;
      store.db.exec('BEGIN');
      try {
        store.db.prepare("UPDATE outbox SET status='sent' WHERE id=?").run(item.id);
        store.rememberMessage(item.user_id,user.chat_id,sent?.message_id,body.type,now.getTime(),body);
        if (current && current.version === body.version) store.putRecord(item.user_id, { ...current, remindedAt: now.toISOString(), sentReminderOffsets:[...new Set([...(current.sentReminderOffsets??[]),...(body.eligible??[body.offset??current.reminderDays??3])])] });
        store.db.exec('COMMIT');
      } catch (e) { store.db.exec('ROLLBACK'); throw e; }
    } catch (error) {
      if (error.code === 403) store.db.prepare('UPDATE users SET notifications=0 WHERE id=?').run(item.user_id);
      const seconds = Math.max(error.retryAfter || 0, Math.min(3600, 30 * 2 ** Math.min(item.attempts, 7)));
      store.db.prepare('UPDATE outbox SET attempts=attempts+1,next_attempt=? WHERE id=?').run(now.getTime() + seconds * 1000, item.id);
    }
  }
}
export class Jobs {
  constructor(store, schedule, telegram, config, now = () => new Date()) { Object.assign(this, { store, schedule, telegram, config, now }); this.busy = false; }
  async tick() {
    if (this.busy) return;
    this.busy = true;
    try {
      const now = this.now(), { date } = moscowClock(now), slot = scheduleSlot(now, this.config.anchor);
      const check = this.store.state('schedule-job', {}), first = !this.store.state('warmup-done');
      if (first || check.rule !== scheduleRule || (slot && check.slot !== slot) || now.getTime() >= (check.retryAt || 0)) {
        this.store.setState('schedule-job', { rule: scheduleRule, slot, partial: true, retryAt: now.getTime() + 900000 });
        const full = first || check.slot !== slot || check.rule !== scheduleRule || !!check.fullRetry;
        const result = await this.schedule.check(date, full ? 14 : 2);
        this.store.setState('warmup-done', true);
        this.store.setState('schedule-job', { rule: scheduleRule, slot, partial: result.status !== 'completed', fullRetry: full && result.status !== 'completed', retryAt: this.now().getTime() + (result.status !== 'completed' ? Math.max(900000, monitorInterval(now)) : monitorInterval(now)) });
      }
      queueReminders(this.store, this.schedule, this.now());
      await queueDigests(this.store, this.schedule, this.now());
      queueChanges(this.store, this.now());
      queueStudyNotifications(this.store,this.now());
      if (this.telegram) { await deliverOutbox(this.store, this.telegram, this.now()); await cleanTelegramChat(this.store,this.telegram,this.now()); }
      if (this.store.backup && this.store.state('backup')?.date !== date) {
        try { await this.store.backup(date); } catch { console.error('Резервная копия не создана.'); }
      }
      if (this.store.state('photo-cleanup') !== date) { this.store.cleanPhotos(this.now()); this.store.setState('photo-cleanup', date); }
    } finally { this.busy = false; }
  }
  start() {
    const run = () => this.tick().catch(() => console.error('Фоновая задача не завершилась. Будет повторена.'));
    void run(); this.timer = setInterval(run, 30000);
  }
  stop() { clearInterval(this.timer); }
}
