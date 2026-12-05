
const HOUR=3600000;
export function shouldDelete(store,row,now) {
  const age=now.getTime()-row.sent_at, mode=store.settings(row.user_id).cleanChat;
  if(mode==='classic' || age<0 || age>=47.5*HOUR) return false;
  const body=JSON.parse(row.body);
  if(row.kind==='command')return true;
  if(row.kind==='version')return age>=5*60000;
  // Existing 2.2.0 service messages are also eligible for the shorter lifetime.
  if(row.kind==='service')return age>=(body.command==='/help'?5:1)*60000;
  if(row.kind==='digest')return age>=36*HOUR || !!store.db.prepare("SELECT 1 FROM telegram_messages WHERE user_id=? AND kind='digest' AND sent_at>? AND deleted=0").get(row.user_id,row.sent_at);
  if(row.kind==='homework') {
    const task=store.record(row.user_id,body.group,body.key);
    return !task || task.done || age>=36*HOUR;
  }
  if(row.kind==='lesson')return age>=2*HOUR;
  if(['exam','weekly','overdue'].includes(row.kind))return age>=36*HOUR;
  if(row.kind==='schedule')return mode==='minimal' && Array.isArray(body.changeIds) && body.changeIds.length>0 && body.changeIds.every(id=>store.isChangeRead(row.user_id,id));
  return false;
}
export async function cleanTelegramChat(store,telegram,now=new Date()) {
  const cutoff=now.getTime()-47.5*HOUR;
  // Telegram rejects deletion after 48h. Never touch unknown/expired messages or arbitrary chat text.
  store.db.prepare('DELETE FROM telegram_messages WHERE sent_at<=?').run(cutoff);
  const rows=store.db.prepare('SELECT * FROM telegram_messages WHERE deleted=0 AND sent_at>? AND next_attempt<=? ORDER BY sent_at').all(cutoff,now.getTime());
  let count=0;
  for(const row of rows) {
    if(count>=25)break;
    if(row.chat_id!==row.user_id || !shouldDelete(store,row,now))continue;
    count++;
    try {
      await telegram.call('deleteMessage',{chat_id:row.chat_id,message_id:row.message_id});
      store.db.prepare('UPDATE telegram_messages SET deleted=1 WHERE chat_id=? AND message_id=?').run(row.chat_id,row.message_id);
    } catch(e) {
      // Deletion failure never affects notification delivery or event history.
      const delay=Math.max(60000,(e.retryAfter||0)*1000);
      store.db.prepare('UPDATE telegram_messages SET next_attempt=? WHERE chat_id=? AND message_id=?').run(now.getTime()+delay,row.chat_id,row.message_id);
      if(e.code===429)break;
    }
  }
}
