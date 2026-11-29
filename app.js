const APP_VERSION = 'v6.0';
const GITHUB_REPO = 'leongrx/FeelGood';

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js?v=' + Date.now()).catch(() => {});
}

const $ = id => document.getElementById(id);
const todayKey = () => new Date().toISOString().slice(0, 10);

const ACCENT_MAP = {
  '#00e5ff': 'rgba(0, 229, 255, 0.14)',
  '#ef4444': 'rgba(239, 68, 68, 0.15)',
  '#f59e0b': 'rgba(245, 158, 11, 0.15)',
  '#10b981': 'rgba(16, 185, 129, 0.15)',
  '#a855f7': 'rgba(168, 85, 247, 0.15)'
};

let state = {
  templates: JSON.parse(localStorage.getItem('sf_tpls') || 'null') || [
    {
      id: 'tpl_emom',
      name: 'EMOM',
      isEmom: true,
      exercises: [
        { name: 'Pull Up', useBw: true, kg: 20, setsCount: 5, reps: 5 },
        { name: 'Chest Dip', useBw: true, kg: 20, setsCount: 5, reps: 8 }
      ]
    }
  ],
  history: JSON.parse(localStorage.getItem('sf_hist') || '[]'),
  cals: JSON.parse(localStorage.getItem('sf_cals') || '{}'),
  burned: JSON.parse(localStorage.getItem('sf_burn') || '{}'),
  caliDone: JSON.parse(localStorage.getItem('sf_cali') || '{}'),
  kneeDone: JSON.parse(localStorage.getItem('sf_knee') || '{}'),
  cfg: JSON.parse(localStorage.getItem('sf_cfg') || 'null') || {
    accent: '#00e5ff',
    gender: 'm',
    age: 28,
    height: 180,
    weight: 80,
    activity: 1.55,
    goalOverride: 0
  }
};

let activeWorkout = JSON.parse(localStorage.getItem('sf_live') || 'null');
let editingTplIdx = null;
let timerInterval = null;
let emomCycle = 60;
let emomSeconds = 60;
let emomInterval = null;
let chartMetric = 'extraVol';
let chartRange = '10';
let liveHrSamples = [];
let currentHr = 0;

if (!localStorage.getItem('sf_last_sync')) {
  localStorage.setItem('sf_last_sync', new Date().toISOString());
}

async function pullLatestFromGitHub() {
  const btn = $('pull-btn');
  if (btn) btn.textContent = 'Lädt...';
  localStorage.setItem('sf_last_sync', new Date().toISOString());
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys.map(k => caches.delete(k)));
    }
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map(r => r.unregister()));
    }
  } catch (e) {}
  window.location.replace(window.location.origin + window.location.pathname + '?pull=' + Date.now());
}

async function fetchGitHubStatus() {
  const el = $('gh-status');
  if (!el) return;
  const syncISO = localStorage.getItem('sf_last_sync');
  const syncStr = syncISO
    ? new Date(syncISO).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '—';
  try {
    const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/commits/main?_=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) throw new Error();
    const data = await res.json();
    const sha = data.sha.slice(0, 7);
    const commitTime = new Date(data.commit.author.date).toLocaleString('de-DE', {
      day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
    });
    el.innerHTML = `App <b>${APP_VERSION}</b> · App-Sync: <b>${syncStr} Uhr</b><br>GitHub-Commit: #${sha} (${commitTime})`;
  } catch (e) {
    el.innerHTML = `App <b>${APP_VERSION}</b> · App-Sync: <b>${syncStr} Uhr</b>`;
  }
}

function openGitHubRepo(subpath = '') {
  window.open(`https://github.com/${GITHUB_REPO}${subpath}`, '_blank');
}

function applyAccent(hex) {
  const color = ACCENT_MAP[hex] ? hex : '#00e5ff';
  document.documentElement.style.setProperty('--accent', color);
  document.documentElement.style.setProperty('--accent-soft', ACCENT_MAP[color]);
  document.querySelectorAll('.swatch').forEach(el => {
    el.classList.toggle('active', el.dataset.color === color);
  });
}

