
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const browser=await chromium.launch({headless:true});
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const group='26-ИБ141';
const lesson={id:'fixture',date:today,pair:1,start:'08:30',end:'10:00',type:'Практические занятия',kind:'practice',subject:'История России',teacher:'Преподаватель',room:'324',groups:[group],online:false,cancelled:false,added:false};
const cancelled={...lesson,id:'cancelled',subject:'Отменённая практика',start:'10:15',end:'11:45',cancelled:true};
const change={kind:'changed',date:today,groups:[group],before:{...lesson,room:'300'},after:lesson,detectedAt:new Date().toISOString()};
let settings={appearance:'system',changeAlerts:true,morningEnabled:true,morningTime:'07:15',schoolDaysOnly:true,cleanChat:'smart',seasonMode:'auto',animations:true}, read=false;
try{
 for(const width of [360,390,1440]){
  const context=await browser.newContext({viewport:{width,height:900},isMobile:width<500,hasTouch:width<500});
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://telegram.org/js/telegram-web-app.js',r=>r.fulfill({contentType:'text/javascript',body:''}));
  await page.addInitScript(()=>{window.Telegram={WebApp:{initData:'fixture',ready(){},expand(){},colorScheme:'light'}};});
  await page.route('**/api/**',async route=>{
   const url=new URL(route.request().url()),path=url.pathname,method=route.request().method();
   let data={};
   if(path==='/api/profile')data={user:{id:'101',name:'Студент'},group,sport:'all',settings,remindersAvailable:true,isAdmin:true};
   else if(path==='/api/groups')data={groups:[group]};
   else if(path==='/api/schedule'){const date=url.searchParams.get('date');data={date,lessons:date===today?[lesson,cancelled]:[],status:'live',fetchedAt:new Date().toISOString(),source:''};}
   else if(path==='/api/calendar')data={counts:{[today]:1}};
   else if(path==='/api/next-study-day')data={date:null};
   else if(path==='/api/monitor/status')data={schedule:null,latest:null,recentChanges:[change]};
   else if(path==='/api/homework')data={records:[],remindersAvailable:true};
   else if(path==='/api/notifications'){if(method==='PUT'){read=true;data={ids:[1]};}else data={rows:[{id:1,change,read}],next:null};}
   else if(path==='/api/settings'){if(method==='PUT')settings={...settings,...route.request().postDataJSON()};data={settings,remindersAvailable:true};}
   else if(path==='/api/study')data={items:[],exams:[{...lesson,kind:'exam',type:'Зачёт',examKey:'fixture-exam'}],lessons:[lesson],knownDays:[today]};
   else if(path==='/api/subjects')data={lessons:[lesson]};
   await route.fulfill({json:data});
  });
  const response=await page.goto('http://127.0.0.1:3100/');assert.equal(response.headers()['cache-control'],'no-store');
  await page.locator('.today-overview').waitFor();
  const nav=page.locator(width<500?'.mobile-bottom-nav':'.sidebar nav');
  assert.equal(await nav.locator('button').count(),4);
  assert.equal(await page.locator('.calendar-screen').count(),0);
  assert.equal(await page.locator('.today-screen').count(),1);
  await page.locator('.today-lesson').waitFor();
  assert.equal(await page.locator('.today-lesson').count(),1);
  const cancelledToggle=page.locator('.today-screen .cancelled-toggle');await cancelledToggle.waitFor();
  assert.equal(await page.locator('.today-screen .is-cancelled').count(),0);await cancelledToggle.click();
  await page.locator('.today-screen .is-cancelled .lesson-main').waitFor();
  for(const season of ['winter','spring','summer','autumn','classic']){await page.evaluate(s=>{document.documentElement.dataset.season=s;document.documentElement.dataset.appearance='dark';},season);const colors=await page.locator('.today-screen .is-cancelled .lesson-main').evaluate(e=>[getComputedStyle(e).backgroundColor,getComputedStyle(document.documentElement).getPropertyValue('--surface').trim()]);assert.notEqual(colors[0],'rgb(251, 247, 247)',season);const rgb=colors[0].match(/\d+/g).map(Number);assert.ok(Math.max(...rgb.slice(0,3))<140,season+' cancelled card not dark');}
  await page.evaluate(()=>{document.documentElement.dataset.season='winter';document.documentElement.dataset.appearance='light';});await cancelledToggle.click();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'today horizontal overflow '+width);
  await nav.getByRole('button',{name:'Календарь'}).click();
  await page.locator('.month-mode .month-calendar').waitFor({state:'visible'});
  assert.equal(await page.locator('.today-screen').count(),0);
  await page.locator('.month-day.current .event-lesson').waitFor();await page.locator('.month-day.current .event-exam').waitFor();
  await page.locator('.calendar-screen .month-day').filter({has:page.locator('strong',{hasText:/^15$/})}).click();
  assert.ok(await page.locator('.month-mode .month-calendar').isVisible());
  assert.equal(await page.locator('.calendar-screen .month-day.selected strong').innerText(),'15');
  await page.locator('.calendar-screen .view-toggle').getByRole('button',{name:'Неделя',exact:true}).click();
  assert.ok(await page.locator('.week-rail').isVisible());
  await nav.getByRole('button',{name:'Сегодня'}).click();
  await page.locator('.today-screen').waitFor();assert.equal(await page.locator('.week-rail').count(),0);
  await nav.getByRole('button',{name:'Календарь'}).click();
  assert.equal(await page.locator('.calendar-screen .view-toggle button[aria-pressed=true]').innerText(),'Неделя');
  await page.locator('.calendar-screen .view-toggle').getByRole('button',{name:'Месяц',exact:true}).click();
  await page.locator('.month-mode .month-calendar').waitFor();
  assert.equal(await page.locator('.calendar-screen .month-day.selected strong').innerText(),'15');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'calendar horizontal overflow '+width);
  await page.getByRole('button',{name:/Уведомления:/}).click();
  await page.locator('.notification-item').waitFor();
  await page.getByRole('button',{name:'Прочитано (загруженные)'}).click();
  await page.locator('.notification-item.read').waitFor();
  await nav.getByRole('button',{name:'Задания'}).click();
  await page.locator('.task-progress').waitFor();
  await page.getByRole('button',{name:'Личное задание',exact:true}).click();await page.getByLabel('Название',{exact:true}).fill('Проверка черновика');
  await page.getByRole('button',{name:'Отмена',exact:true}).click();await page.getByRole('button',{name:'Личное задание',exact:true}).click();assert.equal(await page.getByLabel('Название',{exact:true}).inputValue(),'Проверка черновика');
  await page.getByRole('button',{name:'Отмена',exact:true}).click();await page.locator('.study-tabs').getByRole('button',{name:'Сессия'}).click();await page.getByRole('button',{name:'Подготовка',exact:true}).click();await page.getByRole('button',{name:'Добавить тему'}).click();await page.getByLabel('Тема 1').fill('Тестовая тема');await page.getByRole('button',{name:'Закрыть',exact:true}).click();
  await page.locator('.study-tabs').getByRole('button',{name:'Материалы'}).click();await page.getByRole('button',{name:'+ Материал',exact:true}).click();await page.getByRole('button',{name:'Закрыть',exact:true}).click();
  await nav.getByRole('button',{name:'Профиль'}).click();
  await page.locator('.clean-mode-options').waitFor();
  await page.locator('select').filter({has:page.locator('option[value="classic"]')}).selectOption('classic');
  await page.getByRole('button',{name:'Тёмная',exact:false}).click();
  await page.getByRole('button',{name:'Сохранить настройки'}).click();
  await page.locator('html[data-season="classic"][data-appearance="dark"]').waitFor();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'horizontal overflow at '+width);
  assert.deepEqual(errors,[]);
  console.log('Browser smoke OK',width);
  await context.close();
 }
}finally{await browser.close();}
