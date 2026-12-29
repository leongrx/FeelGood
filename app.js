const APP_VERSION = 'v7.1';
const GITHUB_REPO = 'leongrx/FeelGood';

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js?v=7.1').catch(() => {});
}

const $ = id => document.getElementById(id);
// Local calendar dates; existing date keys remain unchanged.
const dateKey = (d = new Date()) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
const todayKey = () => dateKey();
const weekKey = value => {
  const d = new Date(value);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return dateKey(d);
};
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const isObject = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const positive = x => Number.isFinite(Number(x)) && Number(x) > 0;
const finite = x => Number.isFinite(Number(x));
const newId = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
const DEFAULT_CFG = {accent: '#00e5ff', gender: 'm', age: 28, height: 180, weight: 80, activity: 1.55, goalOverride: 0};
const isId = x => typeof x === 'string' || typeof x === 'number';
const timed = ex => ex.unit === 'seconds';
const unitLabel = ex => timed(ex) ? 'Sek.' : 'Wdhl.';
const migrationWarnings = [];
function readStored(key, fallback, check) {
  const raw = localStorage.getItem(key);
  if (raw === null) return fallback;
  try {
    const value = JSON.parse(raw);
    if (!check(value)) throw new Error('Invalid data');
    return value;
  } catch {
    // Preserve the exact original for recovery rather than silently destroying it.
    try { if (localStorage.getItem('sf_recovery_' + key) === null) localStorage.setItem('sf_recovery_' + key, raw); }
    catch { throw new Error('FeelGood: Datensicherung fehlgeschlagen; Originaldaten nicht überschrieben.'); }
    migrationWarnings.push(key);
    return fallback;
  }
}
const exerciseValid = ex => isObject(ex) && typeof ex.name === 'string' && finite(ex.kg ?? 0);
const setValid = set => isObject(set) && finite(set.reps) && Number(set.reps) >= 0;
const workoutValid = w => isObject(w) && typeof w.name === 'string' && Array.isArray(w.exercises) &&
  w.exercises.every(ex => exerciseValid(ex) && Array.isArray(ex.sets) && ex.sets.every(setValid));
const liveValid = w => w === null || (workoutValid(w) && positive(w.startedAt));
const historyValid = rows => Array.isArray(rows) && rows.every(w => workoutValid(w) && isId(w.id) && Number.isFinite(Date.parse(w.dateISO)));
const templatesValid = rows => Array.isArray(rows) && rows.every(t => isObject(t) && typeof t.name === 'string' && Array.isArray(t.exercises) &&
  t.exercises.every(ex => exerciseValid(ex) && positive(ex.setsCount) && Number.isInteger(Number(ex.setsCount)) && Number(ex.setsCount) <= 1000 && positive(ex.reps)));
const dayMapValid = (map, label) => isObject(map) && Object.values(map).every(rows => Array.isArray(rows) &&
  rows.every(row => isObject(row) && typeof row[label] === 'string' && finite(row.kcal) && Number(row.kcal) >= 0 && (row.protein == null || finite(row.protein))));
const normalizeCfg = cfg => {
  if (!isObject(cfg)) throw new Error('Ungültige Einstellungen');
  const result = {...DEFAULT_CFG, ...cfg};
  for (const key of ['age','height','weight','activity','goalOverride']) {
    if (!finite(result[key]) || (key === 'goalOverride' ? Number(result[key]) < 0 : Number(result[key]) <= 0)) throw new Error('Ungültige Einstellungen');
    result[key] = Number(result[key]);
  }
  if (!['m','f'].includes(result.gender) || !Object.hasOwn(ACCENT_MAP, result.accent)) throw new Error('Ungültige Einstellungen');
  return result;
};
const cfgValid = cfg => { try { normalizeCfg(cfg); return true; } catch { return false; } };


const ACCENT_MAP = {
  '#00e5ff': 'rgba(0, 229, 255, 0.14)',
  '#ef4444': 'rgba(239, 68, 68, 0.15)',
  '#f59e0b': 'rgba(245, 158, 11, 0.15)',
  '#10b981': 'rgba(16, 185, 129, 0.15)',
  '#a855f7': 'rgba(168, 85, 247, 0.15)'
};

