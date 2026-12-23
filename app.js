const KEY = 'ascent-v1';
const L = window.AscentLogic;
const $ = (s, r = document) => r.querySelector(s);
const view = $('#view');
let tab = 'today';
let heatTrack = 'workout';
let viewDate = null; // a past day opened from History, or null for today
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
const pct = x => (x === null ? 'n/a' : Math.round(x * 100) + '%');
const one = x => (x === null ? 'n/a' : x.toFixed(1));
const download = (name, text, type) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
};

function scale(name, val, max = 5, min = 1) {
  let h = `<div class="row" data-f="${name}">`;
  for (let i = min; i <= max; i++) h += `<button data-v="${i}" class="${val === i ? 'sel' : ''}">${i}</button>`;
  return h + '</div>';
}
function choice(name, val, opts) {
  return `<div class="row" data-f="${name}">` +
    opts.map(([v, t]) => `<button data-v="${v}" class="${val === v ? 'sel' : ''}">${t}</button>`).join('') + '</div>';
}

const goals = () => L.normalizeGoals(db.settings.goals);
const weekProgress = t => L.weekProgress(db.days, L.mondayOf(t), t, db.settings.goals);

function whyCard() {
  const w = (db.settings.why || '').trim();
  return w ? `<div class="card focus"><h2>My why</h2><div>${esc(w)}</div></div>` : '';
}

function progressLine(t) {
  return weekProgress(t).map(r => `${r.label.toLowerCase()} ${r.value}/${r.target}${r.unit}`).join(', ');
}

function progressCard(t) {
  return `<div class="card"><h2>This week against my goals</h2>
    ${weekProgress(t).map(r => `<div class="goal">
      <div class="stat"><span>${r.label}</span><b>${r.value}${r.unit} of ${r.target}${r.unit}${r.done ? ' &#10003;' : ''}</b></div>
      <div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="${r.target}" aria-valuenow="${Math.min(r.value, r.target)}" aria-label="${r.label}"><i style="width:${Math.round(r.ratio * 100)}%"></i></div>
    </div>`).join('')}
    <p class="note">Change the targets in More. Progress counts days up to today.</p></div>`;
}

function focusLine() {
  const wk = L.mondayOf(today());
  const f = (db.reviews[wk] && db.reviews[wk].focus) || (db.reviews[shift(wk, -7)] && db.reviews[shift(wk, -7)].focus);
  return f ? `<div class="card focus"><h2>This week's focus</h2><div>${esc(f)}</div></div>` : '';
}

function renderToday() {
  const t = cur(), d = day(t), isToday = t === today();
  const urgesToday = db.urges.filter(u => u.date === t);
  view.innerHTML = `
  <div class="daynav">
    <button class="chip" id="prevDay" aria-label="Previous day">&lsaquo;</button>
    <div><h1>${isToday ? 'Today' : niceDate(t)}</h1>
      <p class="sub">${isToday ? niceDate(t) + '. Two minutes, then done.' : 'Editing a past day.'}</p></div>
    <button class="chip" id="nextDay" aria-label="Next day" ${isToday ? 'disabled' : ''}>&rsaquo;</button>
  </div>
  ${isToday ? '' : '<button class="btn alt" id="backToday">Back to today</button>'}
  ${isToday ? whyCard() + focusLine() + `<p class="note week">This week: ${progressLine(t)}.</p>` : ''}
  <div class="card"><h2>How I am</h2>
    <label>Mood (1 low, 5 good)</label>${scale('mood', d.mood)}
    <label>Energy</label>${scale('energy', d.energy)}
    <label>Urge to reach out</label>${scale('urge', d.urge)}
    ${isToday ? `<button class="btn alt" id="urge">I want to reach out</button>
    <p class="note">${urgesToday.length ? `${urgesToday.length} pause${urgesToday.length > 1 ? 's' : ''} today, ${urgesToday.filter(u => u.held).length} held off.` : 'A two minute pause, a place to write it instead of sending it.'}</p>` : ''}
    <label>One line</label><textarea data-f="journal" placeholder="What is on my mind">${esc(d.journal)}</textarea>
  </div>
  <div class="card"><h2>Career pivot</h2>
    <label>Focused minutes (study, projects, prep)</label><input type="number" inputmode="numeric" data-f="careerMin" value="${d.careerMin ?? ''}">
    <label>Applications or outreach sent today</label><input type="number" inputmode="numeric" data-f="apps" value="${d.apps ?? ''}">
    <label>Smallest next step for tomorrow</label><input type="text" data-f="careerStep" value="${esc(d.careerStep)}">
  </div>
  <div class="card"><h2>Workout</h2>
    ${choice('workout', d.workout, [['done', 'Done'], ['rest', 'Planned rest'], ['skip', 'Skipped']])}
    <label>What did I do</label><input type="text" data-f="wtype" value="${esc(d.wtype)}" placeholder="Gym, run, walk">
  </div>
  <div class="card"><h2>Eating</h2>
    <label>Meals on plan (of 3)</label>${scale('meals', d.meals, 3, 0)}
    <label>Water (glasses)</label><input type="number" inputmode="numeric" data-f="water" value="${d.water ?? ''}">
  </div>
  <div class="saved" id="saved"></div>`;
}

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

