const KEY = 'ascent-v1';
const L = window.AscentLogic;
const P = window.AscentPhotos;
const Z = window.AscentZip;
const SY = window.AscentSync;
const LK = window.AscentLock;
const $ = (s, r = document) => r.querySelector(s);
const view = $('#view');
let tab = 'home';
let viewDate = null; // a day opened from the calendar, a list or the arrows, or null for today
let historyCount = 30;
let calMonth = null; // { y, m } being shown on the calendar, or null for this month
let matrixWeeks = 4;
let photoUrls = [];
let prepared = null; // a backup file that is built and ready to hand to the share sheet
let preparing = false;

const load = () => {
  const d = JSON.parse(localStorage.getItem(KEY) || '{}');
  const meta = Object.assign({ t: {}, tOther: 0, deleted: [] }, d.meta || {});
  return { days: d.days || {}, settings: d.settings || {}, urges: d.urges || [], reviews: d.reviews || {}, photos: d.photos || {}, meta };
};
const save = d => { localStorage.setItem(KEY, JSON.stringify(d)); scheduleSync(); };
let db = load();
// Edit times, so two phones can tell which copy of a day is newer.
const touch = date => { db.meta.t[date] = Date.now(); };
const touchOther = () => { db.meta.tOther = Date.now(); };

// Dropbox sync state lives apart from the data, so it is never exported or synced.
const SYNC_KEY = 'ascent-sync-v1';
let sync = JSON.parse(localStorage.getItem(SYNC_KEY) || '{}'); // { appKey, tokens, keyB64, enc, last, pending }
const saveSync = () => localStorage.setItem(SYNC_KEY, JSON.stringify(sync));
let syncInfo = { state: 'idle', error: '', info: null }; // idle, syncing, error, needs-passphrase
let syncing = false, syncAgain = false, syncTimer = null;

const today = () => L.logicalToday(new Date());
const cur = () => viewDate || today();
const shift = L.shift;
const niceDate = k => new Date(k + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
const day = s => db.days[s] || {};
const photoIds = k => db.photos[k] || [];
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const one = x => (x === null ? 'n/a' : x.toFixed(1));
const dayLabel = k => (k === today() ? 'Today' : k === shift(today(), -1) ? 'Yesterday' : niceDate(k));
const STRING_FIELDS = new Set(['workout', 'skip', 'wtype', 'rating', 'smoked', 'drank']);
const REDRAW_FIELDS = new Set(['meals', 'rating', 'smoked', 'drank', 'skip']);
const FACES = ['\u{1F61E}', '\u{1F641}', '\u{1F610}', '\u{1F642}', '\u{1F604}'];
const download = (name, text, type) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
};

/* ---------- controls ---------- */
function scale(name, val, max = 5, min = 1, extra = '') {
  let h = `<div class="row ${extra}" data-f="${name}">`;
  for (let i = min; i <= max; i++) h += `<button data-v="${i}" class="${val === i ? 'sel' : ''}">${i}</button>`;
  return h + '</div>';
}
function choice(name, val, opts, wrap = true, extra = '') {
  return `<div class="row${wrap ? ' wrap' : ''} ${extra}" data-f="${name}">` +
    opts.map(([v, t]) => `<button data-v="${v}" class="${val === v ? 'sel' : ''}">${t}</button>`).join('') + '</div>';
}
const faces = (name, val) => `<div class="row faces" data-f="${name}">${FACES.map((f, i) =>
  `<button data-v="${i + 1}" class="${val === i + 1 ? 'sel' : ''}" aria-label="${name} ${i + 1} of 5">${f}</button>`).join('')}</div>`;
const textField = (label, f, d, ph = '') =>
  `<label>${label}</label><div class="field"><input type="text" data-f="${f}" value="${esc(d[f])}" placeholder="${esc(ph)}"></div>`;
const ratingRow = d => choice('rating', d.rating, [['good', '\u{1F60A} Good'], ['ok', '\u{1F610} Okay'], ['bad', '\u{1F623} Hard']], false, 'rating');

const stepText = (v, unit) => (v > 0 ? `${v}${unit ? ' ' + unit : ''}` : '\u2013');
function stepper(f, d, { step = 1, unit = '', start, max, label = '' } = {}) {
  const v = Number(d[f]) || 0;
  return `<div class="stepper" data-unit="${unit}" data-start="${start ?? step}" ${max ? `data-max="${max}"` : ''}>
    <button class="stp" data-step="${f}" data-delta="${-step}" aria-label="Less ${esc(label)}">&minus;</button>
    <span class="val" aria-live="polite">${stepText(v, unit)}</span>
    <button class="stp" data-step="${f}" data-delta="${step}" aria-label="More ${esc(label)}">+</button></div>`;
}
const hrow = (icon, label, control, sub = '') => `<div class="hrow"><span class="hico">${icon}</span>
  <div class="hlab"><b>${label}</b>${sub ? `<small>${sub}</small>` : ''}</div>${control}</div>`;
const stepRow = (icon, label, f, d, opts = {}, sub = '') => hrow(icon, label, stepper(f, d, Object.assign({ label }, opts)), sub);
const switchRow = (icon, label, f, d, sub = '') => hrow(icon, label,
  `<button class="switch${d[f] ? ' on' : ''}" role="switch" aria-checked="${!!d[f]}" aria-label="${esc(label)}" data-toggle="${f}"><i></i></button>`, sub);

function viceRow(icon, label, f, countField, countLabel, d) {
  return `<div class="vice">${hrow(icon, label, choice(f, d[f], [['no', 'No'], ['yes', 'Yes']], false, 'vicerow'))}
    ${d[f] === 'yes' ? hrow('', countLabel, stepper(countField, d, { step: 1, label: countLabel })) : ''}</div>`;
}

const fold = (title, body, open = true, id = '') => `<details class="card fold"${id ? ` id="${id}"` : ''}${open ? ' open' : ''}><summary>${title}</summary>${body}</details>`;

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

function weekCard(domain, t, goalKeys, title = 'This week') {
  const facts = L.weekFacts(db.days, L.mondayOf(t), t, domain);
  const prog = weekProgress(t).filter(r => goalKeys.includes(r.key));
  return `<div class="card"><h2>${title}</h2>
    ${facts.map(([k, v]) => `<div class="stat"><span>${k}</span><b>${v}</b></div>`).join('')}
    ${prog.map(barRow).join('')}</div>`;
}

const habitById = id => L.HABITS.find(h => h.id === id);
const neutralOfHabit = id => d => L.neutralFor(habitById(id), d);
// Career is an effort item: any skip covers it unless the focus was done.
const careerNeutral = d => !!L.skipMode(d) && !((d.careerMin || 0) >= 30);

function streakRow(name, ok, neutral) {
  const s = L.streakInfo(db.days, today(), ok, neutral);
  return `<div class="stat"><span>${name}</span><b><span class="big">${s.current}</span> <small class="note">best ${s.best}</small></b></div>`;
}
const streakCard = (name, ok, neutral) => `<div class="card"><h2>Streak</h2>${streakRow(name, ok, neutral)}
  <p class="note">One missed day does not break a streak. Two in a row do.</p></div>`;

function heatCard(track) {
  const cells = L.heatmap(db.days, today(), track, 12);
  return fold('Last 12 weeks', `<div class="heat" role="img" aria-label="Daily ${track} activity for the last 12 weeks">
      ${cells.map(c => `<i class="${c.future ? 'f' : c.level === null ? 'n' : 'l' + c.level}" title="${c.date}"></i>`).join('')}
    </div>
    <p class="note">Each column is a week, Monday at the top. Darker means more. Grey means nothing logged.</p>`);
}