const habitUnits = {seconds:'Sek.', reps:'Wdhl.', check:'Mal'};
function habitType(h) {
  if (Object.hasOwn(habitUnits,h.type)) return h.type;
  const name=h.name.toLowerCase();
  if (/wall.?sit|dehnung/.test(name)) return 'seconds';
  if (/squat|wadenheben/.test(name)) return 'reps';
  return 'check';
}
function unitOptions(type, prompt=false) {
  return `${prompt ? '<option value="">Einheit wählen</option>' : ''}` +
    Object.entries({seconds:'Dauer (Sek.)',reps:'Wiederholungen',check:'Erledigt'}).map(([v,label])=>`<option value="${v}" ${v===type?'selected':''}>${label}</option>`).join('');
}
function defaultHabits() {
  return ['Wall Sit','Deep Squat','Kniedehnung an der Wand','Wadenheben einbeinig','Physio-Programm']
    .map(name => ({name, type: habitType({name}), days: {}, archived: false, measures:{}}));
}
function validHabits(list) {
  return Array.isArray(list) && list.every(h => isObject(h) && typeof h.name === 'string' &&
    h.name.trim() && typeof h.archived === 'boolean' && isObject(h.days) &&
    (h.type === undefined || Object.hasOwn(habitUnits,h.type)) &&
    (h.measures === undefined || (isObject(h.measures) && Object.entries(h.measures).every(([day,entries]) =>
      Number.isInteger(h.days[day]) && Array.isArray(entries) && entries.length <= h.days[day] &&
      entries.every(e => isObject(e) && Object.hasOwn(habitUnits,e.unit) && Number.isSafeInteger(e.amount) && e.amount>0)))) &&
    Object.entries(h.days).every(([day,n]) => /^\d{4}-\d{2}-\d{2}$/.test(day) &&
      dateKey(localNoon(day)) === day && (n === 'pause' || (Number.isSafeInteger(n) && n > 0))));
}
function localNoon(key) { return new Date(key + 'T12:00:00'); }
function offsetDay(key, n) {
  const d = localNoon(key);
  d.setDate(d.getDate() + n);
  return dateKey(d);
}
let selectedDay = todayKey();
let lastToday = selectedDay;
function chooseDay(key) {
  if (key > todayKey() || dateKey(localNoon(key)) !== key) return;
  selectedDay = key;
  renderHabits();
}
function shiftWeek(n) {
  const key = offsetDay(selectedDay, n * 7);
  chooseDay(key > todayKey() ? todayKey() : key);
}
function saveHabits(change) {
  const next = JSON.parse(JSON.stringify(state.habits));
  change(next);
  if (!validHabits(next)) return;
  try { localStorage.setItem('sf_habits', JSON.stringify(next)); }
  catch { alert('Speichern fehlgeschlagen. Bitte Speicher prüfen.'); return; }
  state.habits = next;
  renderHabits();
}
function countHabit(i, delta, amount) {
  const habit = state.habits[i];
  if (!habit || selectedDay > todayKey() || habit.archived) return;
  const unit = habitType(habit);
  if (delta>0 && unit !== 'check' && (!Number.isSafeInteger(amount) || amount<=0)) return alert('Bitte eine positive ganze Zahl eingeben.');
  saveHabits(list => {
    const h = list[i];
    h.measures ??= {};
    const entries = h.measures[selectedDay] ?? [];
    if (delta>0) entries.push({unit,amount:unit==='check'?1:amount});
    else if (entries.length) entries.pop();
    if (entries.length) h.measures[selectedDay]=entries;
    else delete h.measures[selectedDay];
    const days = h.days;
    const value = days[selectedDay];
    const count = (Number.isInteger(value) ? value : 0) + delta;
    if (count > 0) days[selectedDay] = count;
    else delete days[selectedDay];
  });
}
function pauseHabit(i) {
  const value = state.habits[i].days[selectedDay];
  if (value > 0 || selectedDay > todayKey()) return;
  saveHabits(list => {
    if (value === 'pause') delete list[i].days[selectedDay];
    else list[i].days[selectedDay] = 'pause';
  });
}
function logHabit(i) {
  const h=state.habits[i];
  countHabit(i,1,habitType(h)==='check'?1:Number($('amount-'+i)?.value));
}
function setHabitType(i,type) {
  if (Object.hasOwn(habitUnits,type)) saveHabits(list=>{list[i].type=type;});
}
function deleteHabit(i) {
  const h=state.habits[i];
  if (h && confirm('„'+h.name+'“ mit allen Einträgen endgültig löschen?')) saveHabits(list=>list.splice(i,1));
}
function measurementSummary(h, keys) {
  const totals={seconds:0,reps:0};
  for (const k of keys) for(const entry of h.measures?.[k]||[]) {
    if(entry.unit !== 'check') totals[entry.unit]+=entry.amount;
  }
  return Object.entries(totals).filter(([,n])=>n>0).map(([unit,n])=>n+' '+habitUnits[unit]).join(' · ');
}
function addHabit() {
  const field = $('habit-name');
  const name = field.value.trim();
  if (!name) return;
  if (state.habits.some(h => h.name.toLowerCase() === name.toLowerCase())) return alert('Schon vorhanden. Prüfe auch das Archiv.');
  const type=$('habit-type').value || 'check';
  if (!Object.hasOwn(habitUnits,type)) return;
  saveHabits(list => list.push({name,type,days:{},archived:false,measures:{}}));
  field.value = '';
}
function toggleArchive(i) { saveHabits(list => { list[i].archived = !list[i].archived; }); }
function habitStats(h, keys = Object.keys(h.days)) {
  const values = keys.map(k => h.days[k]).filter(n => n > 0);
  return {days:values.length, count:values.reduce((sum,n) => sum+n,0)};
}
function renderHabits() {
  const today = todayKey();
  if (selectedDay === lastToday || selectedDay > today) selectedDay = today;
  lastToday = today;
  const monday = weekKey(localNoon(selectedDay));
  const week = Array.from({length:7},(_,i) => offsetDay(monday,i));
  const list = state.habits;
  const active = list.filter(h => !h.archived);
  $('habit-date').textContent = localNoon(selectedDay).toLocaleDateString('de-DE',{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  $('week-next').disabled = week[6] >= today;
  $('habit-week').innerHTML = week.map((k,i) => {
    const hits = active.filter(h => h.days[k] > 0).length;
    return `<button onclick="chooseDay('${k}')" aria-pressed="${selectedDay===k}" ${k>today?'disabled':''}>
      ${['Mo','Di','Mi','Do','Fr','Sa','So'][i]}<b>${Number(k.slice(-2))}</b>
      <span class="meter" style="--fill:${100*hits/Math.max(1,active.length)}%"></span></button>`;
  }).join('');
  const done = active.filter(h => h.days[selectedDay] > 0).length;
  const paused = active.filter(h => h.days[selectedDay] === 'pause').length;
  $('habit-summary').textContent = done + ' erledigt · ' + paused + ' pausiert · ' + (active.length-done-paused) + ' offen';
  $('habit-rows').innerHTML = list.map((h,i) => {
    if (h.archived) return '';
    const n = h.days[selectedDay] || 0;
    const name = escapeHTML(h.name);
    const total = habitStats(h);
    const type=habitType(h);
    const todayTotal=measurementSummary(h,[selectedDay]);
    const allTotal=measurementSummary(h,Object.keys(h.days));
    const label=type==='seconds'?'Sekunden':type==='reps'?'Wiederholungen':'';
    return `<article class="routine ${n>0?'logged':''}"><div class="routine-title"><h3>${name}</h3>
      <small>${total.days} Tage · ${total.count} Durchgänge${allTotal?' · '+allTotal:''}</small></div>
      ${todayTotal?`<div class="routine-today">Ausgewählter Tag: ${todayTotal} · ${n} Durchgänge</div>`:''}
      <div class="habit-controls">
        ${n==='pause'? `<button class="pause" onclick="pauseHabit(${i})">Pause aufheben</button>` :
          `${n>0?`<button class="btn btn-ghost btn-sm" aria-label="${name} letzten Eintrag entfernen" onclick="countHabit(${i},-1)">− ${n}</button>`:`<button class="pause" onclick="pauseHabit(${i})">Pause</button>`}
          ${type!=='check'?`<input id="amount-${i}" type="number" inputmode="numeric" min="1" step="1" placeholder="${type==='seconds'?'Sekunden':'Wdhl.'}" aria-label="${name} ${label}">`:''}
          <button class="btn btn-sm log" onclick="logHabit(${i})">${type==='check'?'Erledigt':'Eintragen'}</button>`}
      </div></article>`;
  }).join('') || '<p>Lege deine erste Routine an.</p>';
  $('habit-admin').innerHTML = list.map((h,i)=>`<div class="adminrow"><span>${escapeHTML(h.name)}</span><div class="habit-admin-actions">
    <select aria-label="Einheit ${escapeHTML(h.name)}" onchange="setHabitType(${i},this.value)">${unitOptions(habitType(h))}</select>
    <button onclick="toggleArchive(${i})">${h.archived?'Aktivieren':'Archivieren'}</button><button class="delete-habit" onclick="deleteHabit(${i})">Löschen</button></div></div>`).join('');
  $('habit-report').innerHTML = active.map(h => {
    const stats = habitStats(h,week);
    const sum=measurementSummary(h,week);
    return `<div class="reportrow"><span>${escapeHTML(h.name)}</span><b>${stats.days} Tage · ${stats.count} Mal${sum?' · '+sum:''}</b>
      <div class="strip">${week.map(k=>`<span title="${measurementSummary(h,[k])}" class="${h.days[k]>0?'hit':h.days[k]==='pause'?'rest':''}">${h.days[k]==='pause'?'P':h.days[k]||''}</span>`).join('')}</div></div>`;
  }).join('');
}

let state = {
  habits: readStored('sf_habits', defaultHabits(), validHabits),
  templates: readStored('sf_tpls', [
    {
      id: 'tpl_emom',
      name: 'EMOM',
      isEmom: true,
      exercises: [
        { name: 'Pull Up', useBw: true, kg: 20, setsCount: 5, reps: 5 },
        { name: 'Chest Dip', useBw: true, kg: 20, setsCount: 5, reps: 8 }
      ]
    }
  ], templatesValid),
  history: readStored('sf_hist', [], historyValid),
  cals: readStored('sf_cals', {}, x => dayMapValid(x, 'item')),
  burned: readStored('sf_burn', {}, x => dayMapValid(x, 'label')),
  caliDone: readStored('sf_cali', {}, isObject),
  kneeDone: readStored('sf_knee', {}, isObject),
  cfg: normalizeCfg(readStored('sf_cfg', DEFAULT_CFG, cfgValid))
};

let activeWorkout = readStored('sf_live', null, liveValid);

let editingTplIdx = null;
let timerInterval = null;
let chartMetric = 'extraVol';
let chartRange = '10';
let currentHr = 0;
let garminDevice = null;
let garminConnecting = false;

// Timestamp describes this actual page load, not a confirmed GitHub deployment.
const loadedAt = new Date();
async function pullLatestFromGitHub() {
  const btn = $('pull-btn');
  if (btn) btn.textContent = 'Lädt...';
  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration(window.location.href);
      if (reg) await reg.update();
    }
  } catch (e) { /* Network unavailable: reload may fall back to offline cache. */ }
  window.location.replace(window.location.origin + window.location.pathname + '?pull=' + Date.now());
}

