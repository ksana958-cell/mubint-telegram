import { randomUUID } from 'node:crypto';
import { addDays,forGroup,validDate } from './shared/schedule.mjs';
import { matchesSport } from './shared/student.mjs';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const maxFile=15*1024*1024,quota=100*1024*1024;
const text=(v,n)=>typeof v==='string'&&v.length<=n;
export const examId=l=>JSON.stringify([l.subject.trim().toLowerCase(),l.type.trim().toLowerCase()]);
export function studySnapshot(store,user,group,sport,today) {
 const days=store.days(addDays(today,-90),addDays(today,90)).filter(d=>d.status!=='unavailable');
 const lessons=forGroup(days.flatMap(d=>d.lessons),group).filter(l=>!l.cancelled&&matchesSport(l,sport));
 const exams=lessons.filter(l=>l.kind==='exam'||/экзамен|зач[её]т|консультаци/i.test(l.type)).map(l=>({...l,examKey:examId(l)}));
 return {items:store.db.prepare('SELECT body FROM study_items WHERE user_id=? AND group_code=?').all(user,group).map(r=>JSON.parse(r.body)),exams,lessons:lessons.filter(l=>l.date>=addDays(today,-30)&&l.date<=addDays(today,30)),knownDays:days.map(d=>d.date)};
}
export async function studyApi({path,params,method,request,response,json,user,store,profile,now,readJson,bad,groupValue,dateValue}) {
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow'}).format(now());
 const id=user.id;
 if(path.startsWith('/api/study/files/')){
  const file=store.db.prepare('SELECT * FROM study_files WHERE user_id=? AND id=?').get(id,path.split('/').at(-1));
  if(!file)throw bad('Файл не найден.',404);
  if(method!=='GET')throw bad('Метод не поддерживается.',405);
  response.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':file.data.length,'Content-Disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(file.name),'Cache-Control':'private, no-store','Cross-Origin-Resource-Policy':'same-origin'});
  return response.end(Buffer.from(file.data));
 }
 if(path==='/api/study/files'){
  if(method!=='POST')throw bad('Метод не поддерживается.',405);
  const group=groupValue(params.get('group')),subject=params.get('subject')||'Без предмета',name=params.get('name')||'';
  if(!text(subject,300)||!text(name,200)||/[\x00-\x1f/\\]/.test(name)||!/\.(pdf|docx|pptx|xlsx)$/i.test(name))throw bad('Выбери PDF, DOCX, PPTX или XLSX.');
  let size=0;const chunks=[];if(Number(request.headers['content-length'])>maxFile)throw bad('Максимум 15 МБ.',413);
  for await(const chunk of request){size+=chunk.length;if(size>maxFile)throw bad('Максимум 15 МБ.',413);chunks.push(chunk);}
  const bytes=Buffer.concat(chunks),pdf=/\.pdf$/i.test(name);
  if(pdf?bytes.subarray(0,5).toString()!=='%PDF-':bytes.subarray(0,4).toString('hex')!=='504b0304')throw bad('Файл не соответствует выбранному формату.');
  if(store.db.prepare('SELECT COALESCE(SUM(length(data)),0) n FROM study_files WHERE user_id=?').get(id).n+size>quota)throw bad('Лимит документов: 100 МБ.',409);
  if(store.db.prepare('SELECT count(*) n FROM study_items WHERE user_id=?').get(id).n>=500)throw bad('Лимит: 500 учебных записей.');
  const item={id:randomUUID(),kind:'material',subject,title:name,content:'',fileId:randomUUID(),fileName:name,revision:randomUUID(),updatedAt:now().toISOString()};
  store.db.exec('BEGIN');try{store.db.prepare('INSERT INTO study_files VALUES(?,?,?,?)').run(id,item.fileId,name,bytes);store.db.prepare('INSERT INTO study_items VALUES(?,?,?,?)').run(id,group,item.id,JSON.stringify(item));store.db.exec('COMMIT');}catch(e){store.db.exec('ROLLBACK');throw e;}
  return json({item},201);
 }
 if(path!=='/api/study')throw bad('Страница не найдена.',404);
 if(method==='GET'){const group=groupValue(params.get('group'));return json(studySnapshot(store,id,group,profile.group_code===group?profile.sport:'all',today));}
 if(!['PUT','DELETE'].includes(method))throw bad('Метод не поддерживается.',405);
 const data=await readJson(request),group=groupValue(data.group);
 if(!uuid.test(data.id||''))throw bad('Некорректная запись.');
 const row=store.db.prepare('SELECT body FROM study_items WHERE user_id=? AND group_code=? AND id=?').get(id,group,data.id);
 const old=row?JSON.parse(row.body):null;
 if(data.expectedRevision!==(old?.revision??null))throw bad('Запись изменена на другом устройстве. Обнови список.',409);
 if(method==='DELETE'){
  if(!old)throw bad('Запись не найдена.',404);
  if(old.kind==='material'&&store.records(id,group).some(r=>(r.materialIds||[]).includes(old.id)))throw bad('Сначала убери материал из связанных заданий.',409);
  store.db.exec('BEGIN');try{store.db.prepare('DELETE FROM study_items WHERE user_id=? AND group_code=? AND id=?').run(id,group,data.id);if(old.fileId)store.db.prepare('DELETE FROM study_files WHERE user_id=? AND id=?').run(id,old.fileId);store.db.exec('COMMIT');}catch(e){store.db.exec('ROLLBACK');throw e;}
  for(const p of old.photos||[])store.deletePhoto(id,p);
  return json({deleted:true});
 }
 const {kind,subject='',title='',content='',date='',start='',end='',examKey='',done=false,topics=[],photos=[],link=''}=data;
 if(!['material','exam','plan'].includes(kind)||old&&old.kind!==kind||!text(subject,300)||!text(title,200)||!text(content,8000)||!text(link,1500)||link&&!/^https?:\/\/[^\s]+$/i.test(link)||typeof done!=='boolean'||!Array.isArray(topics)||topics.length>80||topics.some(t=>!t||!text(t.text,240)||!t.text.trim()||typeof t.done!=='boolean')||!Array.isArray(photos)||photos.length>6||new Set(photos).size!==photos.length||photos.some(p=>typeof p!=='string'||!store.ownsPhoto(id,p)))throw bad('Проверь данные учебной записи.');
 if(kind==='plan'&&(!validDate(date)||!title.trim()||!/^([01]\d|2[0-3]):[0-5]\d$/.test(start)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(end)||end<=start))throw bad('Укажи название, дату и время личного дела.');
 if(kind==='exam'&&(!text(examKey,800)||!examKey||!subject.trim()))throw bad('Выбери экзамен.');
 if(kind==='material'&&!title.trim())throw bad('Укажи название материала.');
 if(!old&&store.db.prepare('SELECT count(*) n FROM study_items WHERE user_id=?').get(id).n>=500)throw bad('Лимит: 500 учебных записей.');
 const item={id:data.id,kind,subject,title,content,date,start,end,examKey,done,topics:topics.map(t=>({text:t.text.trim(),done:t.done})),photos,link,revision:randomUUID(),updatedAt:now().toISOString(),...(old?.fileId?{fileId:old.fileId,fileName:old.fileName}:{})};
 store.db.prepare('INSERT INTO study_items VALUES(?,?,?,?) ON CONFLICT(user_id,group_code,id) DO UPDATE SET body=excluded.body').run(id,group,item.id,JSON.stringify(item));
 for(const p of old?.photos||[])if(!photos.includes(p))store.deletePhoto(id,p);
 return json({item});
}