function persist() {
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

function calcDailyTarget() {
  if (Number(state.cfg.goalOverride) > 0) return Number(state.cfg.goalOverride);
  const w = Number(state.cfg.weight) || 80;
  const h = Number(state.cfg.height) || 180;
  const a = Number(state.cfg.age) || 28;
  const s = state.cfg.gender === 'f' ? -161 : 5;
  const bmr = 10 * w + 6.25 * h - 5 * a + s;
  return Math.round(bmr * (Number(state.cfg.activity) || 1.55));
}

// REALISTISCHE KALORIENBERECHNUNG (inkl. Satzpausen + optional Garmin Live-HR)
function calcWorkoutCalories(durationMin, extraMovedKg, isEmom, avgHr = 0) {
  const bw = Number(state.cfg.weight) || 80;
  const age = Number(state.cfg.age) || 28;
  const mins = Math.max(durationMin, 1);

  // Wenn Garmin Live-Herzfrequenz aktiv ist -> Keytel-Formel (brutto minus Ruheumsatz)
  if (avgHr >= 90) {
    const netPerMin = state.cfg.gender === 'f'
      ? ((-20.4022 + 0.4472 * avgHr - 0.1263 * bw + 0.074 * age) / 4.184) - 0.9
      : ((-55.0969 + 0.6309 * avgHr + 0.1988 * bw + 0.2017 * age) / 4.184) - 1.1;
    return Math.max(10, Math.round(Math.max(2.5, netPerMin) * mins));
  }

  // Netto-MET für Krafttraining / Calisthenics (Ruhe-MET 1.0 bereits abgezogen)
  const netMet = isEmom ? 4.3 : 3.2;
  const baseBurn = netMet * bw * (mins / 60);
  // Moderater Zuschlag nur für bewegtes Zusatzgewicht (nicht auf das gesamte Körpergewicht)
  const extraLoadBonus = (extraMovedKg / 1000) * 4.5;
  return Math.round(baseBurn + extraLoadBonus);
}

// GARMIN FORERUNNER 165 (Web Bluetooth Live-HR + CSV/TCX Datei-Import)
async function connectGarminHR() {
  if (!navigator.bluetooth) {
    return alert('Web-Bluetooth wird in diesem Browser nicht unterstützt. Nutze Chrome auf Android.');
  }
  try {
    const device = await navigator.bluetooth.requestDevice({
      filters: [{ services: ['heart_rate'] }]
    });
    const server = await device.gatt.connect();
    const service = await server.getPrimaryService('heart_rate');
    const char = await service.getCharacteristic('heart_rate_measurement');
    await char.startNotifications();

    char.addEventListener('characteristicvaluechanged', e => {
      const val = e.target.value;
      const flags = val.getUint8(0);
      const hr = (flags & 0x01) ? val.getUint16(1, true) : val.getUint8(1);
      if (hr > 35 && hr < 230) {
        currentHr = hr;
        liveHrSamples.push(hr);
        const liveEl = $('pinned-hr-live');
        if (liveEl) {
          liveEl.classList.remove('hidden');
          liveEl.textContent = `♥ ${hr}`;
        }
        const stEl = $('garmin-status');
        if (stEl) stEl.innerHTML = `Verbunden mit <b>${device.name || 'Garmin Forerunner'}</b> · Live-Puls: <b style="color:#ef4444;">${hr} bpm</b>`;
      }
    });

    $('garmin-ble-btn').textContent = '⌚ OK';
    alert('Garmin Herzfrequenz verbunden! Kalorien werden jetzt über deinen Live-Puls berechnet.');
  } catch (err) {
    if (err.name !== 'NotFoundError') {
      alert('Verbindung fehlgeschlagen. Auf der Forerunner 165 unter Sensoren > Herzfrequenz > "Herzfrequenz senden" aktivieren.');
    }
  }
}

function importGarminFile(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = e => {
    const text = e.target.result;
    let importedCount = 0;

    if (file.name.toLowerCase().endsWith('.tcx')) {
      const calMatch = text.match(/<Calories>(\d+)<\/Calories>/gi);
      const sportMatch = text.match(/Sport="([^"]+)"/i);
      if (calMatch) {
        const totalKcal = calMatch.reduce((sum, tag) => sum + parseInt(tag.replace(/\D/g, '')), 0);
        if (totalKcal > 0) {
          getTodayBurned().unshift({
            id: Date.now(),
            label: `Garmin: ${sportMatch ? sportMatch[1] : 'Aktivität'}`,
            kcal: totalKcal
          });
          importedCount = 1;
        }
      }
    } else {
      // Garmin Connect CSV Export
      const lines = text.split(/\r?\n/).filter(Boolean);
      const header = lines[0].toLowerCase().split(',');
      const calIdx = header.findIndex(h => h.includes('kalorien') || h.includes('calories'));
      const titleIdx = header.findIndex(h => h.includes('titel') || h.includes('title') || h.includes('aktivitätstyp'));
      if (calIdx !== -1 && lines[1]) {
        const cols = lines[1].split(',');
        const kcal = parseInt((cols[calIdx] || '').replace(/\D/g, '')) || 0;
        const title = titleIdx !== -1 ? cols[titleIdx].replace(/"/g, '') : 'Garmin Training';
        if (kcal > 0) {
          getTodayBurned().unshift({ id: Date.now(), label: `Garmin: ${title}`, kcal });
          importedCount = 1;
        }
      }
    }

    if (importedCount > 0) {
      persist();
      renderCalories();
      alert('Garmin-Aktivität erfolgreich in deine Tageskalorien übernommen!');
    } else {
      alert('Konnte keine Kalorienwerte in der Garmin-Datei finden.');
    }
  };
  reader.readAsText(file);
}

// NAVIGATION
function switchTab(tab) {
  ['history', 'workout', 'calisthenics', 'knee', 'calories', 'setup'].forEach(t => {
    $('view-' + t).classList.toggle('hidden', t !== tab);
    $('nav-' + t).classList.toggle('active', t === tab);
  });
  updatePinnedEmomBar();
  if (tab === 'history') renderHistory();
  if (tab === 'workout') renderWorkoutTab();
  if (tab === 'calisthenics') renderCalisthenics();
  if (tab === 'knee') renderKneePlan();
  if (tab === 'calories') renderCalories();
  if (tab === 'setup') {
    loadSettingsUI();
    fetchGitHubStatus();
  }
}

// IMMER ANGEPINNTE EMOM-LEISTE
function updatePinnedEmomBar() {
  const bar = $('pinned-emom-bar');
  if (!bar) return;
  if (activeWorkout || emomInterval) {
    bar.classList.remove('hidden');
    $('pinned-emom-clock').textContent = `EMOM ${emomSeconds}s`;
    $('pinned-emom-toggle').textContent = emomInterval ? 'Stopp' : 'Start';
  } else {
    bar.classList.add('hidden');
  }
}

function setEmomCycle(sec) {
  emomCycle = sec;
  emomSeconds = sec;
  updatePinnedEmomBar();
}

function toggleEmomTimer() {
  if (emomInterval) {
    clearInterval(emomInterval);
    emomInterval = null;
    updatePinnedEmomBar();
    return;
  }
  if (activeWorkout) activeWorkout.isEmom = true;
  emomSeconds = emomCycle;
  updatePinnedEmomBar();
  emomInterval = setInterval(() => {
    emomSeconds--;
    if (emomSeconds <= 0) {
      emomSeconds = emomCycle;
      if (navigator.vibrate) navigator.vibrate([220, 100, 220]);
    }
    updatePinnedEmomBar();
  }, 1000);
}

function getPreviousSummary(exName) {
  for (const w of state.history) {
    const ex = w.exercises.find(e => e.name.toLowerCase() === exName.toLowerCase());
    if (ex) return `+${ex.kg} kg × ${ex.reps} (${ex.sets.length} Sets)`;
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
          <strong style="font-size:1.05rem;">${t.name}</strong>
          ${t.isEmom ? `<span class="pill" style="font-size:0.7rem;padding:2px 6px;margin-left:6px;">EMOM</span>` : ''}
        </div>
        <div class="row" style="gap:5px;">
          <button class="btn btn-ghost btn-sm" onclick="editTemplate(${idx})">Edit</button>
          <button class="btn btn-ghost btn-sm" onclick="duplicateTemplate(${idx})">Kopie</button>
          <button class="btn btn-danger btn-sm" onclick="deleteTemplate(${idx})">✕</button>
        </div>
      </div>
      <div style="color:var(--muted);font-size:0.86rem;margin-bottom:10px;">
        ${t.exercises.map(e => `${e.setsCount}× ${e.name} (${e.useBw !== false ? 'BW ' : ''}+${e.kg}kg)`).join(' · ')}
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
  t.exercises.forEach(e => addBuilderRow(e.name, e.kg, e.setsCount, e.reps, e.useBw !== false));
  $('tpl-editor').classList.remove('hidden');
}

function closeTemplateForm() {
  $('tpl-editor').classList.add('hidden');
  editingTplIdx = null;
}

function addBuilderRow(name = '', kg = 0, setsCount = 5, reps = 8, useBw = true) {
  const div = document.createElement('div');
  div.className = 'card';
  div.style.padding = '10px';
  div.style.background = 'var(--surface-2)';
  div.innerHTML = `
    <div class="row" style="margin-bottom:6px;">
      <input class="b-name" placeholder="Übungsname (z.B. Pull Up)" value="${name}">
      <button class="btn btn-danger btn-sm" onclick="this.closest('.card').remove()">✕</button>
    </div>
    <label style="display:flex;align-items:center;gap:6px;font-size:0.82rem;color:var(--muted);margin-bottom:4px;">
      <input type="checkbox" class="b-use-bw" ${useBw ? 'checked' : ''} style="width:auto;"> Eigengewicht (${state.cfg.weight} kg) einbeziehen
    </label>
    <div class="grid-3">
      <div><label class="lbl">+KG Zusatz</label><input class="b-kg" type="number" step="0.5" value="${kg}"></div>
      <div><label class="lbl">Sätze</label><input class="b-sets" type="number" value="${setsCount}"></div>
      <div><label class="lbl">Wdhl.</label><input class="b-reps" type="number" value="${reps}"></div>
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
    kg: parseFloat(r.querySelector('.b-kg').value) || 0,
    setsCount: Math.max(1, parseInt(r.querySelector('.b-sets').value) || 3),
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
  const tpl = state.templates[idx];
  liveHrSamples = [];
  activeWorkout = {
    name: tpl.name,
    isEmom: !!tpl.isEmom,
    startedAt: Date.now(),
    exercises: tpl.exercises.map(ex => ({
      name: ex.name,
      useBw: ex.useBw !== false,
      kg: ex.kg,
      sets: Array.from({ length: ex.setsCount }, () => ({ reps: ex.reps, done: false }))
    }))
  };
  persist();
  renderWorkoutTab();
}

function startEmptyWorkout() {
  liveHrSamples = [];
  activeWorkout = { name: 'Freies Workout', isEmom: false, startedAt: Date.now(), exercises: [] };
  persist();
  renderWorkoutTab();
}

function renderLiveExercises() {
  const bw = Number(state.cfg.weight) || 80;
  const sec = Math.max(60, Math.floor((Date.now() - activeWorkout.startedAt) / 1000));
  $('live-kcal').textContent = `~${calcLiveCalories(sec)} kcal`;
  $('live-kcal-mode').textContent = liveHrSamples.length ? '(Garmin HR)' : '(MET)';

  $('live-exercises').innerHTML = activeWorkout.exercises.map((ex, eIdx) => {
    const useBw = ex.useBw !== false;
    const effectiveBw = useBw ? bw : 0;
    const totalPerRep = effectiveBw + Number(ex.kg || 0);
    return `
      <div class="card">
        <div class="ex-top">
          <div>
            <div class="ex-title">${ex.name}</div>
            <div style="font-size:0.78rem;color:var(--muted);">
              Eigengewicht: <button class="btn btn-ghost btn-sm" style="padding:2px 6px;" onclick="toggleUseBw(${eIdx})">${useBw ? bw + ' kg' : '0 kg (Aus)'}</button>
              · Zusatz: <b>+${ex.kg} kg</b> = <b>${totalPerRep} kg</b>
            </div>
            <div style="font-size:0.75rem;color:var(--muted);margin-top:2px;">Vorher: ${getPreviousSummary(ex.name)}</div>
          </div>
          <div class="uniform-kg-box">
            <span style="font-size:0.75rem;color:var(--muted);">+KG</span>
            <input type="number" step="0.5" value="${ex.kg}" onchange="setUniformWeight(${eIdx}, this.value)">
            <button class="btn btn-danger btn-sm" onclick="removeLiveEx(${eIdx})">✕</button>
          </div>
        </div>

        <div class="set-head">
          <div>SET</div><div>LAST (BW + ZUSATZ)</div><div>WDHL.</div><div>✓</div>
        </div>
        ${ex.sets.map((s, sIdx) => `
          <div class="set-row ${s.done ? 'done' : ''}">
            <div class="set-badge">${sIdx + 1}</div>
            <div style="font-size:0.84rem;color:var(--muted);font-weight:600;">
              ${useBw ? `${bw} + ${ex.kg}` : `+${ex.kg}`} kg
            </div>
            <input class="set-reps" type="number" value="${s.reps}" onchange="updateReps(${eIdx},${sIdx},this.value)">
            <button class="chk" onclick="toggleSetDone(${eIdx},${sIdx})">✓</button>
          </div>
        `).join('')}

        <div class="row" style="margin-top:8px;">
          <button class="btn btn-ghost btn-sm" style="flex:1;" onclick="addSet(${eIdx})">+ Set</button>
          <button class="btn btn-ghost btn-sm" style="flex:1;" onclick="removeLastSet(${eIdx})">- Set</button>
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
  activeWorkout.exercises[eIdx].sets[sIdx].reps = parseInt(val) || 0;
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

function calcLiveCalories(elapsedSec) {
  let extraMoved = 0;
  activeWorkout.exercises.forEach(ex => {
    ex.sets.forEach(s => {
      if (s.done) extraMoved += Number(ex.kg || 0) * Number(s.reps || 0);
    });
  });
  const avgHr = liveHrSamples.length
    ? Math.round(liveHrSamples.reduce((a, b) => a + b, 0) / liveHrSamples.length)
    : 0;
  return calcWorkoutCalories(elapsedSec / 60, extraMoved, activeWorkout.isEmom, avgHr);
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
    $('live-kcal').textContent = `~${calcLiveCalories(sec)} kcal`;
  }, 1000);
}

function cancelWorkout() {
  if (!confirm('Workout abbrechen und verwerfen?')) return;
  activeWorkout = null;
  clearInterval(timerInterval);
  clearInterval(emomInterval);
  emomInterval = null;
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
    const validSets = ex.sets.filter(s => s.done || s.reps > 0);
    const useBw = ex.useBw !== false;
    const effBw = useBw ? bw : 0;
    let maxReps = 0;

    validSets.forEach(s => {
      const r = Number(s.reps) || 0;
      const xKg = Number(ex.kg) || 0;
      bwVol += effBw * r;
      extraVol += xKg * r;
      totalVol += (effBw + xKg) * r;
      if (r > maxReps) maxReps = r;
    });

    const score = Number(ex.kg) * 100 + maxReps;
    const prevBest = state.history.reduce((m, h) => {
      const f = h.exercises.find(e => e.name.toLowerCase() === ex.name.toLowerCase());
      return f && f.bestScore > m ? f.bestScore : m;
    }, 0);
    if (score > prevBest && prevBest > 0) prs++;

    return {
      name: ex.name,
      useBw,
      bwKg: effBw,
      kg: ex.kg,
      reps: maxReps,
      sets: validSets.map(s => ({ bwKg: effBw, kg: ex.kg, reps: s.reps })),
      bestText: validSets.length ? `${useBw ? effBw + ' BW ' : ''}+${ex.kg} kg × ${maxReps}` : '—',
      bestScore: score
    };
  }).filter(e => e.sets.length > 0);

  if (!cleaned.length) return alert('Bitte mindestens 1 Satz abhaken.');

  const avgHr = liveHrSamples.length
    ? Math.round(liveHrSamples.reduce((a, b) => a + b, 0) / liveHrSamples.length)
    : 0;
  const burnedKcal = calcWorkoutCalories(durationMin, extraVol, activeWorkout.isEmom, avgHr);

  const k = todayKey();
  if (!state.burned[k]) state.burned[k] = [];
  state.burned[k].unshift({
    id: Date.now(),
    label: `Workout: ${activeWorkout.name} (${durationMin}m)`,
    kcal: burnedKcal
  });

  state.history.unshift({
    id: Date.now(),
    name: activeWorkout.name,
    isEmom: activeWorkout.isEmom,
    dateISO: new Date().toISOString(),
    durationMin,
    bwVol: Math.round(bwVol),
    extraVol: Math.round(extraVol),
    totalVol: Math.round(totalVol),
    burnedKcal,
    avgHr,
    prs,
    exercises: cleaned
  });

  activeWorkout = null;
  clearInterval(timerInterval);
  clearInterval(emomInterval);
  emomInterval = null;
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

  const dExtra = (latest.extraVol || 0) - (prev.extraVol || 0);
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
    if (!prevEx) return `<div class="hist-line"><span>${ex.name}</span><span style="color:var(--accent);">Neu</span></div>`;
    const kgDiff = Number(ex.kg) - Number(prevEx.kg);
    const repsDiff = ex.sets.reduce((a, s) => a + Number(s.reps), 0) - prevEx.sets.reduce((a, s) => a + Number(s.reps), 0);
    return `
      <div class="hist-line">
        <span>${ex.name}</span>
        <span>${fmt(kgDiff, ' kg')} · ${fmt(repsDiff, ' Wdhl.')}</span>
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
      const weekStart = new Date(d.setDate(d.getDate() - ((d.getDay() + 6) % 7))).toISOString().slice(5, 10);
      if (!byWeek[weekStart]) byWeek[weekStart] = { label: weekStart, extraVol: 0, totalVol: 0, burnedKcal: 0, durationMin: 0 };
      byWeek[weekStart].extraVol += Number(w.extraVol || 0);
      byWeek[weekStart].totalVol += Number(w.totalVol || 0);
      byWeek[weekStart].burnedKcal += Number(w.burnedKcal || 0);
      byWeek[weekStart].durationMin += Number(w.durationMin || 0);
    });
    items = Object.values(byWeek).slice(0, 8).reverse();
  } else {
    items = state.history.slice(0, 10).reverse().map(w => ({
      id: w.id,
      label: new Date(w.dateISO).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }),
      extraVol: Number(w.extraVol || 0),
      totalVol: Number(w.totalVol || 0),
      burnedKcal: Number(w.burnedKcal || 0),
      durationMin: Number(w.durationMin || 0)
    }));
  }

  const values = items.map(x => x[chartMetric]);
  const maxVal = Math.max(...values, 1);
  const avgVal = Math.round(values.reduce((a, b) => a + b, 0) / values.length);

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
    const pct = Math.max(6, Math.round((val / maxVal) * 100));
    const clickAttr = item.id ? `onclick="openWorkoutDetail(${state.history.findIndex(x => x.id === item.id)})"` : '';
    return `
      <div class="bar-col" ${clickAttr}>
        <div class="bar-val">${val}</div>
        <div class="bar-fill" style="height:${pct}%;"></div>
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
            <strong style="font-size:1.05rem;">${w.name}</strong>
            <div style="font-size:0.8rem;color:var(--muted);margin-bottom:8px;">${dateStr}</div>
          </div>
          <span style="font-size:0.8rem;color:var(--accent);font-weight:600;">Details ›</span>
        </div>
        ${w.exercises.map(ex => `
          <div class="hist-line">
            <span>${ex.sets.length} × ${ex.name}</span>
            <span style="color:var(--muted);">${ex.bestText}</span>
          </div>
        `).join('')}
        <div class="hist-meta">
          <span>🕒 ${w.durationMin}m</span>
          <span>➕ ${w.extraVol || 0} kg Zusatz</span>
          <span>🏋️ ${w.totalVol} kg Gesamt</span>
          <span>🔥 ${w.burnedKcal || 0} kcal</span>
          ${w.avgHr ? `<span>♥ ${w.avgHr} bpm</span>` : ''}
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
    <div class="stat-box"><div class="stat-val">${w.extraVol || 0} kg</div><div class="stat-lbl">Zusatzgewicht</div></div>
    <div class="stat-box"><div class="stat-val">${w.bwVol || 0} kg</div><div class="stat-lbl">Eigengewicht</div></div>
    <div class="stat-box"><div class="stat-val" style="color:var(--accent);">${w.burnedKcal || 0}</div><div class="stat-lbl">Verbrannt</div></div>
  `;

  $('detail-exercises').innerHTML = w.exercises.map(ex => `
    <div class="card" style="background:var(--surface-2);padding:10px 12px;">
      <div style="font-weight:700;color:var(--accent);margin-bottom:6px;">
        ${ex.name} (${ex.useBw !== false ? (ex.bwKg || state.cfg.weight) + ' kg BW + ' : ''}${ex.kg} kg Zusatz)
      </div>
      ${ex.sets.map((s, sIdx) => `
        <div class="hist-line" style="font-size:0.88rem;">
          <span style="color:var(--muted);">Set ${sIdx + 1}</span>
          <span>${s.bwKg ? s.bwKg + ' + ' : '+'}${s.kg ?? ex.kg} kg × ${s.reps} Wdhl.</span>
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
          ${done ? '✓ Gemeistert' : 'Offen'}
        </button>
      </div>
    `;
  }).join('');
}

