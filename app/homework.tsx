"use client";
import { apiFetch, storage, telegram, botLink } from "./telegram";

import { useEffect, useId, useRef, useState } from "react";
import { ArrowUpRight, Check, CheckCheck, BellRing, CalendarDays, ClipboardList, LoaderCircle, Pencil, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { homeworkKey, reminderDue, type Homework } from "@/lib/student";
import { addDays, type Lesson } from "@/lib/schedule";
import { PhotoPicker, PhotoGallery } from "./photos";
import type { ChecklistItem } from "@/lib/student";
import {TaskMaterials} from './study';
import type { HomeworkDraft, HomeworkStore } from "./use-homework";

const shortDate = (date: string) => !date ? "дата пока не опубликована" : new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`));

export function HomeworkAccess({ store }: { store: HomeworkStore }) {
  if (store.ready) return null;
  return <div className="homework-access" role="status">
    {store.loading ? <><LoaderCircle size={15} className="spinning" /> Загружаем личные задания…</> : <>
      <span>{store.error || "Задания пока недоступны."}</span>
      {store.authRequired ? <a className="text-button" href={botLink} target="_blank" rel="noreferrer">Открыть бота <ArrowUpRight size={14} /></a> : <button className="text-button" onClick={store.reload}><RefreshCw size={14} /> Повторить</button>}
    </>}
  </div>;
}

function HomeworkEditor({ record, subject, sourceDate, group, type, store, onClose, personal=false }: { record?: Homework; subject: string; sourceDate: string; group: string; type?: string; store: HomeworkStore; onClose: () => void; personal?: boolean }) {
  const id = useId();
  const standalone=record?.standalone??personal;
  const draftKey=`task-draft:${group}:${record?.lessonKey||JSON.stringify([sourceDate,subject,type,standalone])}`;
  const [draft]=useState(()=>{try{const d=JSON.parse(storage.getItem(draftKey)||'null');return d&&d.base===(record?.editRevision||record?.updatedAt||null)?d:null;}catch{return null;}});
  const [taskKey]=useState<string>(record?.lessonKey||draft?.taskKey||`task:${crypto.randomUUID()}`);
  const [title,setTitle]=useState<string>(draft?.title??record?.title??'');
  const [priority,setPriority]=useState<'low'|'normal'|'high'>(draft?.priority??record?.priority??'normal');
  const [reminderOffsets,setReminderOffsets]=useState<number[]>(draft?.reminderOffsets??record?.reminderOffsets??[record?.reminderDays??3]);
  const reminderDays=Math.max(...reminderOffsets,0);
  const [materialIds,setMaterialIds]=useState<string[]>(draft?.materialIds??record?.materialIds??[]);
  const [links,setLinks]=useState<string>(draft?.links??(record?.links||[]).join('\n'));
  const [expectedRevision]=useState(record ? record.editRevision||record.updatedAt : null);
  const [lessonType, setLessonType] = useState<string>(draft?.lessonType ?? record?.lessonType ?? type ?? "");
  const [content, setContent] = useState(draft?.content ?? record?.content ?? "");
  const [dueDate, setDueDate] = useState(draft?.dueDate ?? record?.dueDate ?? "");
  const [autoTarget, setAutoTarget] = useState(draft?.autoTarget ?? record?.autoTarget ?? !standalone);
  const [remind, setRemind] = useState(draft?.remind ?? record?.remind ?? store.remindersAvailable);
  const [done, setDone] = useState<boolean>(draft?.done ?? record?.done ?? false);
  const [photos, setPhotos] = useState<string[]>(draft?.photos ?? record?.photos ?? []);
  const [checklist, setChecklist] = useState<ChecklistItem[]>(draft?.checklist ?? record?.checklist ?? []);
  const [uploading, setUploading] = useState(false);
  const [materialUploading,setMaterialUploading]=useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [next, setNext] = useState<Lesson[]>([]);
  const [checking, setChecking] = useState(true);
  const [checkError, setCheckError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(()=>{storage.setItem(draftKey,JSON.stringify({base:expectedRevision,taskKey,title,priority,reminderDays,reminderOffsets,materialIds,links,content,dueDate,autoTarget,remind,photos,checklist,lessonType,done}));},[draftKey,expectedRevision,taskKey,title,priority,reminderDays,reminderOffsets,materialIds,links,content,dueDate,autoTarget,remind,photos,checklist,lessonType,done]);
  useEffect(() => {
    if(standalone||!autoTarget){setChecking(false);return;}
    const controller = new AbortController(); setChecking(true); setCheckError(false);
    const params = new URLSearchParams({ group, subject, date: sourceDate, lessonType });
    apiFetch(`/api/homework/next?${params}`, { signal: controller.signal, cache: "no-store" }).then(async r => {
      if (!r.ok) throw new Error("Cannot find the next lesson");
      const data = await r.json() as { lessons: Lesson[] };
      if (!controller.signal.aborted) setNext(data.lessons);
    }).catch(() => { if (!controller.signal.aborted) setCheckError(true); }).finally(() => { if (!controller.signal.aborted) setChecking(false); });
    return () => controller.abort();
  }, [group, subject, sourceDate, lessonType, retry, standalone, autoTarget]);
  const targetDate = autoTarget ? (lessonType ? next[0]?.date || "" : record?.dueDate || "") : dueDate;
  const locked = busy || uploading || materialUploading;
  const submit = async (remove = false) => {
    if (locked) return;
    setBusy(true); setError("");
    try {
      if (remove) await store.remove({ subject, sourceDate, lessonType, lessonKey: record?.lessonKey, expectedRevision });
      else await store.save({ subject, sourceDate, lessonType, lessonKey: taskKey, expectedRevision, title,priority,standalone,reminderDays,reminderOffsets,materialIds,links:links.split('\n').map(s=>s.trim()).filter(Boolean), lessonDate: targetDate, dueDate: targetDate, autoTarget, remind, content, done, photos, checklist: checklist.filter(item => item.text.trim()) });
      storage.setItem(draftKey,'null');onClose();
    } catch (e) { setError(e instanceof Error ? e.message : "Нет связи. Текст остался в редакторе — попробуй ещё раз."); }
    finally { setBusy(false); }
  };
  return <form className="homework-editor assignment-editor" onSubmit={event => { event.preventDefault(); void submit(); }}>
    <div className="editor-heading"><label htmlFor={`${id}-text`}>{record ? "Задание, записанное на этой паре" : "Что задали на этой паре?"}</label></div>
    <label className="campus-select">Название<input value={title} onChange={e=>setTitle(e.target.value)} maxLength={160} placeholder="Например, подготовить доклад" disabled={locked}/></label><label className="campus-select">Приоритет<select value={priority} onChange={e=>setPriority(e.target.value as typeof priority)}><option value="low">Низкий</option><option value="normal">Обычный</option><option value="high">Высокий</option></select></label>
    {!standalone&&(type || record?.lessonType ? <p className="editor-hint">Вид занятия: {lessonType}</p> : <label className="manual-deadline">Вид занятия (уточни для старого ДЗ)<input value={lessonType} list={`${id}-types`} placeholder="Например, Практические занятия" maxLength={150} disabled={locked} onChange={e => setLessonType(e.target.value)} /><datalist id={`${id}-types`}><option value="Лекции"/><option value="Практические занятия"/><option value="Семинары"/><option value="Лабораторные работы"/></datalist></label>)}
    <textarea id={`${id}-text`} value={content} onChange={event => setContent(event.target.value)} placeholder="Например: решить задачи 1–5 и прочитать главу 3…" maxLength={4000} rows={4} disabled={locked} />
    <label className="campus-select">Ссылки (по одной на строку)<textarea value={links} onChange={e=>setLinks(e.target.value)} rows={2} maxLength={10000}/></label>
    <TaskMaterials group={group} subject={subject} ids={materialIds} onChange={setMaterialIds} disabled={locked} onBusy={setMaterialUploading}/>
    <PhotoPicker photos={photos} setPhotos={setPhotos} disabled={busy} onBusy={setUploading} />
    <section className="checklist-editor" aria-label="Список дел по заданию"><div className="field-heading"><strong>Сделать по пунктам</strong><span>{checklist.filter(x => x.done).length} / {checklist.length}</span></div>{checklist.map((item, index) => <div className="checklist-row" key={item.id}><input type="checkbox" aria-label={`Выполнен пункт ${index + 1}`} checked={item.done} disabled={locked} onChange={e => setChecklist(items => items.map(x => x.id === item.id ? { ...x, done: e.target.checked } : x))} /><input id={`${id}-item-${index}`} type="text" aria-label={`Пункт задания ${index + 1}`} value={item.text} maxLength={240} placeholder="Например: решить задачу 1" disabled={locked} onChange={e => setChecklist(items => items.map(x => x.id === item.id ? { ...x, text: e.target.value } : x))} /><button type="button" className="icon-button" aria-label={`Удалить пункт ${index + 1}`} disabled={locked} onClick={() => setChecklist(items => items.filter(x => x.id !== item.id))}><X size={16} /></button></div>)}<button type="button" className="text-button" disabled={locked || checklist.length >= 30} onClick={() => { const index = checklist.length; setChecklist(items => [...items, { id: crypto.randomUUID(), text: "", done: false }]); requestAnimationFrame(() => document.getElementById(`${id}-item-${index}`)?.focus()); }}><Plus size={15} />Добавить пункт</button></section>
    <div className="assignment-target"><CalendarDays size={20} /><div><span>{autoTarget ? "К следующему занятию" : "Выбранный срок"}</span><strong>{autoTarget && checking ? "Ищем следующую пару…" : autoTarget && checkError ? "Не удалось проверить расписание" : targetDate ? `${shortDate(targetDate)}${autoTarget && next[0] ? ` · ${next[0].start}` : ""}` : autoTarget?"Ждём публикации следующей пары":"Без срока"}</strong>{autoTarget && !checking && !checkError && <p>{next[0] ? next[0].type : "ДЗ сохранится. Дату подставим автоматически, когда она появится в расписании."}</p>}</div>{autoTarget && checkError && <button type="button" className="text-button" onClick={() => setRetry(n => n + 1)}>Повторить</button>}</div>
    {!standalone&&<button className="text-button target-mode" type="button" disabled={locked} onClick={() => { setAutoTarget(!autoTarget); if (!dueDate) setDueDate(next[0]?.date || addDays(sourceDate, 1)); }}>{autoTarget ? "Выбрать другую дату" : "Привязать к ближайшей паре автоматически"}</button>}
    {!autoTarget && <label className="manual-deadline" htmlFor={`${id}-date`}>Дата занятия<input id={`${id}-date`} type="date" value={dueDate} onChange={event => setDueDate(event.target.value)} min={standalone||taskKey.startsWith('task:')||record && record.lessonDate <= sourceDate ? undefined : addDays(sourceDate, 1)} disabled={locked} /></label>}
    <label className="reminder-option"><input type="checkbox" checked={remind} disabled={locked || !store.remindersAvailable} onChange={event => setRemind(event.target.checked)} /><BellRing size={17} /><span>Напомнить о сроке<small>{store.remindersAvailable ? "В Telegram · в 07:30 МСК. Если добавишь задание позже — напомним при ближайшей проверке." : "Для напоминаний отправь /start или /notifications боту, затем открой приложение заново."}</small></span></label>
    {remind&&<fieldset className="campus-select"><legend>Когда напоминать (можно несколько)</legend>{[14,7,3,1,0].map(n=><label key={n} className="done-option"><input type="checkbox" checked={reminderOffsets.includes(n)} onChange={e=>setReminderOffsets(v=>e.target.checked?[...v,n]:v.length>1?v.filter(x=>x!==n):v)} disabled={locked}/>{n===0?'В день сдачи':`За ${n} дн.`}</label>)}</fieldset>}
    {record && <label className="done-option assignment-done"><input type="checkbox" checked={done} onChange={event => setDone(event.target.checked)} disabled={locked} /> Выполнено</label>}
    <p className="editor-hint">Личная запись. Можно создать несколько независимых заданий. Черновик сохраняется на этом устройстве.</p>
    {error && <p className="homework-error" role="alert">{error}</p>}
    <div className="editor-actions"><button className="save-homework" type="submit" disabled={locked || (!title.trim() && !content.trim() && !links.trim() && !materialIds.length && !photos.length && !checklist.some(x => x.text.trim())) || (!autoTarget && !dueDate && !taskKey.startsWith('task:') && !standalone) || (autoTarget && (!lessonType || checking || checkError))}>{busy ? <LoaderCircle size={15} className="spinning" /> : <Check size={15} />} {busy ? "Сохраняем…" : "Сохранить задание"}</button><button className="text-button" type="button" onClick={onClose} disabled={locked}>Отмена</button>{record && <button className="delete-homework" type="button" disabled={locked} onClick={() => setDeleting(!deleting)} aria-label="Удалить задание"><Trash2 size={16} /></button>}</div>
    {deleting && <div className="delete-confirm"><span>Удалить это задание?</span><button type="button" onClick={() => void submit(true)} disabled={locked}>Удалить</button><button type="button" onClick={() => setDeleting(false)} disabled={locked}>Оставить</button></div>}
  </form>;
}

export function LessonDialog({ lesson, group, store, onClose }: { lesson: Lesson; group: string; store: HomeworkStore; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const element = dialog.current; element?.showModal();
    const previous = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { element?.close(); document.body.style.overflow = previous; };
  }, []);
  const records = store.records.filter(r => !r.standalone&&(r.lessonKey === homeworkKey(lesson) || (r.lessonType && homeworkKey({date:r.sourceDate, subject:r.subject, type:r.lessonType}) === homeworkKey(lesson))));
  const [selected,setSelected]=useState<string|null>(null);
  const record=records.find(r=>r.lessonKey===selected);
  const incoming = store.records.filter(r => !r.standalone && r.lessonDate === lesson.date && homeworkKey({ date: r.lessonDate, subject: r.subject, type: r.lessonType }) === homeworkKey(lesson) && r.sourceDate !== lesson.date);
  const toggle = async (r: Homework) => {
    setBusy(r.lessonKey); setError("");
    try { await store.save({ ...r, done: !r.done }); } catch { setError("Не удалось сохранить статус. Попробуй ещё раз."); }
    finally { setBusy(null); }
  };
  return <dialog className="lesson-dialog" ref={dialog} aria-labelledby={`${id}-title`} onCancel={event => { event.preventDefault(); onClose(); }}>
    <div className="dialog-top"><span>ПАРА · {shortDate(lesson.date)} · {lesson.start}</span><button className="icon-button" onClick={onClose} aria-label="Закрыть окно пары"><X size={20} /></button></div>
    <h2 id={`${id}-title`}>{lesson.subject}</h2><p className="dialog-meta">{lesson.type} · {lesson.room || "Аудитория не указана"}</p>
    <HomeworkAccess store={store} />
    {store.ready && <>
      {!!incoming.length && <section className="incoming-homework"><h3>Подготовить к этой паре</h3>{incoming.map(r => <div className={r.done ? "is-done" : ""} key={r.lessonKey}><button className={`task-check ${r.done ? "checked" : ""}`} aria-label={r.done ? "Вернуть задание в работу" : "Отметить задание выполненным"} role="checkbox" aria-checked={r.done} disabled={busy === r.lessonKey} onClick={() => void toggle(r)}>{busy === r.lessonKey ? <LoaderCircle size={16} className="spinning" /> : r.done ? <Check size={16} /> : null}</button><div className="incoming-content"><HomeworkContent record={r} store={store} /><small>Задано {shortDate(r.sourceDate)}</small></div></div>)}</section>}
      {error && <p className="homework-error" role="alert">{error}</p>}
      {records.length>0&&<div className="task-filter">{records.map((r,i)=><button type="button" key={r.lessonKey} className={selected===r.lessonKey?'active':''} onClick={()=>setSelected(r.lessonKey)}>{r.title||`Задание ${i+1}`}</button>)}<button type="button" onClick={()=>setSelected(null)}>+ Новое</button></div>}
      <HomeworkEditor key={record?.lessonKey || "new"} record={record} group={group} subject={lesson.subject} type={lesson.type} sourceDate={lesson.date} store={store} onClose={onClose} />
    </>}
  </dialog>;
}

export function HomeworkContent({ record, store }: { record: Homework; store: HomeworkStore }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const checklist = record.checklist || [];
  const toggle = async (id: string) => {
    setBusy(true); setError("");
    try { await store.save({ ...record, checklist: checklist.map(item => item.id === id ? { ...item, done: !item.done } : item) }); }
    catch (e) { setError(e instanceof Error ? e.message : "Не удалось сохранить отметку."); }
    finally { setBusy(false); }
  };
  return <div className="homework-content">
    {record.title&&<strong>{record.title}</strong>}
    {(record.links||[]).map((link,i)=><p key={i}><a href={link} target="_blank" rel="noopener noreferrer">{link}</a></p>)}
    {record.content && <p className="task-content">{record.content}</p>}
    {!!checklist.length && <div className="task-checklist"><span className="checklist-count">{checklist.filter(x => x.done).length} из {checklist.length} пунктов выполнено</span>{checklist.map(item => <label className={item.done ? "item-done" : ""} key={item.id}><input type="checkbox" checked={item.done} disabled={busy || record.done} onChange={() => void toggle(item.id)} /><span>{item.text}</span></label>)}</div>}
    {!!record.materialIds?.length&&<TaskMaterials group={record.group} subject={record.subject} ids={record.materialIds}/>}
    <PhotoGallery ids={record.photos || []} />
    {error && <p className="homework-error" role="alert">{error}</p>}
  </div>;
}

export function HomeworkBoard({ store, today, group, onOpenDay }: { store: HomeworkStore; today: string; group:string; onOpenDay: (date: string) => void }) {
  const [filter, setFilter] = useState<"pending" | "done" | "all">("pending");
  const [editing, setEditing] = useState<string | null>(null);
  const [query,setQuery]=useState('');
  const [creating,setCreating]=useState(false);
  const [personalSubject,setPersonalSubject]=useState('Личное дело');
  const [subjectInput,setSubjectInput]=useState('Личное дело');
  const [pending, setPending] = useState<string[]>([]);
  const [error, setError] = useState("");
  const remaining = store.records.filter(record => !record.done);
  const list = store.records.filter(record => (filter === "all" || (filter === "done" ? record.done : !record.done)) && `${record.subject} ${record.lessonType||""} ${record.title||""} ${record.content}`.toLowerCase().includes(query.toLowerCase())).sort((a, b) => Number(a.done) - Number(b.done) || (a.dueDate || "9999").localeCompare(b.dueDate || "9999") || ({high:0,normal:1,low:2}[a.priority||'normal']-({high:0,normal:1,low:2}[b.priority||'normal'])) || a.subject.localeCompare(b.subject, "ru"));
  const toggle = async (record: HomeworkDraft & { lessonKey: string }) => {
    setPending(p => [...p, record.lessonKey]); setError("");
    try { await store.save({ ...record, done: !record.done }); } catch (e) { setError(e instanceof Error ? e.message : "Не удалось сохранить статус."); }
    finally { setPending(p => p.filter(key => key !== record.lessonKey)); }
  };
  return <section className="homework-board" aria-label="Личные домашние задания">
    <div className="homework-board-intro"><span className="feature-icon green"><ClipboardList size={23} /></span><div><h2>Меньше держать в голове</h2><p>Нажми на пару в расписании — запиши ДЗ к следующему занятию. Все задания собраны здесь.</p></div>{store.ready && <span className="tasks-remaining">{remaining.length}<small>в работе</small></span>}</div>
    <HomeworkAccess store={store} />
    {store.ready && remaining.some(r => reminderDue(r.dueDate, today)) && <div className="homework-due-notice"><BellRing size={18} /><span>Есть ДЗ к занятиям в ближайшие три дня. Самое время подготовиться.</span></div>}
    {store.ready && <>
      <button className="secondary-button" onClick={()=>{setPersonalSubject(subjectInput.trim()||'Личное дело');setCreating(v=>!v);}}><Plus size={16}/>Личное задание</button>{creating&&<section className="settings-card"><label className="campus-select">Предмет или категория<input value={subjectInput} onChange={e=>setSubjectInput(e.target.value)} maxLength={300}/></label><button className="text-button" type="button" onClick={()=>setPersonalSubject(subjectInput.trim()||"Личное дело")}>Применить предмет</button><HomeworkEditor key={personalSubject} personal group={group} subject={personalSubject.trim()||'Личное дело'} sourceDate={today} store={store} onClose={()=>setCreating(false)}/></section>}
      <div className="task-progress"><strong>Выполнено {store.records.length-remaining.length} из {store.records.length}</strong><progress max={Math.max(1,store.records.length)} value={store.records.length-remaining.length}/></div><label className="campus-select">Поиск заданий<input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Предмет или текст задания"/></label><div className="task-filter" aria-label="Статус задания">{([["pending", "В работе", remaining.length], ["done", "Выполнено", store.records.length - remaining.length], ["all", "Все", store.records.length]] as const).map(([key, label, count]) => <button key={key} onClick={() => setFilter(key)} aria-pressed={filter === key} className={filter === key ? "active" : ""}>{label}<span>{count}</span></button>)}</div>
      {error && <p className="homework-error" role="alert">{error}</p>}
      {!list.length ? <div className="empty-state task-empty"><span>{filter === "done" ? <CheckCheck size={26} /> : <ClipboardList size={26} />}</span><h3>{filter === "done" ? "Выполненных заданий пока нет" : remaining.length === 0 && store.records.length ? "Все задания выполнены" : "Здесь появятся твои задания"}</h3><p>{store.records.length && filter === "pending" ? "Можно выдохнуть и заняться своими планами." : "Нажми на карточку пары в расписании и запиши, что задали."}</p><button className="secondary-button" onClick={() => onOpenDay(today)}>Открыть расписание</button></div> : <div className="task-list">{list.map((record,index) => {const bucket=(r:Homework)=>r.done?"Выполненные":!r.dueDate?"Без даты":r.dueDate<today?"Просрочено":r.dueDate<=addDays(today,1)?"Срочные":r.dueDate<=addDays(today,7)?"Ближайшие 7 дней":"Позже";return <div key={record.lessonKey}>{(index===0||bucket(record)!==bucket(list[index-1]))&&<h3 className="task-bucket">{bucket(record)}</h3>}<article className={`task-card ${record.done ? "is-done" : ""}`} key={record.lessonKey}>
        <div className="task-card-heading"><button className={`task-check ${record.done ? "checked" : ""}`} role="checkbox" aria-checked={record.done} aria-label={`${record.done ? "Вернуть в работу" : "Отметить выполненным"}: ${record.subject}`} disabled={pending.includes(record.lessonKey) || editing === record.lessonKey} onClick={() => void toggle(record)}>{pending.includes(record.lessonKey) ? <LoaderCircle size={16} className="spinning" /> : record.done ? <Check size={16} /> : null}</button><div><h3>{record.subject}{record.lessonType ? ` · ${record.lessonType}` : record.standalone?' · Личное дело':' · Вид занятия не указан'}</h3>{record.priority&&record.priority!=='normal'&&<small className={'task-priority '+record.priority}>{record.priority==='high'?'Высокий':'Низкий'} приоритет · </small>}<span className={`task-deadline ${!record.done && !!record.dueDate && record.dueDate < today ? "overdue" : ""}`}>{!record.done && !!record.dueDate && record.dueDate < today ? "Срок прошёл · " : record.dueDate ? "К занятию " : ""}{!record.dueDate&&!record.autoTarget?'Без срока':shortDate(record.dueDate)}</span></div><button className="icon-button" onClick={() => setEditing(editing === record.lessonKey ? null : record.lessonKey)} disabled={pending.includes(record.lessonKey)} aria-label={`Редактировать ДЗ: ${record.subject}`}><Pencil size={16} /></button></div>
        {editing === record.lessonKey ? <HomeworkEditor record={record} group={record.group} subject={record.subject} sourceDate={record.sourceDate} store={store} onClose={() => setEditing(null)} /> : <HomeworkContent record={record} store={store} />}
        <div className="task-card-footer"><button className="text-button" onClick={async()=>{try{await store.save({...record,lessonKey:`task:${crypto.randomUUID()}`,expectedRevision:null,done:false,checklist:(record.checklist||[]).map(x=>({...x,done:false}))});}catch(e){setError(e instanceof Error?e.message:'Не удалось дублировать.');}}}>Дублировать</button><span>{record.remind ? (record.reminderOffsets||[record.reminderDays??3]).every(n=>(record.sentReminderOffsets??(record.remindedAt?[record.reminderDays??3]:[])).includes(n)) ? "Напоминания отправлены" : `Напомним: ${(record.reminderOffsets||[record.reminderDays??3]).join(', ')} дн.` : "Личная запись"}</span><button onClick={() => onOpenDay(record.lessonDate || record.sourceDate)}>{record.standalone?(record.dueDate?`Срок ${shortDate(record.dueDate)}`:`Создано ${shortDate(record.sourceDate)}`):record.lessonDate ? `К паре ${shortDate(record.lessonDate)}` : `Задано ${shortDate(record.sourceDate)}`} <ArrowUpRight size={13} /></button></div>
      </article></div>})}</div>}
    </>}
  </section>;
}
