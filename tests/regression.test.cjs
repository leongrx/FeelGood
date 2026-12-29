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
    document:{getElementById:get,documentElement:{style:{setProperty(){}}},querySelectorAll:()=>[]},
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
  const t=setup();t.run('startFromTemplate(0);toggleSetDone(0,0);finishWorkout()');
  assert.equal(t.run('state.history[0].totalVol'),500);
  assert.equal(t.run('state.history[0].exercises[0].sets.length'),1);
  assert.equal(t.run('state.history[0].id === getTodayBurned()[0].workoutId'),true);
  t.run('getTodayBurned().push({id:42,label:"Andere Aktivität",kcal:100});deleteHistoryItem(0)');
  assert.equal(t.run('state.history.length'),0);
  assert.equal(t.run('getTodayBurned().length'),1);assert.equal(t.run('getTodayBurned()[0].id'),42);
});
test('legacy unique workout burn matched conservatively and unrelated burn preserved',()=>{
  const t=setup();t.run('startFromTemplate(0);toggleSetDone(0,0);finishWorkout();state.history[0].id=Date.now();getTodayBurned()[0].id=Date.now();delete getTodayBurned()[0].workoutId;getTodayBurned().push({id:Date.now(),label:"Manuell",kcal:100});deleteHistoryItem(0)');
  assert.equal(t.run('getTodayBurned().length'),1);
});
test('declining new session preserves active workout; accepted overwrite clears HR',()=>{
  const t=setup();t.run('startEmptyWorkout();liveHrSamples=[150]');t.setConfirm(false);t.run('startKneeSession()');
  assert.equal(t.run('activeWorkout.name'),'Freies Workout');t.setConfirm(true);t.run('startKneeSession()');
  assert.equal(t.run('activeWorkout.name'),'Knie & Beinstabilität');assert.equal(t.run('liveHrSamples.length'),0);
});
test('isometric seconds are not volume, retained as seconds and in templates',()=>{
  const t=setup();t.run('startKneeSession();toggleSetDone(0,0);finishWorkout();saveHistoryAsTemplate(0)');
  assert.equal(t.run('state.history[0].totalVol'),0);assert.equal(t.run('state.history[0].exercises[0].unit'),'seconds');
  assert.equal(t.run('state.history[0].exercises[0].sets[0].reps'),45);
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
test('untrusted meal, template and workout text rendered as text',()=>{
  const t=setup();t.run('getTodayFoods().push({item:"<img src=x onerror=alert(1)>",kcal:10});renderCalories();state.templates[0].name="<script>alert(1)</script>";renderTemplates()');
  assert.match(t.get('food-list').innerHTML,/&lt;img/);assert.doesNotMatch(t.get('food-list').innerHTML,/<img/);
  assert.match(t.get('templates-list').innerHTML,/&lt;script/);
});
test('local dates and week keys include year (TZ Europe/Berlin)',()=>{
  const t=setup();assert.equal(t.run('todayKey()'),'2026-12-30');
  assert.notEqual(t.run('weekKey("2024-01-02T12:00:00")'),t.run('weekKey("2029-01-02T12:00:00")'));
});
test('EMOM and isometry catch up after delayed timer callbacks',()=>{
  const t=setup();t.run('startEmptyWorkout();setEmomCycle(45);toggleEmomTimer();setIsoPreset(45);toggleIsoTimer()');
  const start=t.run('Date.now()');t.setClock(start+50000);t.run('tickEmom();tickIso()');assert.equal(t.run('emomSeconds'),40);assert.equal(t.run('isoInterval'),null);
});
test('Garmin CSV handles quoted fields, German separators, multi-row and deduplicates',()=>{
  const t=setup();
  const csv='Datum;Titel;Kalorien\r\n29.12.2026 10:00;"Lauf; ""schnell""";1.234\r\n28.12.2026;Rad;200\r\n';
  t.run('var activities=parseGarminCSV('+JSON.stringify(csv)+')');
  assert.equal(t.run('activities.length'),2);assert.equal(t.run('activities[0].kcal'),1234);assert.equal(t.run('activities[0].day'),'2026-12-29');
  assert.equal(t.run('activities[0].label'),'Garmin: Lauf; "schnell"');
  assert.equal(t.run('addGarminActivities(activities).added'),2);assert.equal(t.run('addGarminActivities(activities).duplicates'),2);
  assert.equal(t.run('state.burned["2026-12-28"][0].kcal'),200);
});
test('Garmin malformed or empty CSV does not fabricate calories',()=>{
  const t=setup();assert.equal(t.run('parseGarminCSV("").length'),0);assert.equal(t.run('parseGarminCSV("Title,Calories\\nRun,bad500").length'),0);
});
test('service worker caches only app shell, preserves other caches and serves offline navigation',async()=>{
  const listeners={}, deleted=[], entries=new Map();let offline=false, precached=[];
  const cache={addAll:async paths=>{precached=paths;paths.forEach(p=>entries.set(p,{ok:true,body:p}));},match:async req=>entries.get(typeof req==='string'?req:req.url)};
  const ctx=vm.createContext({
    URL,Response,
    self:{registration:{scope:'https://example.test/FeelGood/'},addEventListener:(name,fn)=>listeners[name]=fn,skipWaiting:()=>{},clients:{claim:()=>{}}},
    caches:{open:async()=>cache,keys:async()=>['feelgood-shell-old','another-app','feelgood-shell-v6.1'],delete:async key=>deleted.push(key)},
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