function startCaliSession() {
  const skill = CALI_SKILLS[activeCaliSkill];
  const nextStage = skill.stages.find(s => !state.caliDone[s.id]) || skill.stages[skill.stages.length - 1];
  activeWorkout = {
    name: `Calisthenics: ${skill.title}`,
    isEmom: false,
    startedAt: Date.now(),
    exercises: [{
      name: nextStage.name,
      useBw: true,
      kg: 0,
      sets: Array.from({ length: nextStage.sets }, () => ({ reps: nextStage.reps, done: false }))
    }]
  };
  persist();
  switchTab('workout');
}

// KNIE & BEINSTABILITÄT + ISOMETRIE-TIMER
const KNEE_EXERCISES = [
  { id: 'kn1', name: 'Wall Sit / Spanish Squat (Isometrie)', sets: 4, reps: 45, target: '4 × 45 Sek. · 70° Kniewinkel, 2 Min. Pause (Sehnen-Entlastung)', iso: 45 },
  { id: 'kn2', name: 'Single-Leg Calf Raise Hold (Isometrie)', sets: 3, reps: 30, target: '3 × 30 Sek. / Seite · Leicht gebeugtes Knie (Soleus)', iso: 30 },
  { id: 'kn3', name: 'Copenhagen Plank (Isometrie)', sets: 3, reps: 25, target: '3 × 25 Sek. / Seite · Adduktoren & Beinachse', iso: 25 },
  { id: 'kn4', name: 'Patrick / Poliquin Step-Downs', sets: 3, reps: 12, target: '3 × 12 Wdh. / Seite · 3 Sek. langsam absenken, Knie über 2. Zeh', iso: 0 },
  { id: 'kn5', name: 'Single-Leg Romanian Deadlift', sets: 3, reps: 10, target: '3 × 10 Wdh. / Seite · Becken parallel, Fußgewölbe aktiv', iso: 0 },
  { id: 'kn6', name: 'Single-Leg Glute Bridge', sets: 3, reps: 12, target: '3 × 12 Wdh. / Seite · 3 Sek. Peak-Hold gegen Valgus', iso: 0 }
];

