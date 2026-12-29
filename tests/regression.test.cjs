process.env.TZ = 'Europe/Berlin';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const source = fs.readFileSync(path.join(__dirname, '../app.js'), 'utf8');
const html = fs.readFileSync(path.join(__dirname, '../index.html'), 'utf8');
const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]));
function setup(initial = {}) {
  const values = new Map(Object.entries(initial)), elements = new Map(), alerts = [];
  let clock = Date.parse('2026-12-29T23:30:00Z'), confirm = true, prompt = null, reloads = 0;
  let nextTimer = 1;
  class MockDate extends Date { constructor(...args){ super(...(args.length ? args : [clock])); } static now(){return clock;} }
  const get = id => {
    if (!ids.has(id)) return null;
    if (!elements.has(id)) elements.set(id,{style:{},classList:{add(){},remove(){},toggle(){}},textContent:'',innerHTML:'',value:'',checked:false});
    return elements.get(id);
  };
  const ctx=vm.createContext({
    Date: MockDate,
    document:{getElementById:get,documentElement:{dataset:{},style:{setProperty(){}}},querySelectorAll:()=>[]},
    localStorage:{getItem:k=>values.has(k)?values.get(k):null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)},
    navigator:{},alert:x=>alerts.push(x),confirm:()=>confirm,prompt:()=>prompt,
    location:{reload:()=>reloads++},setInterval:()=>nextTimer++,clearInterval:()=>{}
  });
  const run = script => vm.runInContext(script,ctx,{timeout:1000});
  run(source);
  return {run,values,alerts,get,setClock:n=>clock=n,setConfirm:v=>confirm=v,setPrompt:v=>prompt=v,reloads:()=>reloads, json:script=>JSON.parse(run('JSON.stringify('+script+')'))};
}
test('all fixed HTML references and inline functions exist',()=>{
  const t=setup();
  for(const [,id] of source.matchAll(/\$\('([^']+)'\)/g)) assert.ok(ids.has(id),id);
  for(const [,name] of html.matchAll(/on(?:click|change)="(\w+)\(/g)) if(name!=='if') assert.equal(t.run('typeof '+name),'function',name);
});
test('unchecked sets cannot save an empty workout',()=>{
  const t=setup();t.run('startFromTemplate(0); finishWorkout()');
  assert.equal(t.run('state.history.length'),0);assert.equal(t.run('getTodayBurned().length'),0);
  assert.match(t.alerts.at(-1),/Satz abhaken/);
});
test('only checked sets count, linked calorie record deleted without unrelated burn',()=>{
  const t=setup();t.run('startFromTemplate(0);toggleSetDone(0,0);recordPulse(100);recordPulse(100,Date.now()+10000);finishWorkout()');
  assert.equal(t.run('state.history[0].totalVol'),500);
  assert.equal(t.run('state.history[0].exercises[0].sets.length'),1);
  assert.equal(t.run('state.history[0].id === getTodayBurned()[0].workoutId'),true);
  t.run('getTodayBurned().push({id:42,label:"Andere Aktivität",kcal:100});deleteHistoryItem(0)');
  assert.equal(t.run('state.history.length'),0);
  assert.equal(t.run('getTodayBurned().length'),1);assert.equal(t.run('getTodayBurned()[0].id'),42);
});
test('legacy unique workout burn matched conservatively and unrelated burn preserved',()=>{
  const t=setup();t.run('startFromTemplate(0);toggleSetDone(0,0);recordPulse(100);recordPulse(100,Date.now()+10000);finishWorkout();state.history[0].id=Date.now();getTodayBurned()[0].id=Date.now();delete getTodayBurned()[0].workoutId;getTodayBurned().push({id:Date.now(),label:"Manuell",kcal:100});deleteHistoryItem(0)');
  assert.equal(t.run('getTodayBurned().length'),1);
});
test('declining new session preserves active workout; accepted overwrite clears HR',()=>{
  const t=setup();t.run('startEmptyWorkout();recordPulse(150);recordPulse(150,Date.now()+1000)');t.setConfirm(false);t.run('startCaliSession()');
  assert.equal(t.run('activeWorkout.name'),'Freies Workout');t.setConfirm(true);t.run('startCaliSession()');
  assert.equal(t.run('activeWorkout.name'),'Calisthenics: Handstand');assert.equal(t.run('getHrStats().seconds'),0);
});
test('isometric seconds are not volume, retained as seconds and in templates',()=>{
  const t=setup();t.run('startCaliSession();toggleSetDone(0,0);finishWorkout();saveHistoryAsTemplate(0)');
  assert.equal(t.run('state.history[0].totalVol'),0);assert.equal(t.run('state.history[0].exercises[0].unit'),'seconds');
  assert.equal(t.run('state.history[0].exercises[0].sets[0].reps'),30);
  assert.equal(t.run('state.templates[0].exercises[0].unit'),'seconds');
});
test('v6.0 storage retains historical data, settings and live workout',()=>{
  const data = {
    sf_tpls: JSON.stringify([{id:'tpl_emom',name:'EMOM',isEmom:true,exercises:[{name:'Pull Up',kg:20,setsCount:5,reps:5}]}]),
    sf_hist: JSON.stringify([{id:100,name:'EMOM',dateISO:'2026-12-29T10:00:00Z',durationMin:10,totalVol:500,burnedKcal:70,exercises:[{name:'Pull Up',kg:20,reps:5,sets:[{kg:20,reps:5}]}]}]),
    sf_cals: JSON.stringify({'2026-12-30':[{item:'Test',kcal:200,protein:10}]}),
    sf_live: JSON.stringify({name:'Freies Workout',startedAt:Date.parse('2026-12-29T23:25:00Z'),exercises:[]}),
    sf_cfg: JSON.stringify({accent:'#ef4444',gender:'m',age:30,height:181,weight:81,activity:1.2,goalOverride:0})
  };
  const t=setup(data);assert.equal(t.run('state.history.length'),1);assert.equal(t.run('getTodayFoods()[0].item'),'Test');assert.equal(t.run('activeWorkout.name'),'Freies Workout');assert.equal(t.run('state.cfg.weight'),81);
  const backup=t.json('state');delete backup.caliDone;delete backup.kneeDone;
  t.setPrompt(JSON.stringify(backup));t.run('importBackup()');
  assert.ok(t.values.has('sf_pre_import_backup'));assert.equal(t.run('state.history.length'),1);assert.equal(t.reloads(),1);
});
test('invalid backup does not replace state; corrupt storage raw preserved',()=>{
  const t=setup({'sf_hist':'broken json'});assert.equal(t.values.get('sf_recovery_sf_hist'),'broken json');
  t.setPrompt('{"templates":[]}');t.run('importBackup()');assert.equal(t.run('state.templates.length'),1);assert.equal(t.reloads(),0);
});
test('valid backup rejected by user does not write or reload',()=>{
  const t=setup();t.setPrompt(JSON.stringify(t.json('state')));t.setConfirm(false);t.run('importBackup()');assert.equal(t.reloads(),0);assert.equal(t.values.has('sf_pre_import_backup'),false);
});
test('local dates and week keys include year (TZ Europe/Berlin)',()=>{
  const t=setup();assert.equal(t.run('todayKey()'),'2026-12-30');
  assert.notEqual(t.run('weekKey("2024-01-02T12:00:00")'),t.run('weekKey("2029-01-02T12:00:00")'));
});
test('EMOM label only, old timer controls removed',()=>{
  const t=setup();t.run('startFromTemplate(0)');
  assert.equal(t.get('pinned-emom-clock').textContent,'EMOM');
  assert.doesNotMatch(html,/pinned-emom-toggle|setEmomCycle|toggleEmomTimer/);
});
test('no pulse means no calories in new workout or energy ledger',()=>{
  const t=setup();t.run('startFromTemplate(0);toggleSetDone(0,0);finishWorkout()');
  assert.equal(t.run('state.history[0].burnedKcal'),null);
  assert.equal(t.run('getTodayBurned().length'),0);
});
test('only actual HR intervals accumulate, including low HR and excluding gaps',()=>{
  const t=setup();const start=t.run('Date.now()');
  t.run('startEmptyWorkout();recordPulse(85)');
  assert.equal(t.run('getHrStats().seconds'),0);
  t.setClock(start+10000);t.run('recordPulse(85);updatePulseView()');
  assert.equal(t.run('getHrStats().seconds'),10);
  assert.ok(t.run('getHrStats().kcal')>0);
  assert.match(t.get('live-kcal-mode').textContent,/Puls/);
  t.setClock(start+30000);t.run('updatePulseView()');
  assert.equal(t.get('live-kcal').textContent,'');
  t.run('recordPulse(100)');
  assert.equal(t.run('getHrStats().seconds'),10);
  t.setClock(start+40000);t.run('recordPulse(100)');
  assert.equal(t.run('getHrStats().seconds'),20);
  const u=setup(Object.fromEntries(t.values));
  assert.equal(u.run('getHrStats().seconds'),20);
  u.setClock(start+60000);u.run('recordPulse(100)');
  assert.equal(u.run('getHrStats().seconds'),20);
});
test('routines track units separately and deletion requires confirmation',()=>{
  const t=setup();t.run('countHabit(0,1,30);countHabit(0,1,45);countHabit(3,1,12)');
  assert.equal(t.run('measurementSummary(state.habits[0],[todayKey()])'),'75 Sek.');
  assert.equal(t.run('measurementSummary(state.habits[3],[todayKey()])'),'12 Wdhl.');
  t.run('setHabitType(0,"reps");countHabit(0,1,8)');
  assert.equal(t.run('measurementSummary(state.habits[0],[todayKey()])'),'75 Sek. · 8 Wdhl.');
  t.setConfirm(false);t.run('deleteHabit(0)');assert.equal(t.run('state.habits.length'),5);
  t.setConfirm(true);t.run('deleteHabit(0)');assert.equal(t.run('state.habits.length'),4);
  const u=setup(Object.fromEntries(t.values));assert.equal(u.run('state.habits.length'),4);
});
test('legacy routine counts preserved without inventing measurement amounts',()=>{
  const t=setup({sf_habits:JSON.stringify([{name:'Wall Sit',days:{'2026-12-29':2},archived:false}])});
  assert.equal(t.run('habitType(state.habits[0])'),'seconds');
  assert.equal(t.run('habitStats(state.habits[0]).count'),2);
  assert.equal(t.run('measurementSummary(state.habits[0],["2026-12-29"])'),'');
  t.run('chooseDay("2026-12-29");countHabit(0,1,30);countHabit(0,-1)');
  assert.equal(t.run('habitStats(state.habits[0]).count'),2);
});
test('service worker caches only app shell, preserves other caches and serves offline navigation',async()=>{
  const listeners={}, deleted=[], entries=new Map();let offline=false, precached=[];
  const cache={addAll:async paths=>{precached=paths;paths.forEach(p=>entries.set(p,{ok:true,body:p}));},match:async req=>entries.get(typeof req==='string'?req:req.url)};
  const ctx=vm.createContext({
    URL,Response,
    self:{registration:{scope:'https://example.test/FeelGood/'},addEventListener:(name,fn)=>listeners[name]=fn,skipWaiting:()=>{},clients:{claim:()=>{}}},
    caches:{open:async()=>cache,keys:async()=>['feelgood-shell-old','another-app','feelgood-shell-v7.1'],delete:async key=>deleted.push(key)},
    fetch:async()=>{if(offline)throw Error('offline');return {ok:true,body:'fresh'};}
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../sw.js'),'utf8'),ctx);
  let wait;listeners.install({waitUntil:p=>wait=p});await wait;
  assert.equal(precached.length,4);assert.ok(precached.every(x=>x.startsWith('https://example.test/FeelGood/')));
  listeners.activate({waitUntil:p=>wait=p});await wait;assert.deepEqual(deleted,['feelgood-shell-old']);
  let response;const request={method:'GET',mode:'navigate',url:'https://example.test/FeelGood/?pull=123'};
  listeners.fetch({request,respondWith:p=>response=p});assert.equal((await response).body,'fresh');
  offline=true;listeners.fetch({request,respondWith:p=>response=p});assert.equal((await response).body,'https://example.test/FeelGood/index.html');
  response=null;listeners.fetch({request:{method:'GET',url:'https://example.test/other'},respondWith:p=>response=p});assert.equal(response,null);
});
test('daily repeats, corrections, weekly totals and pauses survive reload',()=>{
  const t=setup();
  t.run('countHabit(0,1,30);countHabit(0,1,30);pauseHabit(1);chooseDay("2026-12-29");countHabit(0,1,30)');
  assert.deepEqual(t.json('habitStats(state.habits[0])'),{days:2,count:3});
  assert.match(t.get('habit-report').innerHTML,/2 Tage · 3 Mal/);
  const u=setup(Object.fromEntries(t.values));
  assert.equal(u.run('state.habits[1].days[todayKey()]'),'pause');
  u.run('countHabit(0,-1);countHabit(0,-1);pauseHabit(1)');
  assert.deepEqual(u.json('habitStats(state.habits[0])'),{days:1,count:1});
  assert.equal(u.run('state.habits[1].days[todayKey()]'),undefined);
});
test('local dates, future lock and week navigation across year boundary',()=>{
  const t=setup();t.run('chooseDay("2027-01-02")');assert.equal(t.run('selectedDay'),'2026-12-30');
  t.run('countHabit(0,1,30);shiftWeek(-1)');assert.equal(t.run('selectedDay'),'2026-12-23');
  assert.doesNotMatch(t.get('habit-report').innerHTML,/1 Mal/);
  t.run('shiftWeek(1)');assert.match(t.get('habit-report').innerHTML,/1 Mal/);
  assert.equal(t.run('offsetDay("2026-12-31",1)'),'2027-01-01');
});
test('new routine text escaped, archived records can be restored',()=>{
  const t=setup();t.get('habit-name').value='<b>Routine</b>';t.run('addHabit();countHabit(5,1)');
  assert.match(t.get('habit-rows').innerHTML,/&lt;b&gt;/);
  t.run('toggleArchive(5)');assert.doesNotMatch(t.get('habit-rows').innerHTML,/&lt;b&gt;/);
  t.run('toggleArchive(5)');assert.equal(t.run('habitStats(state.habits[5]).count'),1);
});
test('legacy backup leaves habits intact and bad routine data rejected',()=>{
  const t=setup();t.run('countHabit(2,1,30)');const backup=t.json('state');delete backup.habits;
  t.setPrompt(JSON.stringify(backup));t.run('importBackup()');assert.equal(t.run('habitStats(state.habits[2]).count'),1);
  backup.habits=[{name:'bad',days:{'2026-12-23':-1},archived:false}];
  t.setPrompt(JSON.stringify(backup));t.run('importBackup()');assert.equal(t.reloads(),1);
});
test('five text tabs and no retired screens',()=>{
  assert.equal([...ids].filter(k=>k.startsWith('nav-')).length,5);
  assert.doesNotMatch(html,/view-knee|view-calories|class="ico"|\p{Extended_Pictographic}/u);
});
test('design switches immediately across all three modes and survives restart',()=>{
  let t=setup();
  assert.equal(t.run('document.documentElement.dataset.design'),'studio');
  for(const mode of ['sport','swiss','studio']){
    t.run('setDesign("'+mode+'")');
    assert.equal(t.run('document.documentElement.dataset.design'),mode);
    assert.equal(t.values.get('sf_design'),mode);
    t=setup(Object.fromEntries(t.values));
    assert.equal(t.run('document.documentElement.dataset.design'),mode);
    for(const id of ['studio','sport','swiss']) assert.equal(t.get('design-'+id).checked,id===mode);
    assert.equal(t.get('theme-color').content,t.run('designColors.'+mode));
  }
});
test('unknown mode falls back and importing a profile preserves local appearance',()=>{
  const t=setup({sf_design:'invalid'});
  assert.equal(t.get('design-studio').checked,true);
  t.run('setDesign("sport");setDesign("unknown")');
  t.setPrompt(JSON.stringify(t.json('state')));t.run('importBackup()');
  assert.equal(t.values.get('sf_design'),'sport');
  assert.equal(t.reloads(),1);
});
test('failed save restores previous design without changing routines',()=>{
  const t=setup({sf_design:'swiss'});
  t.run('countHabit(0,1,30);localStorage.setItem=()=>{throw Error("full")};setDesign("sport")');
  assert.equal(t.get('design-swiss').checked,true);
  assert.equal(t.run('habitStats(state.habits[0]).count'),1);
  assert.match(t.alerts.at(-1),/Design/);
});