function setReview(field, v) {
  const wk = L.mondayOf(today());
  db.reviews[wk] = db.reviews[wk] || {};
  db.reviews[wk][field] = v;
  save(db);
}

function openUrge() {
  const o = document.createElement('div');
  o.className = 'overlay';
  o.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="Pause">
    <h2>Pause for two minutes</h2>
    <p class="big" id="tm">2:00</p>
    <p class="note">Breathe in for 4, out for 6. The urge usually peaks and fades.</p>
    <label>Write it here instead of sending it</label>
    <textarea id="un" placeholder="Say all of it. It stays on this device."></textarea>
    <button class="btn" id="held">I held off</button>
    <button class="btn alt" id="reached">I reached out</button>
    <button class="btn alt" id="close">Close without logging</button>
  </div>`;
  document.body.appendChild(o);
  let left = 120;
  const tick = setInterval(() => {
    left = Math.max(0, left - 1);
    $('#tm', o).textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    if (!left) clearInterval(tick);
  }, 1000);
  const done = held => {
    const note = $('#un', o).value.trim();
    db.urges.push({ ts: Date.now(), date: today(), held, note });
    save(db);
    clearInterval(tick); o.remove(); render();
  };
  $('#held', o).onclick = () => done(true);
  $('#reached', o).onclick = () => done(false);
  $('#close', o).onclick = () => { clearInterval(tick); o.remove(); };
}

view.addEventListener('click', e => {
  if (e.target.id === 'urge') return openUrge();
  if (e.target.id === 'prevDay') { viewDate = shift(cur(), -1); return renderToday(); }
  if (e.target.id === 'nextDay') { const n = shift(cur(), 1); viewDate = n >= today() ? null : n; return renderToday(); }
  if (e.target.id === 'backToday') { viewDate = null; return renderToday(); }
  if (e.target.id === 'moreHistory') { historyCount += 60; return renderHistory(); }
  const open = e.target.closest('[data-open]');
  if (open) { viewDate = open.dataset.open === today() ? null : open.dataset.open; tab = 'today'; return render(); }
  const chip = e.target.closest('[data-track]');
  if (chip) { heatTrack = chip.dataset.track; return renderArc(); }
  const b = e.target.closest('.row button[data-v]');
  if (b) {
    const row = b.parentElement, f = row.dataset.f;
    let v = b.dataset.v;
    if (f !== 'workout') v = Number(v);
    const off = day(cur())[f] === v;
    setField(f, off ? undefined : v);
    [...row.children].forEach(c => c.classList.remove('sel'));
    if (!off) b.classList.add('sel');
  }
});
view.addEventListener('input', e => {
  const r = e.target.dataset.r;
  if (r) { setReview(r, e.target.value); return; }
  const g = e.target.dataset.g;
  if (g) {
    db.settings.goals = db.settings.goals || {};
    db.settings.goals[g] = e.target.value === '' ? undefined : Number(e.target.value);
    save(db); return;
  }
  if (e.target.dataset.s) { db.settings[e.target.dataset.s] = e.target.value; save(db); return; }
  const f = e.target.dataset.f;
  if (!f || e.target.closest('.row')) return;
  let v = e.target.value;
  if (e.target.type === 'number') v = v === '' ? undefined : Number(v);
  setField(f, v);
});

function trackScores(from, to) {
  const days = [];
  for (let s = from; s <= to; s = shift(s, 1)) days.push(day(s));
  const logged = days.filter(d => Object.keys(d).length);
  const sc = f => L.avg(logged.map(f).filter(x => x !== null));
  return {
    n: logged.length,
    mood: L.avg(logged.map(d => d.mood).filter(Boolean)),
    energy: L.avg(logged.map(d => d.energy).filter(Boolean)),
    career: sc(d => (d.careerMin === undefined ? null : Math.min(1, d.careerMin / 60))),
    workout: sc(d => (d.workout === undefined ? null : d.workout === 'skip' ? 0 : 1)),
    eating: sc(d => (d.meals === undefined ? null : d.meals / 3)),
    apps: days.reduce((a, d) => a + (d.apps || 0), 0),
  };
}

const TRACKS = [['workout', 'Workout'], ['career', 'Career'], ['eating', 'Eating'], ['mood', 'Mood']];

function heatCard(t) {
  const cells = L.heatmap(db.days, t, heatTrack, 12);
  return `<div class="card"><h2>Last 12 weeks</h2>
    <div class="chips">${TRACKS.map(([k, n]) => `<button data-track="${k}" class="chip${k === heatTrack ? ' on' : ''}">${n}</button>`).join('')}</div>
    <div class="heat" role="img" aria-label="Daily ${heatTrack} activity for the last 12 weeks">
      ${cells.map(c => `<i class="${c.future ? 'f' : c.level === null ? 'n' : 'l' + c.level}" title="${c.date}"></i>`).join('')}
    </div>
    <p class="note">Each column is a week, Monday at the top. Darker means more. Grey means nothing logged.</p></div>`;
}

function streakRow(name, ok) {
  const s = L.streakInfo(db.days, today(), ok);
  return `<div class="stat"><span>${name}</span><b><span class="big">${s.current}</span> <small class="note">best ${s.best}</small></b></div>`;
}

function reviewCard(t) {
  const wk = L.mondayOf(t), rv = db.reviews[wk] || {};
  const w = L.weekSummary(db.days, db.urges, wk, t), p = L.weekSummary(db.days, db.urges, shift(wk, -7), t);
  const moodNote = w.mood !== null && p.mood !== null ? ` (last week ${one(p.mood)})` : '';
  return `<div class="card"><h2>Weekly review</h2>
    <p>${w.logged} day${w.logged === 1 ? '' : 's'} logged this week, ${w.workouts} workout${w.workouts === 1 ? '' : 's'}, ${w.focusMinutes} focus minutes, ${w.applications} application${w.applications === 1 ? '' : 's'}. Mood ${one(w.mood)}${moodNote}.${w.urges ? ` ${w.urges} pause${w.urges > 1 ? 's' : ''}, ${w.urgesHeld} held off.` : ''}</p>
    <label>What went well</label><textarea data-r="well">${esc(rv.well)}</textarea>
    <label>What slipped</label><textarea data-r="slipped">${esc(rv.slipped)}</textarea>
    <label>One focus for this week</label><input type="text" data-r="focus" value="${esc(rv.focus)}">
    <p class="note">Saved as you type. The focus shows on the Today tab.</p></div>`;
}

function renderArc() {
  const t = today();
  const w = trackScores(shift(t, -6), t), pw = trackScores(shift(t, -13), shift(t, -7));
  const delta = (a, b) => (a === null || b === null ? '' : a - b > 0.05 ? ' up' : a - b < -0.05 ? ' down' : ' flat');
  const nc = db.settings.noContactStart;
  const ncDays = nc ? Math.floor((new Date(t) - new Date(nc)) / 864e5) : null;
  view.innerHTML = `
  <h1>Arc</h1><p class="sub">Direction over weeks matters more than any single day.</p>
  ${progressCard(t)}
  ${reviewCard(t)}
  <div class="card"><h2>Last 7 days vs the 7 before</h2>
    <div class="stat"><span>Mood (avg of 5)</span><b>${one(w.mood)}<small class="note">${delta(w.mood, pw.mood)}</small></b></div>
    <div class="stat"><span>Energy (avg of 5)</span><b>${one(w.energy)}<small class="note">${delta(w.energy, pw.energy)}</small></b></div>
    <div class="stat"><span>Career focus (60 min = 100%)</span><b>${pct(w.career)}<small class="note">${delta(w.career, pw.career)}</small></b></div>
    <div class="stat"><span>Workout</span><b>${pct(w.workout)}<small class="note">${delta(w.workout, pw.workout)}</small></b></div>
    <div class="stat"><span>Eating on plan</span><b>${pct(w.eating)}<small class="note">${delta(w.eating, pw.eating)}</small></b></div>
    <div class="stat"><span>Applications this week</span><b>${w.apps}</b></div>
    <p class="note">${w.n} of 7 days logged.</p>
  </div>
  <div class="card"><h2>Streaks</h2>
    ${streakRow('Workout (done or planned rest)', d => d.workout === 'done' || d.workout === 'rest')}
    ${streakRow('Career focus 30+ min', d => (d.careerMin || 0) >= 30)}
    ${streakRow('Eating 2+ meals on plan', d => (d.meals || 0) >= 2)}
    ${ncDays !== null ? `<div class="stat"><span>No contact (days)</span><b class="big">${ncDays}</b></div>` : ''}
    <p class="note">One missed day does not break a streak. Two in a row do.</p>
  </div>
  ${heatCard(t)}
  <div class="card"><h2>Mood and energy, 28 days</h2><canvas id="c" width="640" height="300"></canvas>
    <p class="note"><span style="color:#3fb5a0">Mood</span> and <span style="color:#e0a458">energy</span></p></div>`;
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

function renderHistory() {
  const t = today();
  const keys = Object.keys(db.days).filter(k => Object.keys(db.days[k]).length).sort();
  const dates = L.historyDates(db.days, t, historyCount).filter((k, i) => i < 14 || keys.includes(k));
  const more = keys.length && keys[0] < dates[dates.length - 1];
  const rows = dates.map(k => {
    const d = day(k), facts = L.describeDay(d, db.urges.filter(u => u.date === k));
    const label = k === t ? 'Today' : k === shift(t, -1) ? 'Yesterday' : niceDate(k);
    return `<article class="hist${facts.length ? '' : ' empty'}" data-open="${k}" role="button" tabindex="0">
      <div class="hhead"><b>${label}</b><span class="note">${k}</span></div>
      ${facts.length ? `<div>${facts.map(esc).join(' &middot; ')}</div>` : '<div class="note">Nothing logged. Tap to add.</div>'}
      ${d.journal ? `<div class="jl">${esc(d.journal)}</div>` : ''}
      ${d.careerStep ? `<div class="note">Next step: ${esc(d.careerStep)}</div>` : ''}
    </article>`;
  }).join('');
  view.innerHTML = `
  <h1>History</h1><p class="sub">${keys.length ? `${keys.length} day${keys.length === 1 ? '' : 's'} logged since ${keys[0]}. Tap a day to open or fix it.` : 'Nothing logged yet.'}</p>
  ${rows}
  ${more ? '<button class="btn alt" id="moreHistory">Show older days</button>' : ''}`;
}

function csv() {
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"', n = v => v ?? '';
  const head = 'date,mood,energy,urge,career_minutes,applications,workout,workout_type,meals_on_plan,water,career_step,journal,urge_events,urge_held';
  const rows = Object.keys(db.days).sort().map(k => {
    const d = db.days[k], u = db.urges.filter(x => x.date === k);
    return [k, n(d.mood), n(d.energy), n(d.urge), n(d.careerMin), n(d.apps), d.workout || '', q(d.wtype), n(d.meals), n(d.water), q(d.careerStep), q(d.journal), u.length, u.filter(x => x.held).length].join(',');
  });
  return [head, ...rows].join('\n');
}

function renderMore() {
  const s = db.settings;
  const dates = Object.keys(db.days).sort().reverse().filter(k => day(k).journal).slice(0, 14);
  const unsent = db.urges.filter(u => u.note).slice(-10).reverse();
  view.innerHTML = `
  <h1>More</h1><p class="sub">Goals, journal, backup.</p>
  <div class="card"><h2>My goals each week</h2>
    <label>Workouts done</label><input type="number" inputmode="numeric" min="1" data-g="workouts" value="${goals().workouts}">
    <label>Focus hours (study, projects, prep)</label><input type="number" inputmode="decimal" min="1" data-g="focusHours" value="${goals().focusHours}">
    <label>Applications or outreach sent</label><input type="number" inputmode="numeric" min="1" data-g="applications" value="${goals().applications}">
    <label>Days with 2 or more meals on plan</label><input type="number" inputmode="numeric" min="1" max="7" data-g="eatingDays" value="${goals().eatingDays}">
    <label>My why (shown on the Today tab)</label>
    <textarea data-s="why" placeholder="Why this matters to me">${esc(s.why)}</textarea>
  </div>
  <div class="card"><h2>No contact</h2>
    <label>Start date (leave empty to hide the counter)</label>
    <input type="date" id="nc" value="${s.noContactStart || ''}">
  </div>
  <div class="card"><h2>Recent journal lines</h2>
    ${dates.length ? dates.map(k => `<div class="stat block"><span class="note">${k}, mood ${day(k).mood ?? '-'}</span><div>${esc(day(k).journal)}</div></div>`).join('') : '<p class="note">Nothing yet.</p>'}
  </div>
  <div class="card"><h2>Unsent notes</h2>
    ${unsent.length ? unsent.map(u => `<div class="stat block"><span class="note">${u.date}, ${u.held ? 'held off' : 'reached out'}</span><div>${esc(u.note)}</div></div>`).join('') : '<p class="note">Notes you write during a pause appear here.</p>'}
  </div>
  <div class="card"><h2>Backup</h2>
    <p class="note">Data lives only on this phone. Export now and then, and before clearing Safari data or changing phones.</p>
    <button class="btn" id="exp">Export backup</button>
    <button class="btn alt" id="csv">Export CSV for insights</button>
    <button class="btn alt" id="imp">Import backup</button>
    <input type="file" id="file" accept="application/json" hidden>
  </div>`;
  $('#nc').onchange = e => { db.settings.noContactStart = e.target.value || undefined; save(db); };
  $('#exp').onclick = () => download(`ascent-${today()}.json`, JSON.stringify(db), 'application/json');
  $('#csv').onclick = () => download(`ascent-${today()}.csv`, csv(), 'text/csv');
  $('#imp').onclick = () => $('#file').click();
  $('#file').onchange = async e => {
    try {
      const d = JSON.parse(await e.target.files[0].text());
      if (!d.days) throw new Error('no days');
      localStorage.setItem(KEY, JSON.stringify(d));
      db = load(); renderMore();
    } catch { alert('Not a valid backup file.'); }
  };
}

function render() {
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  ({ today: renderToday, history: renderHistory, arc: renderArc, more: renderMore })[tab]();
  window.scrollTo(0, 0);
}
document.querySelector('nav').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b) { tab = b.dataset.tab; if (tab === 'today') viewDate = null; if (tab === 'history') historyCount = 30; render(); }
});
view.addEventListener('keydown', e => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const open = e.target.closest && e.target.closest('[data-open]');
  if (open) { e.preventDefault(); viewDate = open.dataset.open === today() ? null : open.dataset.open; tab = 'today'; render(); }
});
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
render();