let isoTarget = 45, isoLeft = 45, isoInterval = null;

function updateIsoDisplay() {
  const el = $('iso-display');
  if (!el) return;
  const m = String(Math.floor(isoLeft / 60)).padStart(2, '0');
  const s = String(isoLeft % 60).padStart(2, '0');
  el.textContent = `${m}:${s}`;
}

function setIsoPreset(sec) {
  clearInterval(isoInterval);
  isoInterval = null;
  isoTarget = sec;
  isoLeft = sec;
  if ($('iso-start-btn')) $('iso-start-btn').textContent = 'Start';
  updateIsoDisplay();
}

function toggleIsoTimer() {
  const btn = $('iso-start-btn');
  if (isoInterval) {
    clearInterval(isoInterval);
    isoInterval = null;
    if (btn) btn.textContent = 'Start';
    return;
  }
  if (btn) btn.textContent = 'Pause';
  isoInterval = setInterval(() => {
    isoLeft--;
    updateIsoDisplay();
    if (isoLeft <= 0) {
      clearInterval(isoInterval);
      isoInterval = null;
      if (navigator.vibrate) navigator.vibrate([250, 100, 250]);
      if (btn) btn.textContent = 'Start';
      isoLeft = isoTarget;
      updateIsoDisplay();
    }
  }, 1000);
}