async function fetchGitHubStatus() {
  const el = $('gh-status');
  if (!el) return;
  const syncStr = loadedAt.toLocaleTimeString('de-DE', {hour:'2-digit', minute:'2-digit', second:'2-digit'});

  try {
    const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/commits/main?_=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error();
    const data = await res.json();
    const sha = data.sha.slice(0, 7);
    const commitTime = new Date(data.commit.author.date).toLocaleString('de-DE', {
      day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
    });
    el.innerHTML = `App <b>${APP_VERSION}</b> · Geladen: <b>${syncStr} Uhr</b><br>GitHub main (nicht zwingend geladen): #${escapeHTML(sha)} (${escapeHTML(commitTime)})`;
  } catch (e) {
    el.innerHTML = `App <b>${APP_VERSION}</b> · Geladen: <b>${syncStr} Uhr</b>`;
  }
}

function openGitHubRepo(subpath = '') {
  window.open(`https://github.com/${GITHUB_REPO}${subpath}`, '_blank', 'noopener,noreferrer');
}

function persist() {
  localStorage.setItem('sf_habits', JSON.stringify(state.habits));
  localStorage.setItem('sf_tpls', JSON.stringify(state.templates));
  localStorage.setItem('sf_hist', JSON.stringify(state.history));
  localStorage.setItem('sf_cals', JSON.stringify(state.cals));
  localStorage.setItem('sf_burn', JSON.stringify(state.burned));
  localStorage.setItem('sf_cali', JSON.stringify(state.caliDone));
  localStorage.setItem('sf_knee', JSON.stringify(state.kneeDone));
  localStorage.setItem('sf_cfg', JSON.stringify(state.cfg));
  if (activeWorkout) localStorage.setItem('sf_live', JSON.stringify(activeWorkout));
  else localStorage.removeItem('sf_live');
}

// Calculate only for observed HR intervals. No MET fallback or extrapolation.
const HR_MAX_GAP_MS = 15000;
let lastPulseAt = null;
let previousSample = null;
function activeKcalPerMinute(hr, cfg = state.cfg) {
  const {weight, age, gender, height} = cfg;
  const gross = gender === 'f'
    ? (-20.4022 + 0.4472 * hr - 0.1263 * weight + 0.074 * age) / 4.184
    : (-55.0969 + 0.6309 * hr + 0.1988 * weight + 0.2017 * age) / 4.184;
  const resting = (10 * weight + 6.25 * height - 5 * age + (gender === 'f' ? -161 : 5)) / 1440;
  return Math.max(0, gross - resting);
}
function getHrStats() {
  const h = activeWorkout?.hrStats;
  return h && ['kcal','seconds','weightedHr'].every(k => typeof h[k] === 'number' && Number.isFinite(h[k]) && h[k] >= 0)
    ? h : {kcal:0,seconds:0,weightedHr:0};
}
function recordPulse(hr, now = Date.now()) {
  if (!Number.isFinite(hr) || hr <= 35 || hr >= 230) return;
  currentHr = hr;
  lastPulseAt = now;
  if (!activeWorkout) { previousSample = null; return; }
  const h = getHrStats();
  if (previousSample?.workout === activeWorkout) {
    const dt = now - previousSample.at;
    if (dt > 0 && dt <= HR_MAX_GAP_MS) {
      const seconds = dt / 1000;
      const avg = (hr + previousSample.hr) / 2;
      h.kcal += (activeKcalPerMinute(hr) + activeKcalPerMinute(previousSample.hr)) / 2 * seconds / 60;
      h.seconds += seconds;
      h.weightedHr += avg * seconds;
    }
  }
  activeWorkout.hrStats = h;
  previousSample = {workout:activeWorkout,hr,at:now};
  // Keep the totals across a reload, without counting the unobserved reload gap.
  try { localStorage.setItem('sf_live', JSON.stringify(activeWorkout)); } catch {}
}
function freshPulse() { return lastPulseAt !== null && Date.now() >= lastPulseAt && Date.now()-lastPulseAt <= HR_MAX_GAP_MS && currentHr > 0; }
function updatePulseView() {
  const valid = freshPulse();
  $('pinned-hr-live').classList.toggle('hidden', !valid);
  $('pinned-hr-live').textContent = valid ? 'Puls ' + currentHr + ' bpm' : '';
  const h = getHrStats();
  const measured = valid && h.seconds > 0;
  $('live-kcal-row').classList.toggle('hidden', !measured);
  $('live-kcal').textContent = measured ? Math.round(h.kcal) + ' kcal' : '';
  $('live-kcal-mode').textContent = measured ? '· aus Puls berechnet' : '';
}

// GARMIN FORERUNNER 165 (Web Bluetooth Live-HR)
async function connectGarminHR() {
  if (!navigator.bluetooth) {
    return alert('Web-Bluetooth wird in diesem Browser nicht unterstützt. Nutze Chrome auf Android.');
  }
  if (garminConnecting || garminDevice?.gatt?.connected) return;
  garminConnecting = true;
  try {
    const device = await navigator.bluetooth.requestDevice({
      filters: [{ services: ['heart_rate'] }]
    });
    garminDevice = device;
    device.addEventListener('gattserverdisconnected', () => {
      if (garminDevice !== device) return;
      garminDevice = null;
      currentHr = 0;
      lastPulseAt = null;
      previousSample = null;
      updatePulseView();
      $('pinned-hr-live').classList.add('hidden');
      $('garmin-ble-btn').textContent = 'Puls';
      $('garmin-status').textContent = 'Nicht verbunden – erneut koppeln.';
    }, {once: true});
    const server = await device.gatt.connect();
    const service = await server.getPrimaryService('heart_rate');
    const char = await service.getCharacteristic('heart_rate_measurement');
    await char.startNotifications();

    char.addEventListener('characteristicvaluechanged', e => {
      const val = e.target.value;
      if (garminDevice !== device || val.byteLength < 2) return;
      const flags = val.getUint8(0);
      if ((flags & 1) && val.byteLength < 3) return;
      const hr = (flags & 0x01) ? val.getUint16(1, true) : val.getUint8(1);
      if (hr > 35 && hr < 230) {
        recordPulse(hr);
        updatePulseView();
        const stEl = $('garmin-status');
        if (stEl) stEl.innerHTML = `Verbunden mit <b>${escapeHTML(device.name || 'Garmin Forerunner')}</b> · Live-Puls: <b style="color:var(--danger);">${hr} bpm</b>`;
      }
    });

    $('garmin-ble-btn').textContent = 'Verbunden';
    alert('Garmin verbunden. Aktive Kalorien werden nur während empfangener Pulsmessungen berechnet.');
  } catch (err) {
    if (garminDevice?.gatt?.connected) garminDevice.gatt.disconnect();
    garminDevice = null;
    if (err.name !== 'NotFoundError') {
      alert('Verbindung fehlgeschlagen. Auf der Forerunner 165 unter Sensoren > Herzfrequenz > "Herzfrequenz senden" aktivieren.');
    }
  } finally { garminConnecting = false; }
}

// NAVIGATION
function switchTab(tab) {
  ['history', 'workout', 'calisthenics', 'habits', 'setup'].forEach(t => {
    $('view-' + t).classList.toggle('hidden', t !== tab);
    $('nav-' + t).classList.toggle('active', t === tab);
  });
  updatePinnedEmomBar();
  if (tab === 'habits') renderHabits();
  if (tab === 'history') renderHistory();
  if (tab === 'workout') renderWorkoutTab();
  if (tab === 'calisthenics') renderCalisthenics();
  if (tab === 'setup') {
    loadSettingsUI();
    fetchGitHubStatus();
  }
}

