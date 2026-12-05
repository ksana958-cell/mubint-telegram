import { useEffect,useState } from 'react';
import { apiFetch } from './telegram';
import { addDays,type Lesson,type ScheduleDay } from '@/lib/schedule';
import { matchesSport,type Homework,type SportChoice } from '@/lib/student';
export function TodayOverview({group,day,lessons,now,today,days,sport,tasks,ready,onOpenDay,onTasks}:{group:string|null;day?:ScheduleDay;lessons:Lesson[];now:string;today:string;days:Record<string,ScheduleDay>;sport:SportChoice;tasks:Homework[];ready:boolean;onOpenDay:(d:string)=>void;onTasks:()=>void}){
 const remaining=lessons.filter(l=>l.end>now).length;
 const [remote,setRemote]=useState<string|null>(null);
 useEffect(()=>{setRemote(null);if(!group||!day||day.status==='unavailable'||!now||remaining)return;const c=new AbortController();void apiFetch('/api/next-study-day?'+new URLSearchParams({group,after:today,sport}),{signal:c.signal}).then(r=>r.ok?r.json():null).then(d=>{if(!c.signal.aborted&&d)setRemote(d.date);}).catch(()=>{});return()=>c.abort();},[group,day?.fetchedAt,day?.status,!!now,remaining,today,sport]);
 const due=tasks.filter(r=>!r.done&&r.dueDate).sort((a,b)=>a.dueDate.localeCompare(b.dueDate));
 const local=Object.values(days).filter(d=>d.date>today&&d.status!=='unavailable').sort((a,b)=>a.date.localeCompare(b.date)).find(d=>d.lessons.some(l=>!l.cancelled&&matchesSport(l,sport)));
 const next=[local?.date,remote].filter((d):d is string=>!!d).sort()[0];
 return <section className="today-overview"><div className="today-metrics"><div><small>Пары сегодня</small><strong>{day&&day.status!=='unavailable'?lessons.length:'—'}</strong></div><div><small>Осталось</small><strong>{day&&day.status!=='unavailable'&&now?remaining:'—'}</strong></div><button onClick={onTasks}><small>ДЗ сегодня</small><strong>{ready?due.filter(r=>r.dueDate===today).length:'—'}</strong></button></div>
 {day&&day.status!=='unavailable'&&now&&!remaining&&<div className="next-study-day"><div><strong>{next?'Следующий известный учебный день':'Следующий учебный день'}</strong><p>{next?next.split('-').reverse().join('.'):'Проверь календарь — новые дни могут быть ещё не загружены.'}</p></div><button className="secondary-button" onClick={()=>onOpenDay(next||addDays(today,1))}>Открыть</button></div>}
 {due.some(r=>r.dueDate>today)&&<div className="next-study-day"><div><strong>Ближайшее задание</strong><p>{due.find(r=>r.dueDate>today)?.title||due.find(r=>r.dueDate>today)?.subject} · {due.find(r=>r.dueDate>today)?.dueDate.split('-').reverse().join('.')}</p></div><button className="secondary-button" onClick={onTasks}>К заданиям</button></div>}</section>;
}