function resetIsoTimer() { setIsoPreset(isoTarget); }

function renderKneePlan() {
  $('knee-plan-list').innerHTML = KNEE_EXERCISES.map(ex => {
    const done = !!state.kneeDone[ex.id];
    const timerBtn = ex.iso > 0 ? `<button class="pill-btn" onclick="setIsoPreset(${ex.iso})">⏱ ${ex.iso}s</button>` : '';
    return `
      <div class="stage-card ${done ? 'done' : ''}">
        <div>
          <strong>${ex.name}</strong>
          <div class="stage-meta">${ex.target}</div>
        </div>
        <div class="row" style="gap:5px;">
          ${timerBtn}
          <button class="pill-btn ${done ? 'active' : ''}" onclick="state.kneeDone['${ex.id}']=!state.kneeDone['${ex.id}'];persist();renderKneePlan()">
            ${done ? '✓' : 'Check'}
          </button>
        </div>
      </div>
    `;
  }).join('');
}

function startKneeSession() {
  activeWorkout = {
    name: 'Knie & Beinstabilität',
    isEmom: false,
    startedAt: Date.now(),
    exercises: KNEE_EXERCISES.map(ex => ({
      name: ex.name,
      useBw: true,
      kg: 0,
      sets: Array.from({ length: ex.sets }, () => ({ reps: ex.reps, done: false }))
    }))
  };
  persist();
  switchTab('workout');
}