// IMMER ANGEPINNTE EMOM-LEISTE
function updatePinnedEmomBar() {
  const bar = $('pinned-emom-bar');
  if (!bar) return;
  if (activeWorkout) {
    bar.classList.remove('hidden');
    $('pinned-emom-clock').textContent = 'EMOM';
    $('pinned-emom-clock').classList.toggle('hidden', !activeWorkout?.isEmom);
    updatePulseView();
  } else {
    bar.classList.add('hidden');
  }
}



function canStartWorkout() {
  if (!activeWorkout) return true;
  if (!confirm('Laufendes Workout verwerfen und neues Training starten?')) return false;
  clearInterval(timerInterval);
  return true;
}

function getPreviousSummary(exName) {
  for (const w of state.history) {
    const ex = w.exercises.find(e => e.name.toLowerCase() === exName.toLowerCase());
    if (ex) return timed(ex) ? `${ex.reps} Sek. (${ex.sets.length} Sets)` : `+${ex.kg} kg × ${ex.reps} (${ex.sets.length} Sets)`;
  }
  return 'Keine Vorwerte';
}

// WORKOUT & VORLAGEN (MIT EIGENGEWICHT + ZUSATZGEWICHT)
function renderWorkoutTab() {
  updatePinnedEmomBar();
  if (activeWorkout) {
    $('active-session-box').classList.remove('hidden');
    $('templates-box').classList.add('hidden');
    $('live-title').textContent = activeWorkout.name;
    renderLiveExercises();
    startClock();
  } else {
    $('active-session-box').classList.add('hidden');
    $('templates-box').classList.remove('hidden');
    renderTemplates();
  }
}

function renderTemplates() {
  $('templates-list').innerHTML = state.templates.map((t, idx) => `
    <div class="card">
      <div class="row" style="justify-content:space-between;margin-bottom:6px;">
        <div>
          <strong style="font-size:1.05rem;">${escapeHTML(t.name)}</strong>
          ${t.isEmom ? `<span class="pill" style="font-size:0.7rem;padding:2px 6px;margin-left:6px;">EMOM</span>` : ''}
        </div>
        <div class="row" style="gap:5px;">
          <button class="btn btn-ghost btn-sm" onclick="editTemplate(${idx})">Edit</button>
          <button class="btn btn-ghost btn-sm" onclick="duplicateTemplate(${idx})">Kopie</button>
          <button class="btn btn-danger btn-sm" onclick="deleteTemplate(${idx})">Löschen</button>
        </div>
      </div>
      <div style="color:var(--muted);font-size:0.86rem;margin-bottom:10px;">
        ${t.exercises.map(e => `${escapeHTML(e.setsCount)}× ${escapeHTML(e.name)} (${e.useBw !== false ? 'BW ' : ''}+${escapeHTML(e.kg)}kg)`).join(' · ')}
      </div>
      <button class="btn btn-soft" onclick="startFromTemplate(${idx})">Workout starten</button>
    </div>
  `).join('') || `<div class="card" style="color:var(--muted);">Noch keine Vorlagen gespeichert.</div>`;
}

function openNewTemplateForm() {
  editingTplIdx = null;
  $('tpl-form-title').textContent = 'Neue Vorlage';
  $('tpl-name').value = '';
  $('tpl-is-emom').checked = false;
  $('tpl-ex-builder').innerHTML = '';
  addBuilderRow();
  $('tpl-editor').classList.remove('hidden');
}

function editTemplate(idx) {
  editingTplIdx = idx;
  const t = state.templates[idx];
  $('tpl-form-title').textContent = 'Vorlage bearbeiten';
  $('tpl-name').value = t.name;
  $('tpl-is-emom').checked = !!t.isEmom;
  $('tpl-ex-builder').innerHTML = '';
  t.exercises.forEach(e => addBuilderRow(e.name, e.kg, e.setsCount, e.reps, e.useBw !== false, e.unit || 'reps'));
  $('tpl-editor').classList.remove('hidden');
}

function closeTemplateForm() {
  $('tpl-editor').classList.add('hidden');
  editingTplIdx = null;
}

function addBuilderRow(name = '', kg = 0, setsCount = 5, reps = 8, useBw = true, unit = 'reps') {
  const div = document.createElement('div');
  div.className = 'card';
  div.style.padding = '10px';
  div.style.background = 'var(--surface-2)';
  div.innerHTML = `
    <div class="row" style="margin-bottom:6px;">
      <input class="b-name" placeholder="Übungsname (z.B. Pull Up)" value="${escapeHTML(name)}">
      <button class="btn btn-danger btn-sm" onclick="this.closest('.card').remove()">Löschen</button>
    </div>
    <label style="display:flex;align-items:center;gap:6px;font-size:0.82rem;color:var(--muted);margin-bottom:4px;">
      <input type="checkbox" class="b-use-bw" ${useBw ? 'checked' : ''} style="width:auto;"> Eigengewicht (${escapeHTML(state.cfg.weight)} kg) einbeziehen
    </label>
    <div class="grid-3">
      <div><label class="lbl">+KG Zusatz</label><input class="b-kg" type="number" step="0.5" value="${escapeHTML(kg)}"></div>
      <div><label class="lbl">Sätze</label><input class="b-sets" type="number" value="${escapeHTML(setsCount)}"></div>
      <div><label class="lbl">${unit === 'seconds' ? 'Sek.' : 'Wdhl.'}</label><input type="hidden" class="b-unit" value="${unit === 'seconds' ? 'seconds' : 'reps'}"><input class="b-reps" type="number" value="${escapeHTML(reps)}"></div>
    </div>
  `;
  $('tpl-ex-builder').appendChild(div);
}

function saveTemplate() {
  const name = $('tpl-name').value.trim();
  const isEmom = $('tpl-is-emom').checked;
  const rows = [...$('tpl-ex-builder').querySelectorAll('.card')];
  const exercises = rows.map(r => ({
    name: r.querySelector('.b-name').value.trim(),
    useBw: r.querySelector('.b-use-bw').checked,
    unit: r.querySelector('.b-unit').value,
    kg: parseFloat(r.querySelector('.b-kg').value) || 0,
    setsCount: Math.min(1000, Math.max(1, parseInt(r.querySelector('.b-sets').value) || 3)),
    reps: Math.max(1, parseInt(r.querySelector('.b-reps').value) || 8)
  })).filter(e => e.name);

  if (!name || !exercises.length) return alert('Bitte Name und mindestens 1 Übung angeben.');

  const tplObj = {
    id: editingTplIdx !== null ? state.templates[editingTplIdx].id : 'tpl_' + Date.now(),
    name,
    isEmom,
    exercises
  };

  if (editingTplIdx !== null) state.templates[editingTplIdx] = tplObj;
  else state.templates.unshift(tplObj);

  closeTemplateForm();
  persist();
  renderTemplates();
}

function duplicateTemplate(idx) {
  const copy = JSON.parse(JSON.stringify(state.templates[idx]));
  copy.id = 'tpl_' + Date.now();
  copy.name += ' (Kopie)';
  state.templates.splice(idx + 1, 0, copy);
  persist();
  renderTemplates();
}

function deleteTemplate(idx) {
  if (!confirm(`Vorlage "${state.templates[idx].name}" wirklich löschen?`)) return;
  state.templates.splice(idx, 1);
  persist();
  renderTemplates();
}

