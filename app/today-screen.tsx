import {useState,type ReactNode} from 'react';
import {ArrowRight,BellRing,CalendarDays,ChevronDown,ChevronUp,Clock3,MapPin,RefreshCw,WifiOff} from 'lucide-react';
import type {Lesson,ScheduleDay} from '@/lib/schedule';
import type {ScheduleChange} from '@/lib/schedule-diff';
import {matchesSport,withChanges,type SportChoice,type Homework} from '@/lib/student';
import {LiveLesson} from './live-lesson';
import {TodayOverview} from './today-overview';
import type {StudyStore} from './study';
type Card=ReturnType<typeof withChanges>[number];
type Props={group:string|null;today:string;now:string;days:Record<string,ScheduleDay>;sport:SportChoice;changes:ScheduleChange[];tasks:Homework[];ready:boolean;study:StudyStore;onLesson:(l:Lesson)=>void;onCalendar:(date:string)=>void;onTasks:()=>void;onExam:()=>void;onChanges:()=>void;onRefresh:()=>void;renderCancelled:(c:Card)=>ReactNode};
export function TodayScreen({group,today,now,days,sport,changes,tasks,ready,study,onLesson,onCalendar,onTasks,onExam,onChanges,onRefresh,renderCancelled}:Props){
 const [expanded,setExpanded]=useState(false);
 const day=days[today],known=!!day&&day.status!=='unavailable';
 const cards=withChanges(day?.lessons||[],today,changes).filter(c=>matchesSport(c.lesson,sport));
 const active=cards.filter(c=>!c.lesson.cancelled), cancelled=cards.filter(c=>c.lesson.cancelled), lessons=active.map(c=>c.lesson);
 const next=now?lessons.find(l=>l.end>now):undefined;
 const ongoing=!!next&&next.start<=now;
 const todayChanges=changes.filter(c=>c.date===today);
 const exam=study.exams.filter(e=>e.date>=today&&matchesSport(e,sport)).sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start))[0];
 const plans=study.items.filter(i=>i.kind==='plan'&&i.date===today).sort((a,b)=>a.start.localeCompare(b.start));
 const due=tasks.filter(r=>!r.done&&r.dueDate&&r.dueDate<=today);
 return <section className="today-screen" aria-label="Текущий учебный день">
 <div className="today-hero"><div className="today-hero-kicker">{new Intl.DateTimeFormat('ru-RU',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(today+'T12:00:00Z'))} · МСК</div>
 <h2>{!day?'Загружаем расписание':!known?'Расписание недоступно':!lessons.length?'Сегодня нет опубликованных пар':!now?'Твой учебный день':ongoing?'Сейчас идёт пара':next?'Следующая пара':'Учебный день завершён'}</h2>
 {next&&known&&<><h3>{next.subject}</h3><div className="today-hero-meta"><span><Clock3 size={15}/>{next.start}–{next.end}</span><span><MapPin size={15}/>{next.online?'Онлайн':next.room?'Ауд. '+next.room:'Аудитория не указана'}</span><span>{next.type}</span></div><LiveLesson lessons={lessons} now={now} date={today} today={today}/></>}
 {known&&lessons.length>0&&<p className="today-end">Конец учебного дня · {lessons.map(l=>l.end).sort().at(-1)}</p>}
 {day&&day.status!=='live'&&<p className="today-source-note">{known?'Показана сохранённая копия.':'Это не означает, что пар нет.'}</p>}</div>
 <TodayOverview group={group} day={day} lessons={lessons} now={now} today={today} days={days} sport={sport} tasks={tasks} ready={ready} onOpenDay={onCalendar} onTasks={onTasks}/>
 <div className="today-columns"><div className="today-agenda"><header><h2>Расписание дня</h2><button className="text-button" onClick={onRefresh} aria-label="Обновить расписание"><RefreshCw size={17}/></button></header>
 {!known?<p role="status">{day?<><WifiOff size={16}/> Не удалось получить расписание. <button className="text-button" onClick={onRefresh}>Повторить</button></>:'Получаем расписание…'}</p>:active.length?active.map(({lesson:l,change})=><button className={'today-lesson '+(now&&l.end<=now?'finished':now&&l.start<=now&&now<l.end?'current':'')} key={l.id} onClick={()=>onLesson(l)}><span className="today-lesson-time"><strong>{l.start}</strong><small>{l.end}</small></span><span className={'today-lesson-line '+l.kind}/><span className="today-lesson-content"><strong>{l.subject}</strong><small>{l.type} · {l.online?'Онлайн':l.room?'Ауд. '+l.room:'Аудитория не указана'}</small>{l.teacher&&<small>{l.teacher}</small>}{change&&<small className="today-update">Расписание изменилось</small>}</span><span className="today-lesson-status">{now&&l.end<=now?'Завершена':now&&l.start<=now&&now<l.end?'Сейчас':<ArrowRight size={16}/>}</span></button>):<p>Для выбранной группы на сегодня пары не опубликованы.</p>}
 {cancelled.length>0&&<div className="cancelled-group"><button className="cancelled-toggle" aria-expanded={expanded} onClick={()=>setExpanded(v=>!v)}><span>Отменённые и убранные · {cancelled.length}</span>{expanded?<ChevronUp size={16}/>:<ChevronDown size={16}/>}</button>{expanded&&cancelled.map(renderCancelled)}</div>}
 </div><aside className="today-side"><section className="today-summary-card"><header><h2>Задания на сегодня</h2><button className="text-button" onClick={onTasks}>Все <ArrowRight size={14}/></button></header>{!ready?<p>Загружаем задания…</p>:due.length?due.slice(0,5).map(r=><button key={r.lessonKey} className="today-summary-row" onClick={onTasks}><strong>{r.title||r.subject}</strong><small>{r.dueDate<today?'Просрочено':'Сдать сегодня'}</small></button>):<p>Нет заданий к сегодняшнему дню.</p>}</section>
 {exam&&<section className="today-summary-card"><header><h2>Ближайшая сессия</h2><button className="text-button" onClick={onExam}>К подготовке</button></header><strong>{exam.subject}</strong><p>{exam.type} · {exam.date.split('-').reverse().join('.')}</p></section>}
 <section className="today-summary-card"><header><h2>Личные дела</h2><button className="text-button" onClick={()=>onCalendar(today)}><CalendarDays size={16}/>Календарь</button></header>{!study.ready?<p>Загружаем…</p>:plans.length?plans.map(p=><button key={p.id} className="today-summary-row" onClick={()=>onCalendar(today)}><strong>{p.title}</strong><small>{p.start}–{p.end}</small></button>):<p>На сегодня личных дел нет.</p>}</section>
 <section className="today-summary-card"><header><h2>Изменения сегодня</h2><button className="text-button" onClick={onChanges}><BellRing size={16}/>История</button></header><p>{todayChanges.length?'Зафиксировано изменений: '+todayChanges.length:'В загруженной истории нет изменений на сегодня.'}</p></section></aside></div>
 </section>;
}
