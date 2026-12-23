const KEY = 'ascent-v1';
const L = window.AscentLogic;
const $ = (s, r = document) => r.querySelector(s);
const view = $('#view');
let tab = 'home';
let viewDate = null; // a past day opened from a list or the arrows, or null for today
let historyCount = 30;

const load = () => {
  const d = JSON.parse(localStorage.getItem(KEY) || '{}');
  return { days: d.days || {}, settings: d.settings || {}, urges: d.urges || [], reviews: d.reviews || {} };
};
const save = d => localStorage.setItem(KEY, JSON.stringify(d));
let db = load();

const today = () => L.iso(new Date());
const cur = () => viewDate || today();
const shift = L.shift;
const niceDate = k => new Date(k + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
const day = s => db.days[s] || {};
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const one = x => (x === null ? 'n/a' : x.toFixed(1));
const dayLabel = k => (k === today() ? 'Today' : k === shift(today(), -1) ? 'Yesterday' : niceDate(k));
const STRING_FIELDS = new Set(['workout', 'wtype']);
const download = (name, text, type) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
};

/* ---------- small form pieces ---------- */
function scale(name, val, max = 5, min = 1) {
  let h = `<div class="row" data-f="${name}">`;
  for (let i = min; i <= max; i++) h += `<button data-v="${i}" class="${val === i ? 'sel' : ''}">${i}</button>`;
  return h + '</div>';
}
function choice(name, val, opts) {
  return `<div class="row wrap" data-f="${name}">` +
    opts.map(([v, t]) => `<button data-v="${v}" class="${val === v ? 'sel' : ''}">${t}</button>`).join('') + '</div>';
}
const numField = (label, f, d, mode = 'numeric') =>
  `<label>${label}</label><input type="number" inputmode="${mode}" step="any" min="0" data-f="${f}" value="${d[f] ?? ''}">`;
const textField = (label, f, d, ph = '') =>
  `<label>${label}</label><input type="text" data-f="${f}" value="${esc(d[f])}" placeholder="${esc(ph)}">`;

/* ---------- goals and progress ---------- */
const goals = () => L.normalizeGoals(db.settings.goals);
const weekProgress = t => L.weekProgress(db.days, L.mondayOf(t), t, db.settings.goals);

const barRow = r => `<div class="goal">
  <div class="stat"><span>${r.label}</span><b>${r.value}${r.unit} of ${r.target}${r.unit}${r.done ? ' &#10003;' : ''}</b></div>
  <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${r.target}" aria-valuenow="${Math.min(r.value, r.target)}" aria-label="${r.label}"><i style="width:${Math.round(r.ratio * 100)}%"></i></div>
</div>`;

function progressCard(t) {
  return `<div class="card"><h2>This week against my goals</h2>${weekProgress(t).map(barRow).join('')}
    <p class="note">Set the targets on the Motivation tab. Progress counts days up to ${t === today() ? 'today' : 'that day'}.</p></div>`;
}