function startFromTemplate(idx) {
  if (!canStartWorkout()) return;
  previousSample = null;
  const tpl = state.templates[idx];
  activeWorkout = {
    name: tpl.name,
    isEmom: !!tpl.isEmom,
    startedAt: Date.now(),
    exercises: tpl.exercises.map(ex => ({
      name: ex.name,
      useBw: ex.useBw !== false,
      unit: ex.unit || 'reps',
      kg: ex.kg,
      sets: Array.from({ length: ex.setsCount }, () => ({ reps: ex.reps, done: false }))
    }))
  };
  persist();
  renderWorkoutTab();
}

function startEmptyWorkout() {
  if (!canStartWorkout()) return;
  previousSample = null;
  activeWorkout = { name: 'Freies Workout', isEmom: false, startedAt: Date.now(), exercises: [] };
  persist();
  renderWorkoutTab();
}

function renderLiveExercises() {
  const bw = Number(state.cfg.weight) || 80;
  updatePulseView();

  $('live-exercises').innerHTML = activeWorkout.exercises.map((ex, eIdx) => {
    const useBw = ex.useBw !== false;
    const effectiveBw = useBw ? bw : 0;
    const totalPerRep = effectiveBw + Number(ex.kg || 0);
    return `
      <div class="card">
        <div class="ex-top">
          <div>
            <div class="ex-title">${escapeHTML(ex.name)}</div>
            <div style="font-size:0.78rem;color:var(--muted);">
              Eigengewicht: <button class="btn btn-ghost btn-sm" style="padding:2px 6px;" onclick="toggleUseBw(${eIdx})">${useBw ? bw + ' kg' : '0 kg (Aus)'}</button>
              · Zusatz: <b>+${escapeHTML(ex.kg)} kg</b> = <b>${totalPerRep} kg</b>
            </div>
            <div style="font-size:0.75rem;color:var(--muted);margin-top:2px;">Vorher: ${escapeHTML(getPreviousSummary(ex.name))}</div>
          </div>
          <div class="uniform-kg-box">
            <span style="font-size:0.75rem;color:var(--muted);">+KG</span>
            <input type="number" step="0.5" value="${escapeHTML(ex.kg)}" onchange="setUniformWeight(${eIdx}, this.value)">
            <button class="btn btn-danger btn-sm" onclick="removeLiveEx(${eIdx})">Löschen</button>
          </div>
        </div>

        <div class="set-head">
          <div>SET</div><div>LAST (BW + ZUSATZ)</div><div>${timed(ex) ? 'SEK.' : 'WDHL.'}</div><div>Status</div>
        </div>
        ${ex.sets.map((s, sIdx) => `
          <div class="set-row ${s.done ? 'done' : ''}">
            <div class="set-badge">${sIdx + 1}</div>
            <div style="font-size:0.84rem;color:var(--muted);font-weight:600;">
              ${useBw ? `${bw} + ${escapeHTML(ex.kg)}` : `+${escapeHTML(ex.kg)}`} kg
            </div>
            <input class="set-reps" type="number" value="${escapeHTML(s.reps)}" onchange="updateReps(${eIdx},${sIdx},this.value)">
            <button class="chk" onclick="toggleSetDone(${eIdx},${sIdx})">${s.done ? 'Fertig' : 'Offen'}</button>
          </div>
        `).join('')}

        <div class="row" style="margin-top:8px;">
          <button class="btn btn-ghost btn-sm" style="flex:1;" onclick="addSet(${eIdx})">Satz dazu</button>
          <button class="btn btn-ghost btn-sm" style="flex:1;" onclick="removeLastSet(${eIdx})">Satz weg</button>
        </div>
      </div>
    `;
  }).join('');
}

function toggleUseBw(eIdx) {
  activeWorkout.exercises[eIdx].useBw = !(activeWorkout.exercises[eIdx].useBw !== false);
  persist();
  renderLiveExercises();
}

function setUniformWeight(eIdx, val) {
  activeWorkout.exercises[eIdx].kg = parseFloat(val) || 0;
  persist();
  renderLiveExercises();
}

function updateReps(eIdx, sIdx, val) {
  activeWorkout.exercises[eIdx].sets[sIdx].reps = Math.max(0, parseInt(val) || 0);
  persist();
}

function toggleSetDone(eIdx, sIdx) {
  activeWorkout.exercises[eIdx].sets[sIdx].done = !activeWorkout.exercises[eIdx].sets[sIdx].done;
  persist();
  renderLiveExercises();
}

function addSet(eIdx) {
  const sets = activeWorkout.exercises[eIdx].sets;
  const lastReps = sets.length ? sets[sets.length - 1].reps : 8;
  sets.push({ reps: lastReps, done: false });
  persist();
  renderLiveExercises();
}

function removeLastSet(eIdx) {
  if (activeWorkout.exercises[eIdx].sets.length > 1) {
    activeWorkout.exercises[eIdx].sets.pop();
    persist();
    renderLiveExercises();
  }
}

function addExerciseToLive() {
  const name = $('new-ex-name').value.trim();
  const kg = parseFloat($('new-ex-kg').value) || 0;
  const useBw = $('new-ex-use-bw').checked;
  if (!name) return;
  activeWorkout.exercises.push({
    name,
    useBw,
    kg,
    sets: [{ reps: 8, done: false }, { reps: 8, done: false }, { reps: 8, done: false }]
  });
  $('new-ex-name').value = '';
  $('new-ex-kg').value = '';
  persist();
  renderLiveExercises();
}

function removeLiveEx(eIdx) {
  activeWorkout.exercises.splice(eIdx, 1);
  persist();
  renderLiveExercises();
}



function startClock() {
  clearInterval(timerInterval);
  timerInterval = setInterval(() => {
    if (!activeWorkout) return;
    const sec = Math.floor((Date.now() - activeWorkout.startedAt) / 1000);
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    $('live-timer').textContent = `${m}:${s}`;
    if ($('pinned-workout-clock')) $('pinned-workout-clock').textContent = `${m}:${s}`;
    updatePulseView();
  }, 1000);
}

function cancelWorkout() {
  if (!confirm('Workout abbrechen und verwerfen?')) return;
  activeWorkout = null;
  clearInterval(timerInterval);
  updatePinnedEmomBar();
  persist();
  renderWorkoutTab();
}

function finishWorkout() {
  const durationMin = Math.max(1, Math.round((Date.now() - activeWorkout.startedAt) / 60000));
  const bw = Number(state.cfg.weight) || 80;
  let totalVol = 0;
  let bwVol = 0;
  let extraVol = 0;
  let prs = 0;

  const cleaned = activeWorkout.exercises.map(ex => {
    const validSets = ex.sets.filter(s => s.done && positive(s.reps));
    const useBw = ex.useBw !== false;
    const effBw = useBw ? bw : 0;
    let maxReps = 0;

    validSets.forEach(s => {
      const r = Number(s.reps) || 0;
      const xKg = Number(ex.kg) || 0;
      if (!timed(ex)) {
        bwVol += effBw * r;
        extraVol += xKg * r;
        totalVol += (effBw + xKg) * r;
      }
      if (r > maxReps) maxReps = r;
    });

    const score = timed(ex) ? maxReps : Number(ex.kg) * 100 + maxReps;
    const prevBest = state.history.reduce((m, h) => {
      const f = h.exercises.find(e => e.name.toLowerCase() === ex.name.toLowerCase());
      return f && f.bestScore > m ? f.bestScore : m;
    }, 0);
    if (!timed(ex) && score > prevBest && prevBest > 0) prs++;

    return {
      name: ex.name,
      unit: ex.unit || 'reps',
      useBw,
      bwKg: effBw,
      kg: ex.kg,
      reps: maxReps,
      sets: validSets.map(s => ({ bwKg: effBw, kg: ex.kg, reps: s.reps })),
      bestText: timed(ex) ? maxReps + ' Sek.' : validSets.length ? `${useBw ? effBw + ' BW ' : ''}+${ex.kg} kg × ${maxReps}` : '—',
      bestScore: score
    };
  }).filter(e => e.sets.length > 0);

  if (!cleaned.length) return alert('Bitte mindestens 1 Satz abhaken.');

  const hr = getHrStats();
  const avgHr = hr.seconds ? Math.round(hr.weightedHr / hr.seconds) : null;
  const burnedKcal = hr.seconds ? Math.round(hr.kcal) : null;

  const workoutId = newId();
  const k = todayKey();
  if (burnedKcal !== null) {
  if (!state.burned[k]) state.burned[k] = [];
  state.burned[k].unshift({
    id: newId(),
    workoutId,
    label: `Workout: ${activeWorkout.name} (${durationMin}m)`,
    kcal: burnedKcal
  });
  }

  state.history.unshift({
    id: workoutId,
    name: activeWorkout.name,
    isEmom: activeWorkout.isEmom,
    dateISO: new Date().toISOString(),
    durationMin,
    bwVol: Math.round(bwVol),
    extraVol: Math.round(extraVol),
    totalVol: Math.round(totalVol),
    burnedKcal,
    hrSeconds: Math.round(hr.seconds),
    avgHr,
    prs,
    exercises: cleaned
  });

  activeWorkout = null;
  clearInterval(timerInterval);
  updatePinnedEmomBar();
  persist();
  switchTab('history');
}

