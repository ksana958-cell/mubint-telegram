import { addDays,type Lesson,type ScheduleDay } from '@/lib/schedule';
import { matchesSport,type Homework,type SportChoice } from '@/lib/student';
export function TodayOverview({day,lessons,now,today,days,sport,tasks,ready,onOpenDay,onTasks}:{day?:ScheduleDay;lessons:Lesson[];now:string;today:string;days:Record<string,ScheduleDay>;sport:SportChoice;tasks:Homework[];ready:boolean;onOpenDay:(d:string)=>void;onTasks:()=>void}){
 const remaining=lessons.filter(l=>l.end>now).length;
 const due=tasks.filter(r=>!r.done&&r.dueDate).sort((a,b)=>a.dueDate.localeCompare(b.dueDate));
 const next=Object.values(days).filter(d=>d.date>today&&d.status!=='unavailable').sort((a,b)=>a.date.localeCompare(b.date)).find(d=>d.lessons.some(l=>!l.cancelled&&matchesSport(l,sport)));
 return <section className="today-overview"><div className="today-metrics"><div><small>Пары сегодня</small><strong>{day&&day.status!=='unavailable'?lessons.length:'—'}</strong></div><div><small>Осталось</small><strong>{day&&day.status!=='unavailable'&&now?remaining:'—'}</strong></div><button onClick={onTasks}><small>ДЗ сегодня</small><strong>{ready?due.filter(r=>r.dueDate===today).length:'—'}</strong></button></div>
 {day&&day.status!=='unavailable'&&now&&!remaining&&<div className="next-study-day"><div><strong>{next?'Следующий известный учебный день':'Следующий учебный день'}</strong><p>{next?next.date.split('-').reverse().join('.'):'Проверь календарь — новые дни могут быть ещё не загружены.'}</p></div><button className="secondary-button" onClick={()=>onOpenDay(next?.date||addDays(today,1))}>Открыть</button></div>}
 {due.length>0&&<div className="next-study-day"><div><strong>Ближайшее задание</strong><p>{due[0].subject} · {due[0].dueDate.split('-').reverse().join('.')}</p></div><button className="secondary-button" onClick={onTasks}>К заданиям</button></div>}</section>;
}