// KALORIEN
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

function addManualFood() {
  const item = $('food-name').value.trim() || 'Mahlzeit';
  const kcal = parseInt($('food-kcal').value) || 0;
  const protein = parseInt($('food-prot').value) || 0;
  if (kcal <= 0) return alert('Bitte Kalorien (kcal) eingeben.');

  getTodayFoods().unshift({ item, kcal, protein });
  $('food-name').value = '';
  $('food-kcal').value = '';
  $('food-prot').value = '';
  persist();
  renderCalories();
}

function addManualBurn() {
  const label = $('burn-label').value.trim() || 'Aktivität / Sport';
  const kcal = parseInt($('burn-kcal').value) || 0;
  if (kcal <= 0) return;
  getTodayBurned().unshift({ id: Date.now(), label, kcal });
  $('burn-label').value = '';
  $('burn-kcal').value = '';
  persist();
  renderCalories();
}

function removeFood(idx) { getTodayFoods().splice(idx, 1); persist(); renderCalories(); }
function removeBurn(idx) { getTodayBurned().splice(idx, 1); persist(); renderCalories(); }

function renderCalories() {
  const foods = getTodayFoods();
  const burns = getTodayBurned();
  const eaten = foods.reduce((a, b) => a + Number(b.kcal || 0), 0);
  const activeBurn = burns.reduce((a, b) => a + Number(b.kcal || 0), 0);
  const prot = foods.reduce((a, b) => a + Number(b.protein || 0), 0);
  const target = calcDailyTarget() + activeBurn;
  const remaining = target - eaten;

  $('cal-eaten').textContent = eaten;
  $('cal-burned').textContent = activeBurn;
  $('cal-rem').textContent = remaining;
  $('cal-rem').style.color = remaining >= 0 ? 'var(--accent)' : 'var(--danger)';
  $('cal-macros').textContent = `Tagesziel inkl. Aktivität: ${target} kcal · Protein gesamt: ${prot}g`;

  $('food-list').innerHTML = foods.map((item, idx) => `
    <div class="card" style="padding:10px 12px;display:flex;justify-content:space-between;align-items:center;">
      <div>
        <strong>${item.item}</strong>
        ${item.protein ? `<div style="font-size:0.8rem;color:var(--muted);">Protein: ${item.protein}g</div>` : ''}
      </div>
      <div class="row">
        <span style="font-weight:700;color:var(--accent);">${item.kcal} kcal</span>
        <button class="btn btn-ghost btn-sm" onclick="removeFood(${idx})">✕</button>
      </div>
    </div>
  `).join('') || `<div class="card" style="color:var(--muted);">Heute noch keine Mahlzeiten eingetragen.</div>`;

  $('burn-list').innerHTML = burns.map((b, idx) => `
    <div class="card" style="padding:10px 12px;display:flex;justify-content:space-between;align-items:center;">
      <span>${b.label}</span>
      <div class="row">
        <span style="font-weight:700;color:var(--accent);">-${b.kcal} kcal</span>
        <button class="btn btn-ghost btn-sm" onclick="removeBurn(${idx})">✕</button>
      </div>
    </div>
  `).join('') || `<div class="card" style="color:var(--muted);">Keine aktiven Kalorien eingetragen.</div>`;
}

