import { useEffect,useState,useRef } from 'react';
import { BellRing,CheckCheck,ChevronRight,RefreshCw } from 'lucide-react';
import { apiFetch } from './telegram';
import { changedFields } from '@/lib/student';
import type {ScheduleChange} from '@/lib/schedule-diff';
type Entry={id:number;change:ScheduleChange;read:boolean};
export function useNotifications(group:string|null,choosing:boolean,revision:number,sport:string) {
  const [rows,setRows]=useState<Entry[]>([]),[next,setNext]=useState<number|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const scope=useRef('');scope.current=group||'';
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    setRows([]);setNext(null);setError('');if(!group||choosing){setBusy(false);return;}
    const c=new AbortController();setBusy(true);
    void apiFetch('/api/notifications?group='+encodeURIComponent(group),{signal:c.signal}).then(async r=>{if(!r.ok)throw Error('Не удалось получить историю.');return r.json();}).then(d=>{if(!c.signal.aborted){setRows(d.rows);setNext(d.next);}}).catch(e=>{if(!c.signal.aborted)setError(e.message);}).finally(()=>{if(!c.signal.aborted)setBusy(false);});
    return ()=>c.abort();
  },[group,choosing,revision,sport,retry]);
  const mark=async(ids:number[])=>{
    if(!group||!ids.length)return;
    try{const r=await apiFetch('/api/notifications?group='+encodeURIComponent(group),{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids:ids.slice(0,500)})});if(!r.ok)throw Error('Не удалось сохранить прочтение.');const d=await r.json();if(scope.current===group)setRows(old=>old.map(x=>d.ids.includes(x.id)?{...x,read:true}:x));}
    catch(e){if(scope.current===group)setError(e instanceof Error?e.message:'Нет связи.');}
  };
  const more=async()=>{
    if(!group||!next||busy)return;setBusy(true);setError('');
    try{const r=await apiFetch('/api/notifications?group='+encodeURIComponent(group)+'&before='+next);if(!r.ok)throw Error('Не удалось загрузить архив.');const d=await r.json();if(scope.current===group){setRows(old=>[...old,...d.rows.filter((x:Entry)=>!old.some(y=>y.id===x.id))]);setNext(d.next);}}
    catch(e){if(scope.current===group)setError(e instanceof Error?e.message:'Нет связи.');}finally{if(scope.current===group)setBusy(false);}
  };
  return {rows,next,error,busy,mark,more,reload:()=>setRetry(n=>n+1),unread:rows.filter(r=>!r.read).length};
}
export function NotificationCenter({data,onDay}:{data:ReturnType<typeof useNotifications>;onDay:(d:string)=>void}){
  const [filter,setFilter]=useState('all');
  const list=data.rows.filter(r=>filter==='all'||(filter==='unread'?!r.read:filter===r.change.kind));
  return <section className="notification-center"><div className="notification-head"><div><h2>История расписания</h2><p>Все изменения сохраняются даже после очистки Telegram.</p></div><button className="secondary-button" onClick={()=>void data.mark(data.rows.filter(r=>!r.read).map(r=>r.id))}><CheckCheck size={17}/>Прочитано (загруженные)</button></div>
  <div className="task-filter">{[['all','Все'],['unread','Новые'],['added','Добавления'],['removed','Отмены'],['changed','Замены']].map(([key,label])=><button key={key} aria-pressed={filter===key} className={filter===key?'active':''} onClick={()=>setFilter(key)}>{label}</button>)}</div>
  {data.error&&<p role="alert">{data.error} <button className="text-button" onClick={data.reload}><RefreshCw size={15}/>Повторить</button></p>}
  {list.map(({id,change:c,read})=>{const l=c.after||c.before;if(!l)return null;return <article key={id} className={`notification-item ${read?'read':'unread'}`}><BellRing size={19}/><div><small>{c.date.split('-').reverse().join('.')} · {c.kind==='added'?'Добавлено':c.kind==='removed'?'Убрано из расписания':'Изменено'}{!read?' · Новое':''}</small><h3>{l.subject}</h3><p>{l.type} · {l.start}–{l.end} · {l.room||'Аудитория не указана'}</p>{changedFields(c).map(f=><p key={f.label}>{f.label}: <del>{f.before}</del> → <strong>{f.after}</strong></p>)}<div className="notification-actions">{!read&&<button className="text-button" onClick={()=>void data.mark([id])}>Прочитано</button>}<button className="text-button" onClick={()=>onDay(c.date)}>К расписанию <ChevronRight size={14}/></button></div></div></article>})}
  {!list.length&&!data.busy&&!data.error&&<p>В этом разделе пока нет событий.</p>}{data.busy&&<p role="status">Загрузка…</p>}{data.next&&<button className="secondary-button" disabled={data.busy} onClick={()=>void data.more()}>Загрузить более ранние изменения</button>}</section>;
}