/* ---------- habit heatmap across all aspects ---------- */
function matrixCard() {
  const count = matrixWeeks * 7, rows = L.habitMatrix(db.days, today(), count);
  return fold('Habit heatmap', `
    <div class="chips">${[2, 4, 8, 12].map(w => `<button class="chip${w === matrixWeeks ? ' on' : ''}" data-weeks="${w}">${w} weeks</button>`).join('')}</div>
    ${rows.map(r => `<div class="mxrow">
      <div class="mxlab"><span>${r.icon} ${r.label}</span><small>${r.rate === null ? 'no data yet' : Math.round(r.rate * 100) + '% of days'} &middot; streak ${r.streak}</small></div>
      <div class="mxstrip" style="--cols:${count}" role="img" aria-label="${r.label}, last ${matrixWeeks} weeks">${r.cells.map(c => `<i class="${c.skip ? 's' : c.level === null ? 'n' : 'l' + c.level}" title="${c.date}${c.skip ? ' (day off)' : ''}"></i>`).join('')}</div></div>`).join('')}
    <div class="mxaxis"><span>${shift(today(), -(count - 1))}</span><span>today</span></div>
    <p class="note">Darker is better. Grey means nothing recorded. Striped means a skipped day: a Light day only for the effort habits, a Day off for most. Smoke-free and alcohol-free are dark on days you answered No.</p>`);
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
const recentCard = (domain, openTab, title) => fold(title, recentList(domain, openTab), false);

/* ---------- calendar ---------- */
const GLYPH = { done: '&#10003;', rest: '&#9675;', skip: '&#10005;' };

function calendarCard() {
  const sel = cur(), now = new Date(today() + 'T12:00:00');
  const cm = calMonth || { y: now.getFullYear(), m: now.getMonth() };
  const atNow = cm.y === now.getFullYear() && cm.m === now.getMonth();
  const title = new Date(cm.y, cm.m, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
  const cells = L.monthGrid(cm.y, cm.m).flat().map(({ date, inMonth }) => {
    const mk = L.dayMarkers(day(date), photoIds(date).length), future = date > today();
    const cls = ['day', inMonth ? '' : 'out', date === today() ? 'today' : '', date === sel ? 'sel' : '', mk.rating ? 'r-' + mk.rating : '',
      !mk.logged && !future && inMonth ? 'missed' : '', future ? 'future' : ''].filter(Boolean).join(' ');
    const words = [mk.rating && L.RATING_NAMES[mk.rating], mk.workout && { done: 'workout done', rest: 'planned rest', skip: 'workout skipped' }[mk.workout],
      mk.journal && 'journal written', mk.photos && 'photo'].filter(Boolean).join(', ');
    return `<button class="${cls}" data-open="${date}" data-opentab="home" ${future ? 'disabled' : ''} aria-label="${niceDate(date)}${words ? ': ' + words : ''}">
      <span class="n">${Number(date.slice(8))}</span><span class="g">${mk.workout ? GLYPH[mk.workout] : ''}</span>
      <span class="dots">${mk.journal ? '<b class="dj"></b>' : ''}${mk.photos ? '<b class="dp"></b>' : ''}</span></button>`;
  }).join('');
  return fold('Calendar', `<div class="calhead">
      <button class="chip" id="prevMonth" aria-label="Previous month">&lsaquo;</button>
      <h3>${title}</h3>
      <button class="chip" id="nextMonth" aria-label="Next month" ${atNow ? 'disabled' : ''}>&rsaquo;</button></div>
    <div class="cal" role="group" aria-label="${title}">
      ${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(n => `<span class="dow">${n}</span>`).join('')}${cells}</div>
    <p class="legend"><span class="sw r-good"></span>Good <span class="sw r-ok"></span>Okay <span class="sw r-bad"></span>Hard
      &nbsp; &#10003; workout &nbsp; &#9675; rest &nbsp; &#10005; skipped</p>
    <p class="legend"><b class="dj"></b>Journal <b class="dp"></b>Photo &nbsp; Dashed border: nothing logged</p>
    ${atNow ? '' : '<button class="btn alt" id="thisMonth">Back to this month</button>'}`);
}

function dayDetailCard(t) {
  const d = day(t), ids = photoIds(t), qa = L.QUESTIONS.filter(q => d[q.id] && d[q.id].trim());
  if (!qa.length && !ids.length && !d.journal && !(d.exercises || []).length) return '';
  return `<div class="card"><h2>${dayLabel(t)}, in detail</h2>
    ${(d.exercises || []).length ? `<h3>Exercises</h3><p>${d.exercises.map(esc).join(', ')}</p>` : ''}
    ${ids.length ? `<h3>Photos</h3><div class="thumbs">${ids.map(id => thumb(id, t)).join('')}</div>` : ''}
    ${qa.map(q => `<h3>${q.title}</h3><p class="qa">${esc(d[q.id])}</p>`).join('')}
    ${d.journal ? `<h3>Note</h3><p class="qa">${esc(d.journal)}</p>` : ''}</div>`;
}

/* ---------- screens ---------- */
function tile(domain, tabName, title, icon, d) {
  const f = L.describeDomain(d, domain);
  return `<article class="tile${f.length ? '' : ' empty'}" data-go="${tabName}" role="button" tabindex="0">
    <h3><span>${icon}</span> ${title}</h3><div>${f.length ? f.slice(0, 3).map(esc).join('<br>') : '<span class="note">Not logged</span>'}</div></article>`;
}

const userName = () => (db.settings.name === undefined ? 'Utkarsh' : String(db.settings.name).trim());

const DOW1 = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

// Last 7 days as dots. Tap one to open that day and fix it.
function dayStrip(sel) {
  const days = [...Array(7)].map((_, i) => shift(today(), i - 6));
  return `<div class="strip" role="group" aria-label="Last 7 days">${days.map(k => {
    const d = day(k), mk = L.dayMarkers(d, photoIds(k).length), sc = L.habitScore(d);
    const cls = ['sd', mk.logged ? 'logged' : 'missed', d.rough ? 'rough' : '', L.skipMode(d) ? 'skip-' + L.skipMode(d) : '', sc.total > 0 && sc.done === sc.total ? 'gold' : '', k === sel ? 'sel' : '', k === today() ? 'today' : ''].filter(Boolean).join(' ');
    const w = new Date(k + 'T12:00:00').getDay();
    return `<button class="${cls}" data-open="${k}" data-opentab="home" aria-label="${niceDate(k)}${mk.logged ? ', logged' : ', nothing logged'}${d.rough ? ', rough day' : ''}${L.skipMode(d) === 'hard' ? ', day off' : L.skipMode(d) === 'lite' ? ', light day' : ''}"><small>${DOW1[w]}</small><i></i></button>`;
  }).join('')}</div>`;
}

function skipCard(d, isToday) {
  const mode = L.skipMode(d);
  const sub = mode === 'lite' ? 'Workouts, running, meditation and reading are skipped. Sleep, eating, smoking and drinking still count.'
    : mode === 'hard' ? 'Nothing is expected. A cigarette or drink you log still counts.'
    : 'Rough on energy or time? Light day skips the heavy things. Day off skips everything.';
  return `<div class="card skipcard${mode ? ' on' : ''}"><h2>${isToday ? 'Not today' : 'Skip this day'}</h2>
    ${choice('skip', mode, [['lite', '\u{1F324}\uFE0F Light day'], ['hard', '\u{1F6CF}\uFE0F Day off']], false, 'status')}
    <p class="note">${sub}</p></div>`;
}

function memoryCard() {
  const m = L.onThisDay(db.days, today());
  if (!m) return '';
  const face = m.mood ? FACES[m.mood - 1] : '';
  const bits = [m.feelings.length ? m.feelings.join(', ').toLowerCase() : '', m.line, m.win ? 'Win: ' + m.win : ''].filter(Boolean);
  return `<div class="card memory" data-open="${m.date}" data-opentab="home" role="button" tabindex="0">
    <h2>On this day, ${m.label}</h2>
    <div class="memrow"><span class="memface">${face}</span><div><small class="note">${niceDate(m.date)}</small>${bits.length ? '<div>' + bits.map(esc).join(' &middot; ') + '</div>' : ''}</div></div></div>`;
}

function heroInner(t) {
  const sc = L.habitScore(day(t)), frac = sc.total ? sc.done / sc.total : 0, R = 34, C = 2 * Math.PI * R, isToday = t === today();
  const hr = new Date().getHours();
  const nm = userName();
  const title = isToday ? (hr < 12 ? 'Good morning' : hr < 18 ? 'Good afternoon' : 'Good evening') + (nm ? ', ' + esc(nm) : '') : niceDate(t);
  const mode = L.skipMode(day(t)), off = mode === 'hard', lite = mode === 'lite';
  const line = off ? 'Day off. Nothing is expected today.' : lite ? 'Light day. Just sleep, eating, smoking and drinking.' : sc.done === 0 ? 'Tap a habit below to get going.' : sc.done === sc.total ? 'Every habit done. Nice work.'
    : `${sc.total - sc.done} ${isToday ? 'to go today' : 'not done'}.`;
  return `<svg class="ring" viewBox="0 0 80 80" role="img" aria-label="${off ? 'Day off' : sc.done + ' of ' + sc.total + ' habits done'}">
      <circle class="rb" cx="40" cy="40" r="${R}"/>
      <circle class="rf" cx="40" cy="40" r="${R}" stroke-dasharray="${(C * frac).toFixed(1)} ${C.toFixed(1)}"/>
      <text x="40" y="45" text-anchor="middle">${off ? '\u2013' : sc.done + '/' + sc.total}</text></svg>
    <div class="herotxt"><div class="greet">${title}</div><div class="note">${off || lite ? line : `${sc.done} of ${sc.total} habits done. ${line}`}</div></div>`;
}

const fmtSteps = n => Number(n).toLocaleString('en-US');

// Applies steps and sleep read from the Dropbox health inbox. A sleep value you entered yourself is never replaced.
function applyHealth(updates) {
  let n = 0;
  for (const [date, v] of Object.entries(updates || {})) {
    if (date > today()) continue;
    const d = (db.days[date] = db.days[date] || {});
    let changed = false;
    if (v.steps !== undefined && d.steps !== v.steps) { d.steps = v.steps; changed = true; }
    if (v.sleep !== undefined && (d.sleep === undefined || d.sleepAuto) && d.sleep !== v.sleep) { d.sleep = v.sleep; d.sleepAuto = true; changed = true; }
    if (changed) { touch(date); n++; }
  }
  if (n) { sync.healthLast = Date.now(); saveSync(); save(db); }
  return n;
}

function habitsCard(d) {
  return `<div class="card"><h2>Daily habits</h2>
    ${switchRow('\u{1F305}', 'Morning exercise', 'morning', d)}
    ${stepRow('\u{1F4D6}', 'Reading', 'readMin', d, { step: 10, unit: 'min' })}
    ${stepRow('\u{1F9D8}', 'Meditation', 'medMin', d, { step: 5, unit: 'min' })}
    ${stepRow('\u{1F3C3}', 'Running', 'runKm', d, { step: 0.5, unit: 'km' })}
    ${d.steps ? hrow('\u{1F45F}', 'Steps', `<span class="statval">${fmtSteps(d.steps)}</span>`, 'from your watch') : ''}
    ${stepRow('\u{1F634}', 'Sleep last night', 'sleep', d, { step: 0.5, unit: 'h', start: 7, max: 14 }, d.sleepAuto ? 'from your watch' : '')}
    ${viceRow('\u{1F6AC}', 'Did you smoke?', 'smoked', 'smokeN', 'How many?', d)}
    ${viceRow('\u{1F37A}', 'Did you drink alcohol?', 'drank', 'drinkN', 'How many drinks?', d)}
  </div>`;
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
  ${dayStrip(t)}
  <div class="card hero${L.habitScore(d).total > 0 && L.habitScore(d).done === L.habitScore(d).total ? ' gold' : ''}" id="hero">${heroInner(t)}</div>
  ${skipCard(d, isToday)}
  ${isToday ? memoryCard() : ''}
  ${isToday ? syncBanner() : ''}
  ${isToday && why ? `<div class="card focus"><h2>My why</h2><div>${esc(why)}</div></div>` : ''}
  ${isToday && focus ? `<div class="card focus"><h2>This week's focus</h2><div>${esc(focus)}</div></div>` : ''}
  ${isToday && d.rough ? minimumCard() : ''}
  ${habitsCard(d)}
  <div class="card"><h2>${isToday ? 'How is today' : 'How was the day'}</h2>${ratingRow(d)}</div>
  <div class="tiles">
    ${tile('workout', 'workout', 'Workout', '\u{1F3CB}\uFE0F', d)}${tile('eating', 'eating', 'Eating', '\u{1F957}', d)}
    ${tile('career', 'career', 'Career', '\u{1F4BC}', d)}${tile('mood', 'motivation', 'Motivation', '\u2728', d)}
  </div>
  ${dayDetailCard(t)}
  ${matrixCard()}
  ${calendarCard()}
  ${progressCard(t)}
  ${fold('Habits this week', weekCard('habits', t, [], '').replace('<h2></h2>', ''), false)}
  ${fold('Days', `<p class="note">${keys.length ? `${keys.length} day${keys.length === 1 ? '' : 's'} logged since ${keys[0]}. Tap a day to open or fix it.` : 'Nothing logged yet.'}</p>
    ${dates.map(k => {
      const f = L.describeDay(day(k));
      return `<article class="hist${f.length ? '' : ' empty'}" data-open="${k}" data-opentab="home" role="button" tabindex="0">
        <div class="hhead"><b>${dayLabel(k)}</b><span class="note">${k}</span></div>
        ${f.length ? `<div>${f.map(esc).join(' &middot; ')}</div>` : '<div class="note">Nothing logged. Tap to add.</div>'}</article>`;
    }).join('')}
    ${more ? '<button class="btn alt" id="moreHistory">Show older days</button>' : ''}`, false)}
`;
  bindSync();
}

const mb = n => (n >= 1e6 ? (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB');
const daysSince = k => Math.floor((new Date(today() + 'T12:00:00') - new Date(k + 'T12:00:00')) / 864e5);

// Shown at the top of Home while sync is off, needs a passphrase, or has hit a problem.
function syncBanner() {
  const logged = Object.keys(db.days).some(k => Object.keys(db.days[k]).length);
  if (!syncConnected()) {
    if (!logged) return '';
    return `<div class="card warn"><h2>Sync is off</h2>
      <p>Your entries and photos live only in this browser. Turn on sync to keep them safe automatically.</p>
      <button class="btn" id="syncSetup">Set up sync</button></div>`;
  }
  if (syncInfo.state === 'needs-passphrase') {
    return `<div class="card warn"><h2>One more step</h2><p>Enter your passphrase to start syncing on this phone.</p>
      <button class="btn" id="syncSetup">Enter passphrase</button></div>`;
  }
  if (syncInfo.state === 'error') {
    return `<div class="card warn"><h2>Sync problem</h2><p>${esc(syncInfo.error)}</p><button class="btn" id="bnRetry">Try again</button></div>`;
  }
  return '';
}

function manualBackupBody() {
  const last = db.settings.lastBackup, age = last ? daysSince(last) : null;
  const status = last ? `Last backup: ${age === 0 ? 'today' : age + ' day' + (age === 1 ? '' : 's') + ' ago'} (${last}).` : 'No backup yet.';
  const nPhotos = Object.values(db.photos).reduce((a, l) => a + l.length, 0);
  return `<p class="note">A one-tap file with your entries and every photo as a normal image, for a copy of your own. It opens the share sheet. Choose <b>Save to Files</b>.</p>
    <p><b>${status}</b></p>
    ${preparing ? '<p class="note">Preparing your backup&hellip;</p>' : prepared
    ? `<p class="note">Ready: ${prepared.photos} photo${prepared.photos === 1 ? '' : 's'}, ${mb(prepared.size)}.</p>
       <button class="btn" id="shareBackup">Save to Files</button>
       <button class="btn alt" id="dlBackup">Download instead</button>`
    : `<button class="btn" id="prepBackup">Prepare backup (${nPhotos} photo${nPhotos === 1 ? '' : 's'})</button>`}
    <button class="btn alt" id="imp">Restore from a backup file</button>
    <input type="file" id="file" accept=".zip,.json,application/zip,application/json" hidden>
    <p class="note">Restoring replaces the entries on this phone with the ones in the file, and adds its photos.</p>
    <button class="btn alt" id="csv">Export CSV for insights</button>
    <h3>Storage on this phone</h3>
    <p class="note" id="storageStatus">Checking&hellip;</p>
    <button class="btn alt" id="persist">Ask Safari to keep my data</button>`;
}

/* ---------- side drawer: sync, lock and backup ---------- */
let drawerEl = null;

let weightRange = 90;
const WRANGES = [[30, '1M'], [90, '3M'], [365, '1Y'], [0, 'All']];

function weightBody() {
  const series = L.weightSeries(db.days, today(), weightRange || null), st = L.weightStats(series);
  const chips = `<div class="chips">${WRANGES.map(([n, l]) => `<button class="chip${n === weightRange ? ' on' : ''}" data-wr="${n}">${l}</button>`).join('')}</div>`;
  if (!st) return `${chips}<p class="note">No weight entries in this range. Add one on the Workout tab and the line appears here.</p>`;
  const ch = st.change > 0 ? '+' + st.change : String(st.change);
  return `${chips}<canvas id="wc" width="640" height="280" role="img" aria-label="Weight line graph"></canvas>
    <div class="wstats"><div><b>${st.latest}</b><small>Latest kg</small></div><div><b>${series.length > 1 ? ch : '\u2013'}</b><small>Change</small></div>
    <div><b>${st.min}</b><small>Lowest</small></div><div><b>${st.max}</b><small>Highest</small></div></div>
    <p class="note">${st.count} entr${st.count === 1 ? 'y' : 'ies'} in this range. <span style="color:#e0a458">Amber dashed</span> is your goal, <span style="color:#9ff5e0">pale line</span> is the 7 day average.</p>
    ${goalBody(st.latest)}`;
}

function goalKg() { return L.parseWeight(db.settings.goalKg); }

function goalNoteText(latest) {
  const g = goalKg();
  if (g === undefined) return 'Set a goal weight to draw a target line.';
  const diff = Math.round((latest - g) * 10) / 10;
  return diff === 0 ? 'You are at your goal.' : `${Math.abs(diff)} kg ${diff > 0 ? 'to lose' : 'to gain'} to reach ${g} kg.`;
}

function goalBody(latest) {
  return `<label for="goalIn">Goal weight (kg)</label>
    <div class="field unit" data-unit="kg"><input id="goalIn" type="text" inputmode="decimal" autocomplete="off" data-s="goalKg" value="${esc(db.settings.goalKg ?? '')}" placeholder="e.g. 70" aria-label="Goal weight in kg"></div>
    <p class="note" id="goalNote">${goalNoteText(latest)}</p>`;
}

function drawWeight() {
  const c = drawerEl && drawerEl.querySelector('#wc'); if (!c || !c.getContext) return;
  const series = L.weightSeries(db.days, today(), weightRange || null); if (!series.length) return;
  const g = c.getContext('2d'), W = c.width, H = c.height, padL = 44, padR = 14, padT = 14, padB = 28;
  const kgs = series.map(p => p.kg), goal = goalKg();
  if (goal !== undefined) kgs.push(goal);
  let lo = Math.min(...kgs), hi = Math.max(...kgs);
  if (hi - lo < 2) { lo -= 1; hi += 1; }
  const m = (hi - lo) * 0.15; lo -= m; hi += m;
  const dayN = d => Math.round(Date.parse(d + 'T00:00:00Z') / 86400000);
  const x0 = dayN(series[0].date), span = Math.max(1, dayN(series[series.length - 1].date) - x0);
  const X = p => series.length === 1 ? (padL + W - padR) / 2 : padL + (dayN(p.date) - x0) / span * (W - padL - padR);
  const Y = v => padT + (hi - v) / (hi - lo) * (H - padT - padB);
  g.clearRect(0, 0, W, H);
  g.font = '20px -apple-system, system-ui, sans-serif'; g.fillStyle = '#8aa0b2'; g.strokeStyle = '#243445'; g.lineWidth = 1;
  for (let i = 0; i < 4; i++) {
    const v = lo + (hi - lo) * i / 3, y = Y(v);
    g.beginPath(); g.moveTo(padL, y); g.lineTo(W - padR, y); g.stroke();
    g.textAlign = 'right'; g.fillText(v.toFixed(1), padL - 6, y + 6);
  }
  g.textAlign = 'left'; g.fillText(series[0].date.slice(5), padL, H - 6);
  g.textAlign = 'right'; g.fillText(series[series.length - 1].date.slice(5), W - padR, H - 6);
  const grad = g.createLinearGradient(0, padT, 0, H - padB);
  grad.addColorStop(0, 'rgba(63,181,160,.35)'); grad.addColorStop(1, 'rgba(63,181,160,0)');
  if (series.length > 1) {
    g.beginPath(); series.forEach((p, i) => (i ? g.lineTo(X(p), Y(p.kg)) : g.moveTo(X(p), Y(p.kg))));
    g.lineTo(X(series[series.length - 1]), H - padB); g.lineTo(X(series[0]), H - padB); g.closePath(); g.fillStyle = grad; g.fill();
    g.beginPath(); series.forEach((p, i) => (i ? g.lineTo(X(p), Y(p.kg)) : g.moveTo(X(p), Y(p.kg))));
    g.strokeStyle = '#3fb5a0'; g.lineWidth = 4; g.lineJoin = 'round'; g.stroke();
  }
  if (goal !== undefined) {
    g.save(); g.setLineDash([10, 8]); g.strokeStyle = '#e0a458'; g.lineWidth = 2.5;
    g.beginPath(); g.moveTo(padL, Y(goal)); g.lineTo(W - padR, Y(goal)); g.stroke(); g.restore();
  }
  if (series.length > 2) {
    const avg = L.movingAverage(series);
    g.beginPath(); avg.forEach((p, i) => (i ? g.lineTo(X(p), Y(p.kg)) : g.moveTo(X(p), Y(p.kg))));
    g.strokeStyle = '#9ff5e0'; g.lineWidth = 2; g.globalAlpha = 0.7; g.stroke(); g.globalAlpha = 1;
  }
  series.forEach((p, i) => {
    g.beginPath(); g.arc(X(p), Y(p.kg), i === series.length - 1 ? 7 : 4.5, 0, 7);
    g.fillStyle = i === series.length - 1 ? '#e0a458' : '#3fb5a0'; g.fill();
  });
}

function healthBody() {
  const last = sync.healthLast ? new Date(sync.healthLast).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : null;
  return `<p class="note">Your watch app writes steps and sleep to Apple Health. An iPhone Shortcut copies them to a Dropbox folder, and Ascent picks them up on its next sync. It needs Dropbox sync on.</p>
    <p><b>${last ? 'Last received: ' + last : syncConnected() ? 'Nothing received yet.' : 'Turn on Dropbox sync first.'}</b></p>
    <details class="q"><summary><b>One-time setup (about 5 minutes)</b></summary>
    <ol class="steps">
      <li>In your watch app (Noise: NoiseFit), allow it to share steps and sleep with Apple Health.</li>
      <li>Open <b>Shortcuts</b>, then <b>Automation</b>, then <b>+</b>, then <b>Time of Day</b>. Pick about 11 pm, Daily, and <b>Run Immediately</b>.</li>
      <li>Add <b>Find Health Samples</b> for Steps, start date is today. Add <b>Calculate Statistics</b>, Sum.</li>
      <li>Add <b>Find Health Samples</b> for Sleep, asleep values only, from yesterday evening. Add <b>Calculate Statistics</b>, Sum of duration, in hours.</li>
      <li>Add a <b>Dictionary</b> with keys <b>steps</b> (the steps sum) and <b>sleep</b> (the hours).</li>
      <li>Add <b>Save File</b> to <b>Dropbox, Apps, your Ascent app, health-inbox</b>. Name it today's date as <b>yyyy-MM-dd.json</b> and turn on Overwrite.</li>
      <li>Run the shortcut once by hand, then open Ascent. Steps and sleep appear on Home.</li>
    </ol>
    <p class="note">Sleep you enter yourself is never replaced.</p></details>`;
}

function drawerHtml() {
  return `<aside class="drawer" role="dialog" aria-modal="true" aria-label="Menu">
    <div class="dhead"><h2>Menu</h2><button class="chip" data-close aria-label="Close">&times;</button></div>
    <div class="card"><h2>Weight</h2>${weightBody()}</div>
    <div class="card"><h2>Your name</h2><label for="nameIn">Shown in the greeting</label>
      <div class="field"><input id="nameIn" type="text" data-s="name" value="${esc(userName())}" placeholder="Your name" maxlength="30" autocomplete="off"></div></div>
    <div class="card"><h2>Sync with Dropbox</h2>${syncBody()}</div>
    <div class="card"><h2>Watch steps and sleep</h2>${healthBody()}</div>
    <div class="card"><h2>App lock</h2>${lockBody()}</div>
    <div class="card"><h2>Manual backup</h2>${manualBackupBody()}</div>
  </aside>`;
}

function bindDrawer() {
  $('#csv').onclick = () => download(`ascent-${today()}.csv`, csv(), 'text/csv');
  $('#imp').onclick = () => $('#file').click();
  $('#file').onchange = async e => {
    try { await importFile(e.target.files[0]); draw(); alert('Restored.'); } catch (err) { alert('Could not restore that file: ' + (err && err.message ? err.message : 'not an Ascent backup')); }
  };
  [['prepBackup', prepareBackup], ['shareBackup', shareBackup], ['dlBackup', downloadPrepared]].forEach(([id, fn]) => {
    const el = $('#' + id);
    if (el) el.onclick = () => fn();
  });
  bindSync();
  bindLock();
  drawWeight();
  $('#persist').onclick = () => askPersist();
  updateStorageStatus();
}

// Redraws the drawer in place, keeping its scroll position.
function paintDrawer() {
  if (!drawerEl) return;
  const old = drawerEl.querySelector('.drawer');
  const top = old ? old.scrollTop : 0;
  drawerEl.innerHTML = drawerHtml();
  bindDrawer();
  const fresh = drawerEl.querySelector('.drawer');
  if (fresh && top) fresh.scrollTop = top;
}

function openDrawer() {
  if (drawerEl) { paintDrawer(); return; }
  drawerEl = document.createElement('div');
  drawerEl.className = 'drawerwrap';
  // Taps inside the drawer do not reach the screen's own listener, so the drawer handles the ones it needs.
  drawerEl.oninput = e => {
    const t = e.target;
    if (t.dataset && t.dataset.s) { db.settings[t.dataset.s] = t.value; touchOther(); save(db);
      if (t.dataset.s === 'goalKg') { drawWeight(); const n = drawerEl.querySelector('#goalNote'), s = L.weightStats(L.weightSeries(db.days, today(), weightRange || null)); if (n && s) n.textContent = goalNoteText(s.latest); } const h = $('#hero'); if (h && tab === 'home') h.innerHTML = heroInner(cur()); }
  };
  drawerEl.onclick = e => {
    if (e.target === drawerEl || e.target.closest('[data-close]')) return closeDrawer();
    const wr = e.target.closest('[data-wr]');
    if (wr) { weightRange = Number(wr.dataset.wr); return paintDrawer(); }
    const la = e.target.closest('[data-after]');
    if (la) setAutoLock(Number(la.dataset.after));
  };
  document.body.appendChild(drawerEl);
  paintDrawer();
}

function closeDrawer() {
  if (drawerEl) drawerEl.remove();
  drawerEl = null;
}

// The dot on the menu button: green when synced, amber when sync is off, red when it needs attention.
function paintMenuDot() {
  const b = $('#menuBtn');
  if (!b) return;
  const state = syncInfo.state === 'error' || syncInfo.state === 'needs-passphrase' ? 'err' : syncConnected() ? 'ok' : 'warn';
  b.className = 'menubtn ' + state;
}

/* ---------- PIN lock ---------- */
// A screen lock for the app. It keeps people who pick up your unlocked phone out of your entries.
// It is not encryption: the iPhone passcode and the Dropbox passphrase do that work.
const LOCK_KEY = 'ascent-lock-v1';
const lockCfg = () => JSON.parse(localStorage.getItem(LOCK_KEY) || 'null');
const saveLock = c => localStorage.setItem(LOCK_KEY, JSON.stringify(c));
let lockOverlay = null, lockEntry = '', lockMsg = '', hiddenAt = 0;

function lockHtml() {
  const cfg = lockCfg() || { len: 4 };
  const dots = Array.from({ length: cfg.len }, (_, i) => `<i class="${i < lockEntry.length ? 'on' : ''}"></i>`).join('');
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del']
    .map(k => (k === '' ? '<span></span>' : `<button data-k="${k}" aria-label="${k === 'del' ? 'Delete' : k}">${k === 'del' ? '&#9003;' : k}</button>`)).join('');
  return `<div class="lockbox"><h2>Ascent</h2><p class="note">Enter your PIN</p>
    <div class="pindots" aria-live="polite">${dots}</div>
    <p class="problem${lockMsg ? '' : ' hide'}">${esc(lockMsg)}</p>
    <div class="keypad">${keys}</div>
    <button class="linkbtn" data-k="forgot">Forgot PIN?</button></div>`;
}
const paintLock = () => { if (lockOverlay) lockOverlay.innerHTML = lockHtml(); };

function lockApp() {
  if (lockOverlay || !lockCfg()) return;
  lockEntry = ''; lockMsg = '';
  lockOverlay = document.createElement('div');
  lockOverlay.className = 'lockscreen';
  lockOverlay.setAttribute('role', 'dialog');
  lockOverlay.setAttribute('aria-modal', 'true');
  lockOverlay.setAttribute('aria-label', 'Enter your PIN');
  lockOverlay.onclick = e => { const b = e.target.closest('[data-k]'); if (b) pressKey(b.dataset.k); };
  document.body.appendChild(lockOverlay);
  paintLock();
}

function unlockApp() {
  if (lockOverlay) lockOverlay.remove();
  lockOverlay = null; lockEntry = ''; lockMsg = '';
}

async function pressKey(k) {
  if (k === 'forgot') return forgotPin();
  const cfg = lockCfg();
  if (!cfg) return unlockApp();
  const wait = (cfg.until || 0) - Date.now();
  if (wait > 0) { lockMsg = `Too many tries. Try again in ${Math.ceil(wait / 1000)} seconds.`; return paintLock(); }
  if (k === 'del') lockEntry = lockEntry.slice(0, -1);
  else if (lockEntry.length < cfg.len) lockEntry += k;
  lockMsg = '';
  if (lockEntry.length < cfg.len) return paintLock();
  const entered = lockEntry;
  lockEntry = '';
  if (await LK.verify(entered, cfg)) { cfg.fails = 0; cfg.until = 0; saveLock(cfg); return unlockApp(); }
  cfg.fails = (cfg.fails || 0) + 1;
  const delay = LK.delayFor(cfg.fails);
  cfg.until = delay ? Date.now() + delay : 0;
  saveLock(cfg);
  const left = 5 - cfg.fails;
  lockMsg = delay ? `Too many tries. Try again in ${Math.ceil(delay / 1000)} seconds.` : `Wrong PIN. ${left} ${left === 1 ? 'try' : 'tries'} left before a short wait.`;
  paintLock();
}

// There is no way round the PIN, on purpose. The only way out is to erase this phone's copy,
// including the Dropbox sign-in, so a lost PIN cannot be used to read anything.
async function forgotPin() {
  if (!confirm('Erase everything on this phone and start fresh? Your entries, photos and Dropbox sign-in are removed from this phone. Whatever is already in Dropbox stays there, and you can bring it back by signing in again.')) return;
  if (!confirm('Last check. This cannot be undone on this phone.')) return;
  for (const ids of Object.values(db.photos)) for (const id of ids) await P.remove(id);
  [KEY, SYNC_KEY, LOCK_KEY].forEach(k => localStorage.removeItem(k));
  location.reload();
}

async function setPin() {
  const a = $('#lkPin').value, b = $('#lkPin2').value;
  if (!LK.validPin(a)) { alert('Use 4 to 8 digits.'); return; }
  if (a !== b) { alert('The two PINs do not match.'); return; }
  saveLock(await LK.makeLock(a));
  alert('PIN lock is on. It asks for your PIN the next time you open the app, or tap Lock now.');
  draw();
}

async function removePin() {
  const cfg = lockCfg();
  if (!cfg) return;
  if (!(await LK.verify($('#lkCurrent').value, cfg))) { alert('That is not your current PIN.'); return; }
  localStorage.removeItem(LOCK_KEY);
  draw();
}

function setAutoLock(seconds) {
  const cfg = lockCfg();
  if (!cfg) return;
  cfg.after = seconds; saveLock(cfg); draw();
}

function lockBody() {
  const cfg = lockCfg();
  if (!cfg) {
    return `<p class="note">A PIN screen when you open the app and after it has been in the background. It keeps people who pick up your unlocked phone out of your entries. It is not encryption: the iPhone passcode and your Dropbox passphrase do that work.</p>
      <label for="lkPin">New PIN (4 to 8 digits)</label>
      <input type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" id="lkPin" autocomplete="off">
      <label for="lkPin2">Type it again</label>
      <input type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" id="lkPin2" autocomplete="off">
      <button class="btn" id="lkSet">Turn on PIN lock</button>`;
  }
  const opts = [[0, 'Right away'], [60, 'After 1 min'], [300, 'After 5 min']];
  return `<p><b>PIN lock is on.</b></p>
    <label>Ask for the PIN when the app comes back from the background</label>
    <div class="row">${opts.map(([s, t]) => `<button data-after="${s}" class="${(cfg.after ?? 60) === s ? 'sel' : ''}">${t}</button>`).join('')}</div>
    <p class="note">Right away also locks while you pick a photo, because choosing one leaves the app for a moment.</p>
    <button class="btn" id="lkNow">Lock now</button>
    <label for="lkCurrent">To turn it off, enter your current PIN</label>
    <input type="password" inputmode="numeric" pattern="[0-9]*" maxlength="8" id="lkCurrent" autocomplete="off">
    <button class="btn alt" id="lkRemove">Turn off PIN lock</button>
    <p class="note">If you forget the PIN, the only way in is to erase this phone's copy from the lock screen and bring your data back from Dropbox.</p>`;
}

function bindLock() {
  [['lkSet', setPin], ['lkRemove', removePin], ['lkNow', lockApp]].forEach(([id, fn]) => {
    const el = $('#' + id);
    if (el) el.onclick = () => fn();
  });
}

/* ---------- Dropbox sync ---------- */
const syncConnected = () => !!(sync.tokens && sync.tokens.refresh);
const redirectUri = () => location.origin + location.pathname.replace(/index\.html$/, '');
const typing = () => { const a = document.activeElement; return !!(a && /^(INPUT|TEXTAREA)$/.test(a.tagName || '')); };

const photoIo = {
  hasPhoto: async id => !!(await P.get(id)),
  getPhoto: async id => new Uint8Array(await (await P.get(id)).arrayBuffer()),
  putPhoto: (id, bytes) => P.put(id, new Blob([bytes], { type: 'image/jpeg' })),
  removePhoto: id => P.remove(id),
};

function dropboxClient() {
  return SY.createDropbox({
    fetch: (...a) => fetch(...a), appKey: sync.appKey, redirectUri: redirectUri(), tokens: sync.tokens,
    onTokens: t => { sync.tokens = t; saveSync(); },
  });
}

function syncText() {
  if (syncInfo.state === 'syncing') return 'Syncing\u2026';
  if (syncInfo.state === 'error') return 'Sync problem: ' + syncInfo.error;
  if (syncInfo.state === 'needs-passphrase') return 'Enter your passphrase to start syncing on this phone.';
  return sync.last
    ? 'Synced ' + new Date(sync.last).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + '.'
    : 'Connected. Not synced yet.';
}
function setSyncStatus() {
  const el = $('#syncStatus');
  if (el) el.textContent = syncText();
  paintMenuDot();
}

// Puts the merged copy in place without queuing another sync.
function applyMerged(m) {
  db.days = m.days; db.settings = m.settings; db.reviews = m.reviews; db.urges = m.urges; db.photos = m.photos; db.meta = m.meta;
  localStorage.setItem(KEY, JSON.stringify(db));
}

async function doSync() {
  if (!syncConnected()) return;
  if (syncing) { syncAgain = true; return; }
  syncing = true;
  syncInfo = { state: 'syncing', error: '', info: null };
  setSyncStatus();
  let redraw = false;
  try {
    const encryption = sync.keyB64 && sync.enc ? { key: await SY.importKey(sync.keyB64), info: sync.enc } : null;
    try { if (applyHealth(await SY.readHealthInbox(dropboxClient()))) redraw = true; } catch (e) { /* the inbox is optional */ }
    const local = { days: db.days, settings: db.settings, reviews: db.reviews, urges: db.urges, photos: db.photos, meta: db.meta };
    const r = await SY.runSync({ dropbox: dropboxClient(), local, encryption, io: photoIo });
    if (r.status === 'needs-passphrase') {
      syncInfo = { state: 'needs-passphrase', error: '', info: r.info };
      redraw = true;
    } else {
      if (r.changedLocal || r.pulled) { applyMerged(r.merged); redraw = true; }
      sync.last = Date.now(); saveSync();
      syncInfo = { state: 'idle', error: '', info: null };
    }
  } catch (e) {
    syncInfo = { state: 'error', error: (e && e.message) || 'could not reach Dropbox', info: null };
    redraw = true;
  }
  syncing = false;
  setSyncStatus();
  if (redraw && !typing()) draw();
  if (syncAgain) { syncAgain = false; scheduleSync(500); }
}

function scheduleSync(ms = 4000) {
  if (!syncConnected()) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => doSync(), ms);
}

async function connectDropbox() {
  const encrypt = $('#ddEncrypt').checked, pass = $('#ddPass').value;
  if (encrypt && pass.length < 6) { alert('Use a passphrase of at least 6 characters.'); return; }
  const verifier = SY.randomString(64), state = SY.randomString(24);
  const pending = { verifier, state };
  if (encrypt) {
    const e = await SY.newEncryption(pass);
    pending.keyB64 = await SY.exportKey(e.key);
    pending.enc = e.info;
  }
  sync.pending = pending;
  saveSync();
  location.href = dropboxClient().authUrl({ state, challenge: await SY.challengeFor(verifier) });
}

// Dropbox sends the browser back here with a one-time code. Trade it for long-lived access.
async function handleOAuthReturn() {
  const q = new URLSearchParams(location.search);
  if (!q.has('code') && !q.has('error')) return;
  const pending = sync.pending;
  history.replaceState(null, '', location.pathname);
  if (q.get('error')) { syncInfo = { state: 'error', error: 'Dropbox sign-in was cancelled.', info: null }; openDrawer(); return; }
  if (!pending || pending.state !== q.get('state')) {
    syncInfo = { state: 'error', error: 'That sign-in did not match. Please try again.', info: null }; openDrawer(); return;
  }
  try {
    await dropboxClient().exchangeCode(q.get('code'), pending.verifier);
    if (pending.keyB64) { sync.keyB64 = pending.keyB64; sync.enc = pending.enc; }
    delete sync.pending;
    saveSync();
    openDrawer();
    draw();
  } catch (e) {
    syncInfo = { state: 'error', error: (e && e.message) || 'Dropbox sign-in failed', info: null };
    openDrawer();
  }
}

function saveAppKey() {
  const k = $('#ddKey').value.trim();
  if (!/^[a-z0-9]{10,20}$/i.test(k)) { alert('That does not look like a Dropbox app key. It is 15 letters and numbers.'); return; }
  sync.appKey = k; saveSync(); draw();
}

async function unlockSync() {
  const key = await SY.openEncryption($('#ddUnlockPass').value, syncInfo.info);
  if (!key) { alert('That passphrase does not match.'); return; }
  sync.keyB64 = await SY.exportKey(key); sync.enc = syncInfo.info; saveSync();
  doSync();
}

function disconnectDropbox() {
  if (!confirm('Disconnect Dropbox on this phone? Your entries and photos stay here and in Dropbox.')) return;
  delete sync.tokens; delete sync.keyB64; delete sync.enc; delete sync.last;
  saveSync();
  syncInfo = { state: 'idle', error: '', info: null };
  draw();
}

const openSyncSection = () => openDrawer();

function syncBody() {
  if (!sync.appKey) {
    return `<p class="note">Sync saves your entries and photos to your own Dropbox by itself, and brings them back on a new phone. Setup takes about 10 minutes and happens once.</p>
      <ol class="steps">
        <li>Make a free account at dropbox.com if you do not have one.</li>
        <li>Open dropbox.com/developers/apps and choose <b>Create app</b>.</li>
        <li>Pick <b>Scoped access</b>, then <b>App folder</b>, and give it any name.</li>
        <li>On the <b>Permissions</b> tab, tick <b>files.content.write</b> and <b>files.content.read</b>, then <b>Submit</b>.</li>
        <li>On the <b>Settings</b> tab, add this Redirect URI exactly, with the final slash: <code class="uri">${esc(redirectUri())}</code></li>
        <li>Copy the <b>App key</b> from the same tab and paste it here.</li>
      </ol>
      <label for="ddKey">Dropbox app key</label>
      <input type="text" id="ddKey" placeholder="Paste the App key" autocapitalize="off" autocorrect="off" spellcheck="false">
      <button class="btn" id="ddSaveKey">Save key</button>`;
  }
  if (!syncConnected()) {
    return `${syncInfo.state === 'error' ? `<p class="problem">${esc(syncInfo.error)}</p>` : ''}
      <p class="note">App key saved. Now connect. You sign in on Dropbox's own page and come straight back.</p>
      <label class="check"><input type="checkbox" id="ddEncrypt" checked> Encrypt my journal and notes with a passphrase (recommended)</label>
      <input type="password" id="ddPass" placeholder="Passphrase, 6 or more characters" autocomplete="new-password">
      <p class="note">Dropbox cannot read the journal text, and if you lose the passphrase that text cannot be recovered. Numbers and photos are not encrypted. On a second phone, leave this box off and you will be asked for your passphrase.</p>
      <button class="btn" id="ddConnect">Connect Dropbox</button>
      <button class="btn alt" id="ddChangeKey">Use a different app key</button>`;
  }
  return `<p><b id="syncStatus">${esc(syncText())}</b></p>
    ${syncInfo.state === 'needs-passphrase'
    ? `<label for="ddUnlockPass">Passphrase</label><input type="password" id="ddUnlockPass" autocomplete="current-password">
       <button class="btn" id="ddUnlock">Unlock and sync</button>` : ''}
    <button class="btn" id="ddSyncNow">Sync now</button>
    <button class="btn alt" id="ddDisconnect">Disconnect Dropbox</button>
    <p class="note">${sync.keyB64 ? 'Journal and notes are encrypted before they upload.' : 'Journal and notes are not encrypted.'}
      Changes upload a few seconds after you make them, and the app checks Dropbox whenever you open it.</p>`;
}

function bindSync() {
  [['ddSaveKey', saveAppKey], ['ddConnect', connectDropbox], ['ddSyncNow', doSync], ['ddDisconnect', disconnectDropbox],
    ['ddUnlock', unlockSync], ['syncSetup', openSyncSection], ['bnRetry', doSync],
    ['ddChangeKey', () => { delete sync.appKey; saveSync(); draw(); }]].forEach(([id, fn]) => {
    const el = $('#' + id);
    if (el) el.onclick = () => fn();
  });
}

async function updateStorageStatus() {
  const el = $('#storageStatus');
  if (!el) return;
  try {
    const parts = [];
    const standalone = (typeof navigator !== 'undefined' && navigator.standalone === true) ||
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    parts.push(standalone ? 'Opened from the Home Screen icon.' : 'Opened in a Safari tab. Add it to the Home Screen for safer storage.');
    if (navigator.storage && navigator.storage.persisted) {
      parts.push((await navigator.storage.persisted()) ? 'Safari has agreed to keep this data.' : 'Safari has not promised to keep this data.');
    }
    if (navigator.storage && navigator.storage.estimate) {
      const e = await navigator.storage.estimate();
      if (e && e.quota) parts.push(`Using ${mb(e.usage || 0)} of about ${mb(e.quota)}.`);
    }
    el.textContent = parts.join(' ');
  } catch { el.textContent = 'Could not read storage details on this browser.'; }
}

async function askPersist() {
  let granted = false;
  try { granted = !!(navigator.storage && navigator.storage.persist && await navigator.storage.persist()); } catch { granted = false; }
  alert(granted ? 'Safari agreed to keep your data.' : 'Safari did not agree. Keep making backups to Files.');
  await updateStorageStatus();
}

function downloadFile(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name; a.click();
}

function downloadPrepared() {
  if (!prepared) return;
  downloadFile(prepared.file);
  markBackedUp();
}

function markBackedUp() {
  db.settings.lastBackup = today();
  prepared = null;
  save(db);
  draw();
}

async function buildBackup() {
  const enc = new TextEncoder();
  const files = [{ name: 'ascent-data.json', data: enc.encode(JSON.stringify(db)) }];
  let photos = 0;
  for (const [date, ids] of Object.entries(db.photos)) {
    for (const id of ids) {
      const b = await P.get(id);
      if (!b) continue;
      files.push({ name: `photos/${date}/${id}.jpg`, data: new Uint8Array(await b.arrayBuffer()) });
      photos++;
    }
  }
  const bytes = Z.makeZip(files);
  return { file: new File([bytes], `ascent-backup-${today()}.zip`, { type: 'application/zip' }), size: bytes.length, photos };
}

async function prepareBackup() {
  preparing = true; draw();
  try { prepared = await buildBackup(); } catch { alert('Could not build the backup.'); }
  preparing = false;
  draw();
}

// Must run straight from the tap: iPhone refuses to open the share sheet after any waiting.
function shareBackup() {
  const f = prepared && prepared.file;
  if (!f) return;
  if (navigator.canShare && navigator.canShare({ files: [f] })) {
    navigator.share({ files: [f], title: 'Ascent backup' }).then(markBackedUp).catch(e => {
      if (e && e.name !== 'AbortError') { downloadFile(f); markBackedUp(); }
    });
  } else { downloadFile(f); markBackedUp(); }
}

const thumb = (id, date) => `<img class="thumb" data-photo="${id}" data-pdate="${date}" alt="Photo from ${date}" role="button" tabindex="0">`;

function lastWeightBefore(t) {
  const s = L.weightSeries(db.days, shift(t, -1), null);
  return s.length ? s[s.length - 1] : null;
}

function weightEntryCard(d, t) {
  const prev = lastWeightBefore(t);
  const note = prev ? `Last logged: ${prev.kg} kg on ${niceDate(prev.date)}. The graph is in the menu.` : 'Type it in kg. The graph is in the menu.';
  return `<div class="card"><h2>Weight</h2>
    <div class="field unit" data-unit="kg"><input type="text" inputmode="decimal" autocomplete="off" data-f="weight" value="${esc(d.weight ?? '')}" placeholder="e.g. 72.5" aria-label="Weight in kg"></div>
    <p class="note" id="wHint">${note}</p></div>`;
}

function renderWorkout() {
  const t = cur(), d = day(t), ex = d.exercises || [], ids = photoIds(t);
  const common = L.exerciseCounts(db.days).map(([n]) => n).filter(n => !ex.some(x => x.toLowerCase() === n.toLowerCase())).slice(0, 12);
  const gallery = Object.keys(db.photos).sort().reverse().flatMap(k => photoIds(k).map(id => [k, id])).slice(0, 24);
  view.innerHTML = `
  ${dayNav(t, 'Workout')}
  <div class="card"><h2>What I did</h2>
    ${choice('workout', d.workout, [['done', '\u2713 Done'], ['rest', '\u25CB Planned rest'], ['skip', '\u2715 Skipped']], false, 'status')}
    <label>Type (pick all that apply)</label>
    <div class="row wrap" data-f="wtype" data-multi="1">${['Strength', 'Run', 'Walk', 'Cycle', 'Yoga', 'Sport', 'Other'].map(x => `<button data-v="${x}" aria-pressed="${L.workoutTypes(d.wtype).includes(x)}" class="${L.workoutTypes(d.wtype).includes(x) ? 'sel' : ''}">${x}</button>`).join('')}</div>
    ${stepRow('\u23F1\uFE0F', 'Minutes', 'wMin', d, { step: 5, unit: 'min', start: 30 })}
    <label>Effort (1 easy, 5 all out)</label>${scale('wInt', d.wInt, 5, 1, 'ramp')}
    ${textField('Notes (how it felt)', 'wNote', d, 'Felt strong')}
  </div>
  ${weightEntryCard(d, t)}
  <div class="card"><h2>Exercises I did</h2>
    ${ex.length ? `<div class="tags">${ex.map(x => `<span class="tag">${esc(x)}<button class="x" data-rmex="${esc(x)}" aria-label="Remove ${esc(x)}">&times;</button></span>`).join('')}</div>` : '<p class="note">None added yet.</p>'}
    <div class="addrow"><input type="text" id="exInput" placeholder="Exercise name, e.g. Push ups" maxlength="60" enterkeyhint="done"><button class="btn" id="addEx">Add</button></div>
    ${common.length ? `<label>Tap to add again</label><div class="tags">${common.map(n => `<button class="chip" data-addex="${esc(n)}">${esc(n)}</button>`).join('')}</div>` : ''}
    <p class="note">Just the names. No weights or reps while the goal is consistency.</p>
  </div>
  <div class="card"><h2>Post-workout photo</h2>
    ${ids.length ? `<div class="thumbs">${ids.map(id => thumb(id, t)).join('')}</div>` : '<p class="note">No photo for this day.</p>'}
    <button class="btn" id="addPhoto">Add photo</button>
    <input type="file" id="photoInput" accept="image/*" multiple hidden>
    <p class="note">Photos stay on this phone. Tap one to see it larger or delete it.</p>
  </div>
  ${weekCard('workout', t, ['workouts'])}
  ${streakCard('Workout (done or planned rest)', x => x.workout === 'done' || x.workout === 'rest', neutralOfHabit('workout'))}
  ${heatCard('workout')}
  ${recentCard('workout', 'workout', 'Recent workouts')}
  ${fold('Photo gallery', gallery.length ? `<div class="gallery">${gallery.map(([k, id]) => `<figure>${thumb(id, k)}<figcaption>${k}</figcaption></figure>`).join('')}</div>` : '<p class="note">Your photos will collect here.</p>', false)}`;
  $('#addPhoto').onclick = () => $('#photoInput').click();
  $('#photoInput').onchange = async e => { await addPhotoFiles([...e.target.files]); e.target.value = ''; };
}

function slotRow(k, name) {
  const s = (day(cur()).eat || {})[k] || {};
  return `<div class="slot"><div class="slothead"><b>${name}</b>
    <div class="row seg"><button data-eok="${k}" data-ok="yes" class="${s.ok === true ? 'sel' : ''}">On plan</button><button data-eok="${k}" data-ok="no" class="${s.ok === false ? 'sel off' : ''}">Off plan</button></div></div>
    <input type="text" data-e="${k}" value="${esc(s.text)}" placeholder="What I ate" aria-label="${name}: what I ate"></div>`;
}

function renderEating() {
  const t = cur(), d = day(t);
  view.innerHTML = `
  ${dayNav(t, 'Eating')}
  <div class="card"><h2>Meals</h2>
    ${L.SLOTS.map(([k, n]) => slotRow(k, n)).join('')}
    <p class="note">Breakfast, lunch and dinner marked on plan count toward meals on plan: <b>${d.meals ?? 0} of 3</b>. A snack is just written down.</p>
  </div>
  <div class="card"><h2>Quick count</h2>
    <label>Not writing meals down? Just count the ones on plan</label>${scale('meals', d.meals, 3, 0)}
  </div>
  ${weekCard('eating', t, ['eatingDays'])}
  ${streakCard('Eating 2+ meals on plan', x => (x.meals || 0) >= 2, neutralOfHabit('eating'))}
  ${heatCard('eating')}
  ${recentCard('eating', 'eating', 'Recent days')}`;
}

function renderCareer() {
  const t = cur(), d = day(t);
  view.innerHTML = `
  ${dayNav(t, 'Career and learning')}
  <div class="card"><h2>Today's work</h2>
    ${stepRow('\u{1F3AF}', 'Focused minutes (study, projects, prep)', 'careerMin', d, { step: 15, unit: 'min' })}
    ${stepRow('\u{1F9E9}', 'Practice problems solved', 'problems', d, { step: 1 })}
    ${stepRow('\u{1F4E8}', 'Applications or outreach sent', 'apps', d, { step: 1 })}
    ${stepRow('\u{1F3A4}', 'Interviews or calls', 'interviews', d, { step: 1 })}
    ${textField('What I studied or built', 'topic', d, 'Graphs, system design, resume')}
    ${textField('Smallest next step for tomorrow', 'careerStep', d)}
  </div>
  ${weekCard('career', t, ['focusHours', 'applications'])}
  ${streakCard('Career focus 30+ min', x => (x.careerMin || 0) >= 30, careerNeutral)}
  ${heatCard('career')}
  ${recentCard('career', 'career', 'Recent days')}`;
}

function reviewCard(t) {
  const wk = L.mondayOf(t), rv = db.reviews[wk] || {};
  const w = L.weekSummary(db.days, [], wk, t), p = L.weekSummary(db.days, [], shift(wk, -7), t);
  const moodNote = w.mood !== null && p.mood !== null ? ` (last week ${one(p.mood)})` : '';
  return fold('Weekly review', `
    <p>${w.logged} day${w.logged === 1 ? '' : 's'} logged this week, ${w.workouts} workout${w.workouts === 1 ? '' : 's'}, ${w.focusMinutes} focus minutes, ${w.applications} application${w.applications === 1 ? '' : 's'}. Mood ${one(w.mood)}${moodNote}.</p>
    <label>What went well</label><textarea data-r="well">${esc(rv.well)}</textarea>
    <label>What slipped</label><textarea data-r="slipped">${esc(rv.slipped)}</textarea>
    <label>One focus for this week</label><input type="text" data-r="focus" value="${esc(rv.focus)}">
    <p class="note">Saved as you type. The focus shows on the Home tab.</p>`, false);
}

function journalCard(d) {
  return `<div class="card"><h2>Daily journal</h2>
    <p class="note">Two to four sentences each. If you notice you are going round in circles about the same thing, skip ahead to Tomorrow.</p>
    ${L.QUESTIONS.map((q, i) => {
      const a = (d[q.id] || '').trim();
      return `<details class="q"${a ? '' : ' open'}><summary><b>${i + 1}. ${q.title}</b>${a ? `<small>${esc(a.slice(0, 48))}${a.length > 48 ? '&hellip;' : ''}</small>` : '<small>Not written yet</small>'}</summary>
        <label for="${q.id}">${q.text}</label><textarea id="${q.id}" data-f="${q.id}">${esc(d[q.id])}</textarea></details>`;
    }).join('')}
    ${d.journal ? `<details class="q"><summary><b>Earlier note</b></summary><textarea id="oldj" data-f="journal">${esc(d.journal)}</textarea></details>` : ''}</div>`;
}

const AREAS = [['workout', '\u{1F3CB}\uFE0F', 'Workout', 'A 10 minute walk'], ['eating', '\u{1F957}', 'Eating', 'One meal on plan'], ['career', '\u{1F4BC}', 'Career', '20 minutes of focus, or one small step']];
const planOf = k => ((db.settings.plan || {})[k]) || {};

function roughSwitchCard(d) {
  return `<div class="card rough${d.rough ? ' on' : ''}"><h2>Rough day mode</h2>
    ${switchRow('\u{1F327}\uFE0F', 'Today is a hard one', 'rough', d, 'Shrinks today to the minimum. Doing the minimum still counts.')}</div>`;
}

function minimumCard() {
  return `<div class="card rough on"><h2>Just the minimum today</h2>
    <p class="note">A hard day is not a failed day. Do these, then stop and rest.</p>
    ${AREAS.map(([k, ico, name, def]) => `<div class="minrow"><span>${ico}</span><div><b>${name}</b><div>${esc(planOf(k).min || def)}</div></div></div>`).join('')}
    <button class="btn alt" data-go="motivation">Open motivation</button></div>`;
}

function planCard() {
  return `<div class="card"><h2>My plan</h2>
    <p class="note">Written once, read on the days you need it. The minimum is what counts on a hard day. The if-then plan decides ahead what you will do when something gets in the way.</p>
    ${AREAS.map(([k, ico, name, def]) => `<details class="q"${planOf(k).why || planOf(k).iff || planOf(k).min ? '' : ' open'}><summary><b>${ico} ${name}</b>
        <small>${esc((planOf(k).why || 'Not written yet').slice(0, 56))}</small></summary>
      <label>Why this matters to me</label><div class="field"><textarea data-p="${k}.why" placeholder="The real reason, in your words">${esc(planOf(k).why)}</textarea></div>
      <label>If this gets in the way, then I will</label><div class="field"><textarea data-p="${k}.iff" placeholder="If I am tired after work, then I will do 10 minutes before dinner">${esc(planOf(k).iff)}</textarea></div>
      <label>My minimum on a hard day</label><div class="field"><input type="text" data-p="${k}.min" value="${esc(planOf(k).min)}" placeholder="${esc(def)}"></div></details>`).join('')}</div>`;
}

function proofCard() {
  const p = L.proof(db.days, today());
  if (!p.daysLogged) return `<div class="card"><h2>Proof it is working</h2><p class="note">Your totals and wins collect here as you log days.</p></div>`;
  const trend = p.mood30 !== null && p.moodPrev30 !== null
    ? `<p class="note">Average mood, last 30 days: <b>${one(p.mood30)}</b> (the 30 before: ${one(p.moodPrev30)}).</p>` : '';
  const stat = (v, l) => `<div><b>${v}</b><small>${l}</small></div>`;
  return `<div class="card"><h2>Proof it is working</h2>
    <p class="note">Since ${niceDate(p.since)}. Look at this on the days it feels like nothing is changing.</p>
    <div class="wstats">${stat(p.daysLogged, 'Days logged')}${stat(p.workouts, 'Workouts')}${stat(p.focusHours, 'Focus hours')}${stat(p.goodDays, 'Good days')}</div>
    ${p.roughDaysDone ? `<p class="note">${p.roughDaysDone} hard day${p.roughDaysDone === 1 ? '' : 's'} where you still did something.</p>` : ''}
    ${trend}
    ${p.wins.length ? `<h3>Recent wins</h3>${p.wins.map(w => `<p class="qa"><small>${niceDate(w.date)}</small><br>${esc(w.text)}</p>`).join('')}` : ''}</div>`;
}

function feelingChips(d) {
  const sel = L.feelingsOf(d.feelings);
  return `<div class="row wrap" data-f="feelings" data-multi="1">${L.FEELINGS.map(x =>
    `<button data-v="${x}" aria-pressed="${sel.includes(x)}" class="${sel.includes(x) ? 'sel' : ''}">${x}</button>`).join('')}</div>`;
}

function moodMonthCard() {
  const now = new Date(today() + 'T12:00:00'), y = now.getFullYear(), m = now.getMonth();
  const title = now.toLocaleDateString(undefined, { month: 'long' });
  const cells = L.monthGrid(y, m).flat().map(({ date, inMonth }) => {
    if (!inMonth) return '<span class="mc out"></span>';
    const v = day(date).mood, future = date > today();
    return `<button class="mc${v ? ' m' + v : ''}${future ? ' future' : ''}${date === today() ? ' today' : ''}" data-open="${date}" data-opentab="motivation" ${future ? 'disabled' : ''} aria-label="${niceDate(date)}${v ? ', mood ' + v + ' of 5' : ', no mood'}">${Number(date.slice(8))}</button>`;
  }).join('');
  return `<div class="card"><h2>${title} in moods</h2>
    <div class="mgrid" role="group" aria-label="Mood by day">${cells}</div>
    <p class="legend"><span class="sw m1"></span>Low <span class="sw m3"></span>Middle <span class="sw m5"></span>High</p></div>`;
}

function renderMotivation() {
  const t = cur(), d = day(t), s = db.settings, g = goals();
  const deeper = `${textField('One win today, however small', 'win', d, 'Finished a practice set')}
    ${journalCard(d).replace('<div class="card"><h2>Daily journal</h2>', '<div><h3>Journal</h3>')}`;
  view.innerHTML = `
  ${dayNav(t, 'Motivation')}
  <div class="card"><h2>Check in</h2>
    <label>Mood</label>${faces('mood', d.mood)}
    <label>Energy (1 drained, 5 charged)</label>${scale('energy', d.energy, 5, 1, 'ramp')}
    <label>Feeling (pick up to 3)</label>${feelingChips(d)}
    ${textField('One line about today (optional)', 'line', d, 'What stood out')}
  </div>
  ${roughSwitchCard(d)}
  ${moodMonthCard()}
  ${fold('Go deeper (win, journal)', deeper, false)}
  ${fold('Proof it is working', proofCard().replace(/^<div class="card"><h2>[^<]*<\/h2>/, '<div>'), false)}
  ${fold('My plan', planCard().replace(/^<div class="card"><h2>My plan<\/h2>/, '<div>'), false)}
  ${reviewCard(today())}
  <div class="card"><h2>My why, overall</h2>
    <div class="field"><textarea data-s="why" placeholder="Why this matters to me. It shows on the Home tab.">${esc(s.why)}</textarea></div></div>
  ${progressCard(t)}
  ${fold('My goals each week', `
    <label>Workouts done</label><input type="number" inputmode="numeric" min="1" data-g="workouts" value="${g.workouts}">
    <label>Focus hours (study, projects, prep)</label><input type="number" inputmode="decimal" min="1" data-g="focusHours" value="${g.focusHours}">
    <label>Applications or outreach sent</label><input type="number" inputmode="numeric" min="1" data-g="applications" value="${g.applications}">
    <label>Days with 2 or more meals on plan</label><input type="number" inputmode="numeric" min="1" max="7" data-g="eatingDays" value="${g.eatingDays}">`, false)}
  ${fold('Mood and energy, 28 days', `<canvas id="c" width="640" height="300"></canvas>
    <p class="note"><span style="color:#3fb5a0">Mood</span> and <span style="color:#e0a458">energy</span></p>`, false)}
  ${recentCard('mood', 'motivation', 'Recent days')}`;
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

/* ---------- export and import ---------- */
function csv() {
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"', n = v => v ?? '';
  const head = 'date,day_rating,mood,energy,win,morning_exercise,reading_min,meditation_min,running_km,sleep_hours,steps,smoked,cigarettes,drank,drinks,workout,workout_type,exercises,workout_minutes,workout_effort,workout_notes,body_weight,meals_on_plan,breakfast,lunch,dinner,snack,career_minutes,topic,problems_solved,applications,interviews,career_step,day_mode,feelings,one_line,journal_feeling,journal_good_things,journal_kind_words,journal_tomorrow,earlier_note,photos';
  const slot = (d, k) => q(d.eat && d.eat[k] && d.eat[k].text ? d.eat[k].text + (d.eat[k].ok === false ? ' (off plan)' : '') : '');
  const rows = Object.keys(db.days).sort().map(k => {
    const d = db.days[k];
    return [k, d.rating || '', n(d.mood), n(d.energy), q(d.win), d.morning ? 1 : '', n(d.readMin), n(d.medMin), n(d.runKm), n(d.sleep), n(d.steps),
      d.smoked || '', n(d.smokeN), d.drank || '', n(d.drinkN),
      d.workout || '', q(L.workoutTypes(d.wtype).join(' | ')), q((d.exercises || []).join(' | ')), n(d.wMin), n(d.wInt), q(d.wNote), n(d.weight),
      n(d.meals), slot(d, 'breakfast'), slot(d, 'lunch'), slot(d, 'dinner'), slot(d, 'snack'),
      n(d.careerMin), q(d.topic), n(d.problems), n(d.apps), n(d.interviews), q(d.careerStep),
      (L.skipMode(d) === 'hard' ? 'off' : L.skipMode(d) === 'lite' ? 'light' : ''), q(L.feelingsOf(d.feelings).join(' | ')), q(d.line), q(d.q1), q(d.q2), q(d.q3), q(d.q4), q(d.journal), photoIds(k).length].join(',');
  });
  return [head, ...rows].join('\n');
}

const union = (...lists) => [...new Set([].concat(...lists.map(l => l || [])))];

// Restores a backup made by this app: entries, settings, and every photo stored in the zip.
async function importZip(bytes) {
  const entries = Z.readZip(bytes);
  const dataEntry = entries.find(e => e.name === 'ascent-data.json');
  if (!dataEntry) throw new Error('this zip has no Ascent data in it');
  const data = JSON.parse(new TextDecoder().decode(dataEntry.data));
  if (!data.days) throw new Error('this zip has no Ascent data in it');
  const found = {};
  for (const e of entries) {
    const m = /^photos\/([^/]+)\/(.+)\.jpg$/.exec(e.name);
    if (!m) continue;
    await P.put(m[2], new Blob([e.data], { type: 'image/jpeg' }));
    (found[m[1]] = found[m[1]] || []).push(m[2]);
  }
  const photos = {};
  new Set([...Object.keys(data.photos || {}), ...Object.keys(found), ...Object.keys(db.photos)]).forEach(date => {
    photos[date] = union((data.photos || {})[date], found[date], db.photos[date]);
  });
  localStorage.setItem(KEY, JSON.stringify(Object.assign({}, data, { photos })));
  db = load();
}

async function importFile(file) {
  const buf = new Uint8Array(await file.arrayBuffer());
  if (buf[0] === 0x50 && buf[1] === 0x4b) return importZip(buf);
  const data = JSON.parse(new TextDecoder().decode(buf));
  if (data.kind === 'ascent-photos') {
    for (const [id, url] of Object.entries(data.data || {})) await P.put(id, await P.fromDataURL(url));
    for (const [date, ids] of Object.entries(data.index || {})) {
      db.photos[date] = [...new Set([...photoIds(date), ...ids.filter(id => data.data && data.data[id])])];
    }
    save(db);
    return;
  }
  if (!data.days) throw new Error('no days');
  const photos = Object.assign({}, data.photos, db.photos);
  localStorage.setItem(KEY, JSON.stringify(Object.assign({}, data, { photos })));
  db = load();
}

/* ---------- photos ---------- */
const newPhotoId = date => `${date}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

async function addPhotoFiles(files) {
  const date = cur();
  let failed = 0;
  for (const f of files) {
    try {
      const id = newPhotoId(date);
      await P.put(id, await P.compress(f));
      db.photos[date] = photoIds(date).concat(id);
      touch(date);
      save(db);
    } catch { failed++; }
  }
  if (failed) alert(`Could not save ${failed} photo${failed > 1 ? 's' : ''}.`);
  draw();
}

async function deletePhoto(id, date) {
  await P.remove(id);
  db.photos[date] = photoIds(date).filter(x => x !== id);
  if (!db.photos[date].length) delete db.photos[date];
  db.meta.deleted = [...new Set(db.meta.deleted.concat(id))];
  touch(date);
  save(db);
}

async function hydratePhotos(root = view) {
  photoUrls.forEach(u => URL.revokeObjectURL(u));
  photoUrls = [];
  for (const img of root.querySelectorAll('img[data-photo]')) {
    try {
      const b = await P.get(img.dataset.photo);
      if (b) { const u = URL.createObjectURL(b); photoUrls.push(u); img.src = u; } else img.alt = 'Photo not on this device';
    } catch { img.alt = 'Could not load the photo'; }
  }
}

function openPhoto(id, date) {
  const o = document.createElement('div');
  o.className = 'overlay';
  o.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="Photo from ${date}">
    <h2>${niceDate(date)}</h2><img class="full" data-photo="${id}" alt="Photo from ${date}">
    <button class="btn" id="savePhoto">Save to Photos</button>
    <button class="btn alt" id="closePhoto">Close</button>
    <button class="btn danger" id="delPhoto">Delete this photo</button></div>`;
  document.body.appendChild(o);
  hydratePhotos(o);
  // Built ahead of the tap, because the share sheet only opens straight from a tap.
  let photoFile = null;
  P.get(id).then(b => { if (b) photoFile = new File([b], `ascent-${date}-${id.slice(-4)}.jpg`, { type: 'image/jpeg' }); });
  $('#savePhoto', o).onclick = () => {
    if (!photoFile) return;
    if (navigator.canShare && navigator.canShare({ files: [photoFile] })) navigator.share({ files: [photoFile] }).catch(() => {});
    else downloadFile(photoFile);
  };
  $('#closePhoto', o).onclick = () => o.remove();
  $('#delPhoto', o).onclick = async () => {
    if (!confirm('Delete this photo? This cannot be undone.')) return;
    await deletePhoto(id, date);
    o.remove(); draw();
  };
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
  if (name === 'sleep') delete db.days[t].sleepAuto;
  touch(t);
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
  touch(t);
  save(db);
  flashSaved();
}

function setExercises(list) {
  const t = cur();
  const d = (db.days[t] = db.days[t] || {});
  if (list.length) d.exercises = list; else delete d.exercises;
  if (list.length && !d.workout) d.workout = 'done';
  touch(t);
  save(db);
  draw();
}

function setReview(field, v) {
  const wk = L.mondayOf(today());
  db.reviews[wk] = db.reviews[wk] || {};
  db.reviews[wk][field] = v;
  touchOther();
  save(db);
}

// Keep the progress ring on Home in step with a habit changed in place, without redrawing the screen.
function updateHero() {
  const el = $('#hero');
  if (!el || tab !== 'home') return;
  el.innerHTML = heroInner(cur());
  const sc = L.habitScore(day(cur()));
  if (el.classList && el.classList.toggle) el.classList.toggle('gold', sc.total > 0 && sc.done === sc.total);
}

function bump(btn) {
  const f = btn.dataset.step, delta = Number(btn.dataset.delta), box = btn.parentElement;
  const start = Number(box.dataset.start) || Math.abs(delta);
  const max = box.dataset.max ? Number(box.dataset.max) : Infinity;
  const have = Number(day(cur())[f]) || 0;
  let next = have === 0 && delta > 0 ? start : have + delta;
  next = Math.round(Math.min(max, Math.max(0, next)) * 10) / 10;
  setField(f, next > 0 ? next : undefined);
  const val = box.querySelector('.val');
  if (val) {
    val.textContent = stepText(next, box.dataset.unit);
    val.classList.remove('pop');
    void val.offsetWidth;
    val.classList.add('pop');
  }
  updateHero();
}

function flip(sw) {
  const f = sw.dataset.toggle, on = !day(cur())[f];
  setField(f, on ? true : undefined);
  sw.classList.toggle('on', on);
  sw.setAttribute('aria-checked', String(on));
  if (f === 'rough') return draw();
  updateHero();
}

/* ---------- events ---------- */
const SCREENS = { home: renderHome, workout: renderWorkout, eating: renderEating, career: renderCareer, motivation: renderMotivation };
function draw() { SCREENS[tab](); autosizeAll(); hydratePhotos(); paintDrawer(); paintMenuDot(); }

function showSplash() {
  if (lockCfg() || !document.body || !document.body.appendChild || !document.createElement) return;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const el = document.createElement('div');
  el.className = 'splash';
  el.innerHTML = `<img src="logo.svg" alt="" width="84" height="84"><div class="sw">Welcome${userName() ? ', ' + esc(userName()) : ''}</div>`;
  document.body.appendChild(el);
  setTimeout(() => el.classList.add('out'), 1100);
  setTimeout(() => el.remove(), 1600);
}

function autosize(el) { el.style.height = 'auto'; if (el.scrollHeight) el.style.height = Math.max(el.scrollHeight, 72) + 'px'; }
function autosizeAll() { if (view.querySelectorAll) view.querySelectorAll('textarea').forEach(autosize); }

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

function addExerciseFromInput() {
  const input = $('#exInput');
  const name = input ? input.value : '';
  if (L.cleanExercise(name)) setExercises(L.addExercise(day(cur()).exercises, name));
}

function shiftMonth(delta) {
  const now = new Date(today() + 'T12:00:00');
  const cm = calMonth || { y: now.getFullYear(), m: now.getMonth() };
  const d = new Date(cm.y, cm.m + delta, 1);
  calMonth = { y: d.getFullYear(), m: d.getMonth() };
  draw();
}

view.addEventListener('click', e => {
  const id = e.target.id;
  if (id === 'prevDay') { viewDate = shift(cur(), -1); return draw(); }
  if (id === 'nextDay') { const n = shift(cur(), 1); viewDate = n >= today() ? null : n; return draw(); }
  if (id === 'backToday') { viewDate = null; return draw(); }
  if (id === 'moreHistory') { historyCount += 60; return draw(); }
  if (id === 'prevMonth') return shiftMonth(-1);
  if (id === 'nextMonth') return shiftMonth(1);
  if (id === 'thisMonth') { calMonth = null; return draw(); }
  if (id === 'addEx') return addExerciseFromInput();
  const stp = e.target.closest('[data-step]');
  if (stp) return bump(stp);
  const sw = e.target.closest('[data-toggle]');
  if (sw) return flip(sw);
  const wk = e.target.closest('[data-weeks]');
  if (wk) { matrixWeeks = Number(wk.dataset.weeks); return draw(); }
  const addex = e.target.closest('[data-addex]');
  if (addex) return setExercises(L.addExercise(day(cur()).exercises, addex.dataset.addex));
  const rmex = e.target.closest('[data-rmex]');
  if (rmex) return setExercises(L.removeExercise(day(cur()).exercises, rmex.dataset.rmex));
  const ph = e.target.closest('[data-photo]');
  if (ph) return openPhoto(ph.dataset.photo, ph.dataset.pdate);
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
  const mb = e.target.closest('.row[data-multi] button[data-v]');
  if (mb) {
    const f = mb.parentElement.dataset.f, cd = day(cur())[f];
    const next = f === 'feelings' ? L.toggleFeeling(cd, mb.dataset.v) : L.toggleWorkoutType(cd, mb.dataset.v);
    setField(f, next.length ? next : undefined);
    if (f === 'feelings') return draw();
    mb.classList.toggle('sel', next.includes(mb.dataset.v));
    mb.setAttribute('aria-pressed', String(next.includes(mb.dataset.v)));
    return;
  }
  const b = e.target.closest('.row button[data-v]');
  if (b) {
    const row = b.parentElement, f = row.dataset.f;
    let v = b.dataset.v;
    if (!STRING_FIELDS.has(f)) v = Number(v);
    const off = day(cur())[f] === v;
    setField(f, off ? undefined : v);
    if (REDRAW_FIELDS.has(f)) return draw();
    [...row.children].forEach(c => c.classList.remove('sel'));
    if (!off) b.classList.add('sel');
    updateHero();
  }
});

view.addEventListener('input', e => {
  const t = e.target, ds = t.dataset;
  if (t.tagName === 'TEXTAREA') autosize(t);
  if (ds.r) { setReview(ds.r, t.value); return; }
  if (ds.g) {
    db.settings.goals = db.settings.goals || {};
    db.settings.goals[ds.g] = t.value === '' ? undefined : Number(t.value);
    touchOther();
    save(db); return;
  }
  if (ds.p) {
    const [area, key] = ds.p.split('.');
    db.settings.plan = db.settings.plan || {};
    db.settings.plan[area] = Object.assign({}, db.settings.plan[area], { [key]: t.value });
    touchOther(); save(db); return;
  }
  if (ds.s) { db.settings[ds.s] = t.value; touchOther(); save(db); return; }
  if (ds.e) { setEat(ds.e, 'text', t.value); return; }
  if (!ds.f || (t.closest && t.closest('.row'))) return;
  if (ds.f === 'weight') {
    const raw = t.value.trim();
    const hint = $('#wHint');
    if (raw === '') { setField('weight', undefined); if (hint) hint.textContent = 'Cleared.'; return; }
    const w = L.parseWeight(raw);
    if (w !== undefined) { setField('weight', w); if (hint) hint.textContent = 'Saved as ' + w + ' kg.'; }
    else if (hint) hint.textContent = /^\d*[.,]?\d*$/.test(raw) && raw.length < 3 ? 'Keep typing.' : 'Enter a weight between 20 and 400 kg.';
    return;
  }
  let v = t.value;
  if (t.type === 'number') v = v === '' ? undefined : Number(v);
  setField(ds.f, v);
});

view.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.id === 'exInput') { e.preventDefault(); return addExerciseFromInput(); }
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const el = e.target.closest && e.target.closest('[data-open],[data-go],[data-photo]');
  if (!el) return;
  e.preventDefault();
  if (el.dataset.go) { tab = el.dataset.go; render(); } else if (el.dataset.photo) openPhoto(el.dataset.photo, el.dataset.pdate);
  else openDay(el.dataset.open, el.dataset.opentab);
});

document.querySelector('nav').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.tab === 'home') { viewDate = null; historyCount = 30; calMonth = null; }
  tab = b.dataset.tab;
  render();
});

if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
const menuBtn = $('#menuBtn');
if (menuBtn) menuBtn.onclick = () => openDrawer();
// iOS Safari ignores user-scalable=no, so block pinch and double-tap zoom directly.
if (typeof document.addEventListener === 'function') ['gesturestart', 'gesturechange', 'gestureend'].forEach(n => document.addEventListener(n, e => e.preventDefault()));
if (lockCfg()) lockApp();
render();
showSplash();
handleOAuthReturn().then(() => { if (syncConnected()) doSync(); });
if (typeof document.addEventListener === 'function') {
  document.addEventListener('visibilitychange', () => {
    const c = lockCfg();
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      if (c && c.after === 0) lockApp();
      return;
    }
    if (c && hiddenAt && Date.now() - hiddenAt >= (c.after ?? 60) * 1000) lockApp();
    if (syncConnected()) doSync();
  });
}
if (typeof window.addEventListener === 'function') window.addEventListener('online', () => { if (syncConnected()) scheduleSync(500); });