// SETUP & BACKUP
function selectAccent(hex) {
  state.cfg.accent = hex;
  applyAccent(hex);
  persist();
}

function loadSettingsUI() {
  $('cfg-gender').value = state.cfg.gender || 'm';
  $('cfg-age').value = state.cfg.age || 28;
  $('cfg-height').value = state.cfg.height || 180;
  $('cfg-weight').value = state.cfg.weight || 80;
  $('cfg-activity').value = state.cfg.activity || 1.55;
  $('cfg-goal').value = state.cfg.goalOverride || '';
  $('calc-tdee-info').textContent = `Berechneter Tagesbedarf: ${calcDailyTarget()} kcal`;
}

function saveSettings() {
  state.cfg.gender = $('cfg-gender').value;
  state.cfg.age = parseInt($('cfg-age').value) || 28;
  state.cfg.height = parseInt($('cfg-height').value) || 180;
  state.cfg.weight = parseFloat($('cfg-weight').value) || 80;
  state.cfg.activity = parseFloat($('cfg-activity').value) || 1.55;
  state.cfg.goalOverride = parseInt($('cfg-goal').value) || 0;
  persist();
  loadSettingsUI();
  alert('Einstellungen gespeichert.');
}

function exportBackup() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `feelgood-backup-${todayKey()}.json`;
  a.click();
}

function importBackup() {
  const raw = prompt('JSON-Backup hier einfügen:');
  if (!raw) return;
  try {
    state = JSON.parse(raw);
    persist();
    location.reload();
  } catch (e) {
    alert('Ungültiges JSON-Format.');
  }
}

// INIT
applyAccent(state.cfg.accent);
updatePinnedEmomBar();
if (activeWorkout) switchTab('workout');
else renderHistory();