// ÜBERSICHT: DELTA SEIT LETZTEM TRAINING + LANGZEIT-DIAGRAMM
function setChartMetric(metric) {
  chartMetric = metric;
  renderHistoryChart();
}

function setChartRange(range) {
  chartRange = range;
  renderHistoryChart();
}

function renderDeltaCard() {
  const card = $('delta-card');
  if (state.history.length < 2) {
    card.classList.add('hidden');
    return;
  }
  card.classList.remove('hidden');

  const latest = state.history[0];
  // Suche das vorherige Training mit gleichem Namen, sonst das unmittelbar vorherige
  const prev = state.history.slice(1).find(w => w.name.toLowerCase() === latest.name.toLowerCase()) || state.history[1];

  $('delta-workout-name').textContent = `${latest.name} vs. ${new Date(prev.dateISO).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}`;

  const dExtra = Number(latest.extraVol || 0) - Number(prev.extraVol || 0);
  const dTotal = (latest.totalVol || 0) - (prev.totalVol || 0);
  const dDur = (latest.durationMin || 0) - (prev.durationMin || 0);

  const fmt = (val, unit) => {
    const sign = val > 0 ? '+' : '';
    const cls = val > 0 ? 'delta-pos' : val < 0 ? 'delta-neg' : '';
    return `<span class="${cls}">${sign}${val}${unit}</span>`;
  };

  $('delta-grid').innerHTML = `
    <div class="stat-box"><div class="stat-val">${fmt(dExtra, ' kg')}</div><div class="stat-lbl">Zusatzgewicht-Vol.</div></div>
    <div class="stat-box"><div class="stat-val">${fmt(dTotal, ' kg')}</div><div class="stat-lbl">Gesamt-Volumen</div></div>
    <div class="stat-box"><div class="stat-val">${fmt(dDur, 'm')}</div><div class="stat-lbl">Dauer</div></div>
  `;

  $('delta-ex-list').innerHTML = latest.exercises.map(ex => {
    const prevEx = prev.exercises.find(e => e.name.toLowerCase() === ex.name.toLowerCase());
    if (!prevEx || timed(ex) !== timed(prevEx)) return `<div class="hist-line"><span>${escapeHTML(ex.name)}</span><span style="color:var(--accent);">Neu</span></div>`;
    const kgDiff = Number(ex.kg) - Number(prevEx.kg);
    const repsDiff = ex.sets.reduce((a, s) => a + Number(s.reps), 0) - prevEx.sets.reduce((a, s) => a + Number(s.reps), 0);
    return `
      <div class="hist-line">
        <span>${escapeHTML(ex.name)}</span>
        <span>${fmt(kgDiff, ' kg')} · ${fmt(repsDiff, timed(ex) ? ' Sek.' : ' Wdhl.')}</span>
      </div>
    `;
  }).join('');
}

function renderHistoryChart() {
  const box = $('history-chart-card');
  if (!state.history.length) {
    box.classList.add('hidden');
    return;
  }
  box.classList.remove('hidden');

  let items = [];
  if (chartRange === 'weeks') {
    const byWeek = {};
    state.history.forEach(w => {
      const d = new Date(w.dateISO);
      const weekStart = weekKey(d);
      if (!byWeek[weekStart]) byWeek[weekStart] = { label: weekStart, extraVol: 0, totalVol: 0, burnedKcal: null, durationMin: 0 };
      byWeek[weekStart].extraVol += Number(w.extraVol || 0);
      byWeek[weekStart].totalVol += Number(w.totalVol || 0);
      if (w.burnedKcal != null) byWeek[weekStart].burnedKcal = (byWeek[weekStart].burnedKcal ?? 0) + Number(w.burnedKcal);
      byWeek[weekStart].durationMin += Number(w.durationMin || 0);
    });
    items = Object.entries(byWeek).sort(([a],[b]) => b.localeCompare(a)).slice(0, 8).reverse().map(([key,v]) => ({...v, label: key.slice(5)}));
  } else {
    items = state.history.slice(0, 10).reverse().map(w => ({
      id: w.id,
      label: new Date(w.dateISO).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }),
      extraVol: Number(w.extraVol || 0),
      totalVol: Number(w.totalVol || 0),
      burnedKcal: w.burnedKcal == null ? null : Number(w.burnedKcal),
      durationMin: Number(w.durationMin || 0)
    }));
  }

  const values = items.map(x => x[chartMetric]).filter(v => Number.isFinite(v));
  const maxVal = Math.max(...values, 1);
  const avgVal = values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : '–';

  const labels = {
    extraVol: 'Zusatzgewicht-Vol. (kg)',
    totalVol: 'Gesamt-Volumen BW+Zusatz (kg)',
    burnedKcal: 'Verbrauch (kcal)',
    durationMin: 'Dauer (Min)'
  };
  $('chart-metric-lbl').textContent = labels[chartMetric];
  $('chart-avg-info').textContent = `Durchschnitt (${chartRange === 'weeks' ? 'pro Woche' : 'letzte ' + items.length}): ${avgVal}`;

  $('chart-bars').innerHTML = items.map(item => {
    const val = item[chartMetric];
    const pct = val == null ? 0 : Math.max(6, Math.round((val / maxVal) * 100));
    const clickAttr = item.id ? `onclick="openWorkoutDetail(${state.history.findIndex(x => x.id === item.id)})"` : '';
    return `
      <div class="bar-col" ${clickAttr}>
        <div class="bar-val">${val ?? "–"}</div>
        <div class="bar-fill" style="height:${pct}%;${val == null ? 'visibility:hidden;' : ''}"></div>
        <div class="bar-lbl">${item.label}</div>
      </div>
    `;
  }).join('');
}