function weekCard(domain, t, goalKeys) {
  const facts = L.weekFacts(db.days, L.mondayOf(t), t, domain);
  const prog = weekProgress(t).filter(r => goalKeys.includes(r.key));
  return `<div class="card"><h2>This week</h2>
    ${facts.map(([k, v]) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`).join('')}
    ${prog.map(barRow).join('')}</div>`;
}

function streakRow(name, ok) {
  const s = L.streakInfo(db.days, today(), ok);
  return `<div class="stat"><span>${name}</span><b><span class="big">${s.current}</span> <small class="note">best ${s.best}</small></b></div>`;
}
const streakCard = (name, ok) => `<div class="card"><h2>Streak</h2>${streakRow(name, ok)}
  <p class="note">One missed day does not break a streak. Two in a row do.</p></div>`;

function heatCard(track) {
  const cells = L.heatmap(db.days, today(), track, 12);
  return `<div class="card"><h2>Last 12 weeks</h2>
    <div class="heat" role="img" aria-label="Daily ${track} activity for the last 12 weeks">
      ${cells.map(c => `<i class="${c.future ? 'f' : c.level === null ? 'n' : 'l' + c.level}" title="${c.date}"></i>`).join('')}
    </div>
    <p class="note">Each column is a week, Monday at the top. Darker means more. Grey means nothing logged.</p></div>`;
}

/* ---------- day navigation and lists ---------- */
function dayNav(t, title) {
  const isToday = t === today();
  return `<div class="daynav">
    <button class="chip" id="prevDay" aria-label="Previous day">&lsaquo;</button>
    <div><h1>${isToday ? title : niceDate(t)}</h1><p class="sub">${isToday ? niceDate(t) : title + ', a past day'}</p></div>
    <button class="chip" id="nextDay" aria-label="Next day" ${isToday ? 'disabled' : ''}>&rsaquo;</button>
  </div>${isToday ? '' : '<button class="btn alt" id="backToday">Back to today</button>'}`;
}

function recentList(domain, openTab, n = 10) {
  const keys = Object.keys(db.days).sort().reverse().filter(k => L.describeDomain(db.days[k], domain).length).slice(0, n);
  if (!keys.length) return '<p class="note">Nothing yet.</p>';
  return keys.map(k => `<article class="hist" data-open="${k}" data-opentab="${openTab}" role="button" tabindex="0">
    <div class="hhead"><b>${dayLabel(k)}</b><span class="note">${k}</span></div>
    <div>${L.describeDomain(db.days[k], domain).map(esc).join(' &middot; ')}</div></article>`).join('');
}

const recentCard = (domain, openTab, title) => `<div class="card"><h2>${title}</h2>${recentList(domain, openTab)}</div>`;

/* ---------- screens ---------- */
function tile(domain, tabName, title, d) {
  const f = L.describeDomain(d, domain);
  return `<article class="tile${f.length ? '' : ' empty'}" data-go="${tabName}" role="button" tabindex="0">
    <h3>${title}</h3><div>${f.length ? f.slice(0, 3).map(esc).join('<br>') : '<span class="note">Not logged</span>'}</div></article>`;
}

function renderHome() {
  const t = cur(), d = day(t), isToday = t === today();
  const keys = Object.keys(db.days).filter(k => Object.keys(db.days[k]).length).sort();
  const dates = L.historyDates(db.days, today(), historyCount).filter((k, i) => i < 14 || keys.includes(k));
  const more = keys.length && keys[0] < dates[dates.length - 1];
  const why = (db.settings.why || '').trim();
  const wk = L.mondayOf(today());
  const focus = (db.reviews[wk] && db.reviews[wk].focus) || (db.reviews[shift(wk, -7)] && db.reviews[shift(wk, -7)].focus);
  view.innerHTML = `
  ${dayNav(t, 'Today')}
  ${isToday && why ? `<div class="card focus"><h2>My why</h2><div>${esc(why)}</div></div>` : ''}
  ${isToday && focus ? `<div class="card focus"><h2>This week's focus</h2><div>${esc(focus)}</div></div>` : ''}
  <div class="tiles">
    ${tile('workout', 'workout', 'Workout', d)}${tile('eating', 'eating', 'Eating', d)}
    ${tile('career', 'career', 'Career and learning', d)}${tile('mood', 'motivation', 'Motivation', d)}
  </div>
  ${progressCard(t)}
  <div class="card"><h2>Days</h2><p class="note">${keys.length ? `${keys.length} day${keys.length === 1 ? '' : 's'} logged since ${keys[0]}. Tap a day to open or fix it.` : 'Nothing logged yet.'}</p>
    ${dates.map(k => {
      const f = L.describeDay(day(k));
      return `<article class="hist${f.length ? '' : ' empty'}" data-open="${k}" data-opentab="home" role="button" tabindex="0">
        <div class="hhead"><b>${dayLabel(k)}</b><span class="note">${k}</span></div>
        ${f.length ? `<div>${f.map(esc).join(' &middot; ')}</div>` : '<div class="note">Nothing logged. Tap to add.</div>'}
        ${day(k).journal ? `<div class="jl">${esc(day(k).journal)}</div>` : ''}</article>`;
    }).join('')}
    ${more ? '<button class="btn alt" id="moreHistory">Show older days</button>' : ''}
  </div>
  <div class="card"><h2>Backup</h2>
    <p class="note">Data lives only on this phone. Export now and then, and before clearing Safari data or changing phones.</p>
    <button class="btn" id="exp">Export backup</button>
    <button class="btn alt" id="csv">Export CSV for insights</button>
    <button class="btn alt" id="imp">Import backup</button>
    <input type="file" id="file" accept="application/json" hidden>
  </div>`;
  $('#exp').onclick = () => download(`ascent-${today()}.json`, JSON.stringify(db), 'application/json');
  $('#csv').onclick = () => download(`ascent-${today()}.csv`, csv(), 'text/csv');
  $('#imp').onclick = () => $('#file').click();
  $('#file').onchange = async e => {
    try {
      const data = JSON.parse(await e.target.files[0].text());
      if (!data.days) throw new Error('no days');
      localStorage.setItem(KEY, JSON.stringify(data));
      db = load(); renderHome();
    } catch { alert('Not a valid backup file.'); }
  };
}

function renderWorkout() {
  const t = cur(), d = day(t);
  view.innerHTML = `
  ${dayNav(t, 'Workout')}
  <div class="card"><h2>What I did</h2>
    ${choice('workout', d.workout, [['done', 'Done'], ['rest', 'Planned rest'], ['skip', 'Skipped']])}
    <label>Type</label>
    ${choice('wtype', d.wtype, ['Strength', 'Run', 'Walk', 'Cycle', 'Yoga', 'Sport', 'Other'].map(x => [x, x]))}
    ${numField('Minutes', 'wMin', d)}
    <label>Effort (1 easy, 5 all out)</label>${scale('wInt', d.wInt)}
    ${numField('Body weight (kg)', 'weight', d, 'decimal')}
    ${textField('Notes (exercises, how it felt)', 'wNote', d, 'Squat 3x5, felt strong')}
  </div>
  ${weekCard('workout', t, ['workouts'])}
  ${streakCard('Workout (done or planned rest)', x => x.workout === 'done' || x.workout === 'rest')}
  ${heatCard('workout')}
  ${recentCard('workout', 'workout', 'Recent workouts')}`;
}

function slotRow(k, name) {
  const s = (day(cur()).eat || {})[k] || {};
  return `<div class="slot"><label>${name}</label>
    <input type="text" data-e="${k}" value="${esc(s.text)}" placeholder="What I ate">
    <div class="row"><button data-eok="${k}" data-ok="yes" class="${s.ok === true ? 'sel' : ''}">On plan</button><button data-eok="${k}" data-ok="no" class="${s.ok === false ? 'sel' : ''}">Off plan</button></div></div>`;
}

function renderEating() {
  const t = cur(), d = day(t);
  view.innerHTML = `
  ${dayNav(t, 'Eating')}
  <div class="card"><h2>Meals</h2>
    ${L.SLOTS.map(([k, n]) => slotRow(k, n)).join('')}
    <p class="note">Breakfast, lunch and dinner marked on plan count toward meals on plan: <b>${d.meals ?? 0} of 3</b>. A snack is just written down.</p>
  </div>
  <div class="card"><h2>Numbers</h2>
    <label>Just count the meals on plan instead</label>${scale('meals', d.meals, 3, 0)}
    ${numField('Water (glasses)', 'water', d)}
    ${numField('Protein (grams, optional)', 'protein', d)}
  </div>
  ${weekCard('eating', t, ['eatingDays'])}
  ${streakCard('Eating 2+ meals on plan', x => (x.meals || 0) >= 2)}
  ${heatCard('eating')}
  ${recentCard('eating', 'eating', 'Recent days')}`;
}

function renderCareer() {
  const t = cur(), d = day(t);
  view.innerHTML = `
  ${dayNav(t, 'Career and learning')}
  <div class="card"><h2>Today's work</h2>
    ${numField('Focused minutes (study, projects, prep)', 'careerMin', d)}
    ${textField('What I studied or built', 'topic', d, 'Graphs, system design, resume')}
    ${numField('Practice problems solved', 'problems', d)}
    ${numField('Applications or outreach sent', 'apps', d)}
    ${numField('Interviews or calls', 'interviews', d)}
    ${textField('Smallest next step for tomorrow', 'careerStep', d)}
  </div>
  ${weekCard('career', t, ['focusHours', 'applications'])}
  ${streakCard('Career focus 30+ min', x => (x.careerMin || 0) >= 30)}
  ${heatCard('career')}
  ${recentCard('career', 'career', 'Recent days')}`;
}

function reviewCard(t) {
  const wk = L.mondayOf(t), rv = db.reviews[wk] || {};
  const w = L.weekSummary(db.days, [], wk, t), p = L.weekSummary(db.days, [], shift(wk, -7), t);
  const moodNote = w.mood !== null && p.mood !== null ? ` (last week ${one(p.mood)})` : '';
  return `<div class="card"><h2>Weekly review</h2>
    <p>${w.logged} day${w.logged === 1 ? '' : 's'} logged this week, ${w.workouts} workout${w.workouts === 1 ? '' : 's'}, ${w.focusMinutes} focus minutes, ${w.applications} application${w.applications === 1 ? '' : 's'}. Mood ${one(w.mood)}${moodNote}.</p>
    <label>What went well</label><textarea data-r="well">${esc(rv.well)}</textarea>
    <label>What slipped</label><textarea data-r="slipped">${esc(rv.slipped)}</textarea>
    <label>One focus for this week</label><input type="text" data-r="focus" value="${esc(rv.focus)}">
    <p class="note">Saved as you type. The focus shows on the Home tab.</p></div>`;
}

function renderMotivation() {
  const t = cur(), d = day(t), s = db.settings, g = goals();
  view.innerHTML = `
  ${dayNav(t, 'Motivation')}
  <div class="card"><h2>How I am</h2>
    <label>Mood (1 low, 5 good)</label>${scale('mood', d.mood)}
    <label>Energy</label>${scale('energy', d.energy)}
    ${textField('One win today, however small', 'win', d, 'Finished a practice set')}
    <label>One line about the day</label><textarea data-f="journal" placeholder="What is on my mind">${esc(d.journal)}</textarea>
  </div>
  <div class="card"><h2>My why</h2>
    <textarea data-s="why" placeholder="Why this matters to me. It shows on the Home tab.">${esc(s.why)}</textarea></div>
  ${progressCard(t)}
  <div class="card"><h2>My goals each week</h2>
    <label>Workouts done</label><input type="number" inputmode="numeric" min="1" data-g="workouts" value="${g.workouts}">
    <label>Focus hours (study, projects, prep)</label><input type="number" inputmode="decimal" min="1" data-g="focusHours" value="${g.focusHours}">
    <label>Applications or outreach sent</label><input type="number" inputmode="numeric" min="1" data-g="applications" value="${g.applications}">
    <label>Days with 2 or more meals on plan</label><input type="number" inputmode="numeric" min="1" max="7" data-g="eatingDays" value="${g.eatingDays}">
  </div>
  ${reviewCard(today())}
  ${weekCard('mood', t, [])}
  <div class="card"><h2>Mood and energy, 28 days</h2><canvas id="c" width="640" height="300"></canvas>
    <p class="note"><span style="color:#3fb5a0">Mood</span> and <span style="color:#e0a458">energy</span></p></div>
  ${heatCard('mood')}
  ${recentCard('mood', 'motivation', 'Recent wins and notes')}`;
  drawChart();
}

function drawChart() {
  const c = $('#c'); if (!c) return;
  const g = c.getContext('2d'), W = c.width, H = c.height, N = 28, t = today();
  g.strokeStyle = '#243445'; g.lineWidth = 1;
  for (let i = 1; i <= 5; i++) { const y = H - 20 - (i - 1) * (H - 40) / 4; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  [['mood', '#3fb5a0'], ['energy', '#e0a458']].forEach(([k, col]) => {
    g.strokeStyle = col; g.fillStyle = col; g.lineWidth = 3; g.beginPath();
    let pen = false;
    for (let i = 0; i < N; i++) {
      const v = day(shift(t, i - N + 1))[k]; if (!v) { pen = false; continue; }
      const x = 10 + i * (W - 20) / (N - 1), y = H - 20 - (v - 1) * (H - 40) / 4;
      if (pen) g.lineTo(x, y); else g.moveTo(x, y);
      pen = true;
    }
    g.stroke();
    for (let i = 0; i < N; i++) {
      const v = day(shift(t, i - N + 1))[k]; if (!v) continue;
      const x = 10 + i * (W - 20) / (N - 1), y = H - 20 - (v - 1) * (H - 40) / 4;
      g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill();
    }
  });
}

function csv() {
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"', n = v => v ?? '';
  const head = 'date,mood,energy,win,workout,workout_type,workout_minutes,workout_effort,body_weight,workout_notes,meals_on_plan,breakfast,lunch,dinner,snack,water,protein,career_minutes,topic,problems_solved,applications,interviews,career_step,journal';
  const slot = (d, k) => q(d.eat && d.eat[k] && d.eat[k].text ? d.eat[k].text + (d.eat[k].ok === false ? ' (off plan)' : '') : '');
  const rows = Object.keys(db.days).sort().map(k => {
    const d = db.days[k];
    return [k, n(d.mood), n(d.energy), q(d.win), d.workout || '', q(d.wtype), n(d.wMin), n(d.wInt), n(d.weight), q(d.wNote),
      n(d.meals), slot(d, 'breakfast'), slot(d, 'lunch'), slot(d, 'dinner'), slot(d, 'snack'), n(d.water), n(d.protein),
      n(d.careerMin), q(d.topic), n(d.problems), n(d.apps), n(d.interviews), q(d.careerStep), q(d.journal)].join(',');
  });
  return [head, ...rows].join('\n');
}

/* ---------- saving ---------- */
function flashSaved() {
  const s = $('#saved');
  if (!s) return;
  s.textContent = 'Saved';
  clearTimeout(flashSaved.t);
  flashSaved.t = setTimeout(() => { s.textContent = ''; }, 1200);
}

function setField(name, v) {
  const t = cur();
  db.days[t] = db.days[t] || {};
  if (v === '' || v === undefined) delete db.days[t][name]; else db.days[t][name] = v;
  save(db);
  flashSaved();
}

function setEat(slot, key, v) {
  const t = cur();
  const d = (db.days[t] = db.days[t] || {});
  d.eat = d.eat || {};
  d.eat[slot] = d.eat[slot] || {};
  if (v === '' || v === undefined) delete d.eat[slot][key]; else d.eat[slot][key] = v;
  const m = L.mealsFromEat(d.eat);
  if (m !== undefined) d.meals = m;
  save(db);
  flashSaved();
}

function setReview(field, v) {
  const wk = L.mondayOf(today());
  db.reviews[wk] = db.reviews[wk] || {};
  db.reviews[wk][field] = v;
  save(db);
}

/* ---------- events ---------- */
const SCREENS = { home: renderHome, workout: renderWorkout, eating: renderEating, career: renderCareer, motivation: renderMotivation };
const draw = () => SCREENS[tab]();

function render() {
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  draw();
  window.scrollTo(0, 0);
}

function openDay(k, openTab) {
  viewDate = k === today() ? null : k;
  tab = openTab || tab;
  render();
}

view.addEventListener('click', e => {
  const id = e.target.id;
  if (id === 'prevDay') { viewDate = shift(cur(), -1); return draw(); }
  if (id === 'nextDay') { const n = shift(cur(), 1); viewDate = n >= today() ? null : n; return draw(); }
  if (id === 'backToday') { viewDate = null; return draw(); }
  if (id === 'moreHistory') { historyCount += 60; return draw(); }
  const open = e.target.closest('[data-open]');
  if (open) return openDay(open.dataset.open, open.dataset.opentab);
  const go = e.target.closest('[data-go]');
  if (go) { tab = go.dataset.go; return render(); }
  const eok = e.target.closest('[data-eok]');
  if (eok) {
    const slot = eok.dataset.eok, want = eok.dataset.ok === 'yes';
    const was = (day(cur()).eat || {})[slot] && day(cur()).eat[slot].ok;
    setEat(slot, 'ok', was === want ? undefined : want);
    return draw();
  }
  const b = e.target.closest('.row button[data-v]');
  if (b) {
    const row = b.parentElement, f = row.dataset.f;
    let v = b.dataset.v;
    if (!STRING_FIELDS.has(f)) v = Number(v);
    const off = day(cur())[f] === v;
    setField(f, off ? undefined : v);
    [...row.children].forEach(c => c.classList.remove('sel'));
    if (!off) b.classList.add('sel');
    if (f === 'meals') draw();
  }
});

view.addEventListener('input', e => {
  const t = e.target, ds = t.dataset;
  if (ds.r) { setReview(ds.r, t.value); return; }
  if (ds.g) {
    db.settings.goals = db.settings.goals || {};
    db.settings.goals[ds.g] = t.value === '' ? undefined : Number(t.value);
    save(db); return;
  }
  if (ds.s) { db.settings[ds.s] = t.value; save(db); return; }
  if (ds.e) { setEat(ds.e, 'text', t.value); return; }
  if (!ds.f || (t.closest && t.closest('.row'))) return;
  let v = t.value;
  if (t.type === 'number') v = v === '' ? undefined : Number(v);
  setField(ds.f, v);
});

view.addEventListener('keydown', e => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const el = e.target.closest && e.target.closest('[data-open],[data-go]');
  if (!el) return;
  e.preventDefault();
  if (el.dataset.go) { tab = el.dataset.go; render(); } else openDay(el.dataset.open, el.dataset.opentab);
});

document.querySelector('nav').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.tab === 'home') { viewDate = null; historyCount = 30; }
  tab = b.dataset.tab;
  render();
});

if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
render();