function renderHistory() {
  $('hist-count').textContent = `${state.history.length} Workouts`;
  renderDeltaCard();
  renderHistoryChart();

  if (!state.history.length) {
    $('history-list').innerHTML = `<div class="card" style="color:var(--muted);">Noch keine Workouts gespeichert.</div>`;
    return;
  }

  $('history-list').innerHTML = state.history.map((w, idx) => {
    const d = new Date(w.dateISO);
    const dateStr = d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: 'short' })
      + ' · ' + d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

    return `
      <div class="card clickable" onclick="openWorkoutDetail(${idx})">
        <div class="row" style="justify-content:space-between;">
          <div>
            <strong style="font-size:1.05rem;">${escapeHTML(w.name)}</strong>
            <div style="font-size:0.8rem;color:var(--muted);margin-bottom:8px;">${dateStr}</div>
          </div>
          <span style="font-size:0.8rem;color:var(--accent);font-weight:600;">Details</span>
        </div>
        ${w.exercises.map(ex => `
          <div class="hist-line">
            <span>${ex.sets.length} × ${escapeHTML(ex.name)}</span>
            <span style="color:var(--muted);">${escapeHTML(ex.bestText)}</span>
          </div>
        `).join('')}
        <div class="hist-meta">
          <span>${escapeHTML(w.durationMin)}m</span>
          <span>${escapeHTML(w.extraVol || 0)} kg Zusatz</span>
          <span>${escapeHTML(w.totalVol)} kg Gesamt</span>
          ${w.burnedKcal != null ? `<span>${escapeHTML(w.burnedKcal)} kcal${w.hrSeconds != null ? ' (Puls)' : ' (Schätzung)'}</span>` : ''}
          ${w.avgHr ? `<span>Puls ${escapeHTML(w.avgHr)} bpm</span>` : ''}
        </div>
      </div>
    `;
  }).join('');
}

function openWorkoutDetail(idx) {
  const w = state.history[idx];
  if (!w) return;
  const d = new Date(w.dateISO);
  const dateStr = d.toLocaleDateString('de-DE', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' })
    + ' um ' + d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

  $('detail-title').textContent = w.name;
  $('detail-date').textContent = dateStr;
  $('detail-stats').innerHTML = `
    <div class="stat-box"><div class="stat-val">${escapeHTML(w.extraVol || 0)} kg</div><div class="stat-lbl">Zusatzgewicht</div></div>
    <div class="stat-box"><div class="stat-val">${escapeHTML(w.bwVol || 0)} kg</div><div class="stat-lbl">Eigengewicht</div></div>
    ${w.burnedKcal != null ? `<div class="stat-box"><div class="stat-val">${escapeHTML(w.burnedKcal)} kcal</div><div class="stat-lbl">${w.hrSeconds != null ? 'Aktiv · ' + Math.round(w.hrSeconds/60*10)/10 + ' Min Puls' : 'Frühere Schätzung'}</div></div>` : ''}
  `;

  $('detail-exercises').innerHTML = w.exercises.map(ex => `
    <div class="card" style="background:var(--surface-2);padding:10px 12px;">
      <div style="font-weight:700;color:var(--accent);margin-bottom:6px;">
        ${escapeHTML(ex.name)} (${ex.useBw !== false ? escapeHTML(ex.bwKg || state.cfg.weight) + ' kg BW + ' : ''}${escapeHTML(ex.kg)} kg Zusatz)
      </div>
      ${ex.sets.map((s, sIdx) => `
        <div class="hist-line" style="font-size:0.88rem;">
          <span style="color:var(--muted);">Set ${sIdx + 1}</span>
          <span>${s.bwKg ? escapeHTML(s.bwKg) + ' + ' : '+'}${escapeHTML(s.kg ?? ex.kg)} kg × ${escapeHTML(s.reps)} ${unitLabel(ex)}</span>
        </div>
      `).join('')}
    </div>
  `).join('');

  $('detail-save-tpl-btn').onclick = () => { saveHistoryAsTemplate(idx); closeWorkoutDetail(); };
  $('detail-delete-btn').onclick = () => { deleteHistoryItem(idx); };
  $('detail-modal').classList.remove('hidden');
}

function closeWorkoutDetail() { $('detail-modal').classList.add('hidden'); }

function deleteHistoryItem(idx) {
  if (!confirm('Dieses Training wirklich aus dem Verlauf löschen?')) return;
  const w = state.history[idx];
  // New records are linked by ID. Legacy records can be linked only when a unique
  // exact label/calorie match is close to the saved workout time.
  const legacy = Object.values(state.burned).flat().filter(b => w.burnedKcal != null && !b.workoutId &&
    b.label === `Workout: ${w.name} (${w.durationMin}m)` && Number(b.kcal) === Number(w.burnedKcal) &&
    Math.abs(Number(b.id) - Date.parse(w.dateISO)) < 1000);
  for (const k of Object.keys(state.burned)) {
    state.burned[k] = state.burned[k].filter(b => b.workoutId !== w.id && !(legacy.length === 1 && b === legacy[0]));
  }
  state.history.splice(idx, 1);
  persist();
  closeWorkoutDetail();
  renderHistory();
}

function saveHistoryAsTemplate(idx) {
  const w = state.history[idx];
  state.templates.unshift({
    id: 'tpl_' + Date.now(),
    name: w.name,
    isEmom: !!w.isEmom,
    exercises: w.exercises.map(ex => ({
      name: ex.name,
      useBw: ex.useBw !== false,
      unit: ex.unit || 'reps',
      kg: ex.kg,
      setsCount: ex.sets.length,
      reps: ex.reps || 8
    }))
  });
  persist();
  alert(`"${w.name}" als Vorlage gespeichert.`);
}

// CALISTHENICS SKILL-PROGRESSION
const CALI_SKILLS = {
  handstand: {
    title: 'Handstand',
    stages: [
      { id: 'hs1', name: 'Stufe 1: Wall Plank', sets: 3, reps: 30, target: '3 × 30 Sek. · Core fest, Schultern rausdrücken' },
      { id: 'hs2', name: 'Stufe 2: Chest-to-Wall Hold', sets: 3, reps: 30, target: '3 × 30 Sek. · Nase & Zehen an der Wand, kein Hohlkreuz' },
      { id: 'hs3', name: 'Stufe 3: Wall Toe Pulls', sets: 3, reps: 8, target: '3 × 8 Wdh. · Über Fingerdruck sanft von der Wand lösen' },
      { id: 'hs4', name: 'Stufe 4: Freestanding Hold', sets: 5, reps: 15, target: '5 × 15 Sek. · Freie Balance über Handballen/Finger' }
    ]
  },
  muscleup: {
    title: 'Muscle-Up',
    stages: [
      { id: 'mu1', name: 'Stufe 1: Explosive Pull-Ups', sets: 4, reps: 6, target: '4 × 6 Wdh. · Stange bis unter die Brust ziehen' },
      { id: 'mu2', name: 'Stufe 2: Straight Bar Dips', sets: 4, reps: 10, target: '4 × 10 Wdh. · Tiefe Dips an der Klimmzugstange' },
      { id: 'mu3', name: 'Stufe 3: Banded / Jumping Transition', sets: 4, reps: 5, target: '4 × 5 Wdh. · Schnelles Umgreifen über die Stange' },
      { id: 'mu4', name: 'Stufe 4: Strict Bar Muscle-Up', sets: 3, reps: 2, target: '3 × 2 Wdh. · Sauberer Zug ohne Kipping' }
    ]
  },
  frontlever: {
    title: 'Front Lever',
    stages: [
      { id: 'fl1', name: 'Stufe 1: Tuck Front Lever', sets: 4, reps: 15, target: '4 × 15 Sek. · Knie eng zur Brust, Arme gestreckt' },
      { id: 'fl2', name: 'Stufe 2: Advanced Tuck', sets: 4, reps: 15, target: '4 × 15 Sek. · Rücken parallel zum Boden' },
      { id: 'fl3', name: 'Stufe 3: Single-Leg Lever', sets: 4, reps: 12, target: '4 × 12 Sek. · Ein Bein gestreckt, Seite wechseln' },
      { id: 'fl4', name: 'Stufe 4: Straddle Front Lever', sets: 4, reps: 10, target: '4 × 10 Sek. · Beine weit gegrätscht halten' }
    ]
  },
  planche: {
    title: 'Planche',
    stages: [
      { id: 'pl1', name: 'Stufe 1: Planche Lean', sets: 4, reps: 20, target: '4 × 20 Sek. · Schultern weit vor Handgelenke lehnen' },
      { id: 'pl2', name: 'Stufe 2: Frog Stand / Crow', sets: 4, reps: 25, target: '4 × 25 Sek. · Balance auf den Händen halten' },
      { id: 'pl3', name: 'Stufe 3: Tuck Planche', sets: 4, reps: 15, target: '4 × 15 Sek. · Knie schweben frei, gestreckte Arme' },
      { id: 'pl4', name: 'Stufe 4: Advanced Tuck Planche', sets: 4, reps: 12, target: '4 × 12 Sek. · Hüfte nach hinten öffnen' }
    ]
  }
};

let activeCaliSkill = 'handstand';

function renderCalisthenics() {
  $('cali-skill-tabs').innerHTML = Object.entries(CALI_SKILLS).map(([key, val]) =>
    `<button class="pill-btn ${key === activeCaliSkill ? 'active' : ''}" onclick="activeCaliSkill='${key}';renderCalisthenics()">${val.title}</button>`
  ).join('');

  $('cali-stage-list').innerHTML = CALI_SKILLS[activeCaliSkill].stages.map(st => {
    const done = !!state.caliDone[st.id];
    return `
      <div class="stage-card ${done ? 'done' : ''}">
        <div>
          <strong>${st.name}</strong>
          <div class="stage-meta">${st.target}</div>
        </div>
        <button class="pill-btn ${done ? 'active' : ''}" onclick="state.caliDone['${st.id}']=!state.caliDone['${st.id}'];persist();renderCalisthenics()">
          ${done ? 'Gemeistert' : 'Offen'}
        </button>
      </div>
    `;
  }).join('');
}

function startCaliSession() {
  if (!canStartWorkout()) return;
  previousSample = null;
  const skill = CALI_SKILLS[activeCaliSkill];
  const nextStage = skill.stages.find(s => !state.caliDone[s.id]) || skill.stages[skill.stages.length - 1];
  activeWorkout = {
    name: `Calisthenics: ${skill.title}`,
    isEmom: false,
    startedAt: Date.now(),
    exercises: [{
      name: nextStage.name,
      unit: nextStage.target.includes('Sek.') ? 'seconds' : 'reps',
      useBw: true,
      kg: 0,
      sets: Array.from({ length: nextStage.sets }, () => ({ reps: nextStage.reps, done: false }))
    }]
  };
  persist();
  switchTab('workout');
}

function getTodayFoods() {
  const k = todayKey();
  if (!state.cals[k]) state.cals[k] = [];
  return state.cals[k];
}

function getTodayBurned() {
  const k = todayKey();
  if (!state.burned[k]) state.burned[k] = [];
  return state.burned[k];
}

function loadSettingsUI() {
  $('cfg-gender').value = state.cfg.gender || 'm';
  $('cfg-age').value = state.cfg.age || 28;
  $('cfg-height').value = state.cfg.height || 180;
  $('cfg-weight').value = state.cfg.weight || 80;
}

function saveSettings() {
  const cfg = {...state.cfg};
  cfg.gender = $('cfg-gender').value;
  cfg.age = parseInt($('cfg-age').value) || 28;
  cfg.height = parseInt($('cfg-height').value) || 180;
  cfg.weight = parseFloat($('cfg-weight').value) || 80;
  try { state.cfg = normalizeCfg(cfg); } catch { return alert('Bitte gültige Körperdaten und Einstellungen eingeben.'); }
  persist();
  loadSettingsUI();
  alert('Einstellungen gespeichert.');
}

function exportBackup(recovery = false) {
  const snapshot = recovery ? localStorage.getItem('sf_pre_import_backup') : JSON.stringify({...state, activeWorkout}, null, 2);
  if (!snapshot) return alert('Keine Wiederherstellungskopie vorhanden.');
  const blob = new Blob([snapshot], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `feelgood-${recovery ? 'wiederherstellung' : 'backup'}-${todayKey()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

function validateBackup(raw) {
  if (!isObject(raw) || !templatesValid(raw.templates) || !historyValid(raw.history) ||
      !dayMapValid(raw.cals, 'item') || !dayMapValid(raw.burned, 'label') || !cfgValid(raw.cfg) ||
      (raw.caliDone !== undefined && !isObject(raw.caliDone)) ||
      (raw.kneeDone !== undefined && !isObject(raw.kneeDone)) ||
      !liveValid(raw.activeWorkout ?? null)) throw new Error('Ungültige Backup-Struktur');
  if (raw.habits !== undefined && !validHabits(raw.habits)) throw new Error('Ungültige Routinen');
  return {...raw, habits: raw.habits ?? state.habits, cfg: normalizeCfg(raw.cfg), caliDone: raw.caliDone ?? {}, kneeDone: raw.kneeDone ?? {}};
}
function importBackup() {
  const raw = prompt('JSON-Backup hier einfügen:');
  if (!raw) return;
  try {
    const incoming = validateBackup(JSON.parse(raw));
    if (!confirm('Aktuelle Daten durch Backup ersetzen? Eine lokale Wiederherstellungskopie wird gespeichert.')) return;
    localStorage.setItem('sf_pre_import_backup', JSON.stringify({...state, activeWorkout}));
    const {activeWorkout: restored = null, ...rest} = incoming;
    state = rest;
    activeWorkout = restored;
    persist();
    location.reload();
  } catch (e) {
    alert('Backup konnte nicht importiert werden. Bitte Struktur und freien Speicher prüfen.');
  }
}

// Appearance is device-specific and independent of profile and backup changes.
const designColors = {studio:'#f7f5eb',sport:'#101518',swiss:'#ffffff'};
function applyDesign(mode) {
  const selected = Object.hasOwn(designColors, mode) ? mode : 'studio';
  document.documentElement.dataset.design = selected;
  $('theme-color').content = designColors[selected];
  for (const key of Object.keys(designColors)) $('design-' + key).checked = key === selected;
}
function setDesign(mode) {
  if (!Object.hasOwn(designColors, mode)) return;
  const previous = document.documentElement.dataset.design;
  try { localStorage.setItem('sf_design', mode); }
  catch {
    applyDesign(previous);
    alert('Design konnte nicht gespeichert werden. Bitte Gerätespeicher prüfen.');
    return;
  }
  applyDesign(mode);
}

// INIT
applyDesign(localStorage.getItem('sf_design'));
if (activeWorkout) {
  const knownTimed = new Set([
    'Wall Sit / Spanish Squat (Isometrie)', 'Single-Leg Calf Raise Hold (Isometrie)', 'Copenhagen Plank (Isometrie)',
    ...Object.values(CALI_SKILLS).flatMap(skill => skill.stages.filter(st => st.target.includes('Sek.')).map(st => st.name)),
  ]);
  activeWorkout.exercises.forEach(ex => { if (!ex.unit && knownTimed.has(ex.name)) ex.unit = 'seconds'; });
}
if (migrationWarnings.length) alert('Einige lokale Daten konnten nicht gelesen werden. Originale wurden unter sf_recovery_* gesichert: ' + migrationWarnings.join(', '));
updatePinnedEmomBar();
if (activeWorkout) switchTab('workout');
else switchTab('habits');

// Follow local midnight when today was selected, keeping past dates open for edits.
function refreshDay() {
  if (lastToday !== todayKey()) renderHabits();
}
document.addEventListener?.('visibilitychange', refreshDay);
setInterval(refreshDay, 30000);
