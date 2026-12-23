// Pure date, streak and summary logic. Works in the browser (window.AscentLogic) and in Node tests.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AscentLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  const pad = n => String(n).padStart(2, '0');
  const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const shift = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return iso(d); };
  const mondayOf = s => { const d = new Date(s + 'T12:00:00'); return shift(s, -((d.getDay() + 6) % 7)); };
  const avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

  // A day counts when ok(day) is true. A day with no entry is a miss. One miss never breaks a
  // streak; two misses in a row do. Today is not a miss until it has been logged without counting.
  function streakInfo(days, today, ok) {
    const keys = Object.keys(days).sort();
    if (!keys.length) return { current: 0, best: 0 };
    const first = keys[0];
    const isOk = k => !!days[k] && ok(days[k]);

    let current = 0, misses = 0, k = isOk(today) ? today : shift(today, -1);
    while (k >= first) {
      if (isOk(k)) { current++; misses = 0; } else if (++misses >= 2) break;
      k = shift(k, -1);
    }

    let best = 0, run = 0;
    misses = 0;
    for (k = first; k <= today; k = shift(k, 1)) {
      if (isOk(k)) { run++; misses = 0; if (run > best) best = run; } else if (++misses >= 2) run = 0;
    }
    return { current, best: Math.max(best, current) };
  }

  // Intensity 0 to 4 for one day and one track, or null when nothing was logged for it.
  const LEVELS = {
    mood: d => (d.mood ? d.mood - 1 : null),
    career: d => (d.careerMin === undefined ? null : Math.min(4, Math.round(d.careerMin / 15))),
    workout: d => (d.workout === 'done' ? 4 : d.workout === 'rest' ? 2 : d.workout === 'skip' ? 0 : null),
    eating: d => (d.meals === undefined ? null : Math.round((d.meals / 3) * 4)),
  };

  // Columns are weeks (Monday first), rows are weekdays. Days after today are marked future.
  function heatmap(days, today, track, weeks = 12) {
    const start = shift(mondayOf(today), -(weeks - 1) * 7);
    const cells = [];
    for (let i = 0; i < weeks * 7; i++) {
      const date = shift(start, i);
      if (date > today) cells.push({ date, level: null, future: true });
      else cells.push({ date, level: days[date] ? LEVELS[track](days[date]) : null, future: false });
    }
    return cells;
  }

  function weekSummary(days, urges, monday, today) {
    const list = [];
    for (let i = 0; i < 7; i++) { const k = shift(monday, i); if (k <= today && days[k]) list.push(days[k]); }
    const inWeek = (urges || []).filter(u => u.date >= monday && u.date <= shift(monday, 6));
    return {
      logged: list.length,
      workouts: list.filter(d => d.workout === 'done').length,
      focusMinutes: list.reduce((a, d) => a + (d.careerMin || 0), 0),
      applications: list.reduce((a, d) => a + (d.apps || 0), 0),
      mood: avg(list.map(d => d.mood).filter(Boolean)),
      energy: avg(list.map(d => d.energy).filter(Boolean)),
      urges: inWeek.length,
      urgesHeld: inWeek.filter(u => u.held).length,
    };
  }

  const DEFAULT_GOALS = { workouts: 4, focusHours: 10, applications: 5, eatingDays: 5 };

  // Keep only positive numbers, falling back to the default for anything missing or invalid.
  function normalizeGoals(g) {
    const out = {};
    Object.keys(DEFAULT_GOALS).forEach(k => {
      const v = Number(g && g[k]);
      out[k] = Number.isFinite(v) && v > 0 ? v : DEFAULT_GOALS[k];
    });
    return out;
  }

  // Progress for the week starting at `monday`, counting days up to today.
  function weekProgress(days, monday, today, goals) {
    const g = normalizeGoals(goals);
    const list = [];
    for (let i = 0; i < 7; i++) { const k = shift(monday, i); if (k <= today && days[k]) list.push(days[k]); }
    const round1 = x => Math.round(x * 10) / 10;
    const rows = [
      ['workouts', 'Workouts', list.filter(d => d.workout === 'done').length, g.workouts, ''],
      ['focusHours', 'Focus hours', round1(list.reduce((a, d) => a + (d.careerMin || 0), 0) / 60), g.focusHours, ' h'],
      ['applications', 'Applications', list.reduce((a, d) => a + (d.apps || 0), 0), g.applications, ''],
      ['eatingDays', 'Days eating on plan', list.filter(d => (d.meals || 0) >= 2).length, g.eatingDays, ''],
    ];
    return rows.map(([key, label, value, target, unit]) => ({
      key, label, value, target, unit, ratio: Math.min(1, value / target), done: value >= target,
    }));
  }

  // Short plain-text facts about one day, in a fixed order. Empty when nothing was logged.
  function describeDay(d, dayUrges) {
    const out = [];
    if (!d) d = {};
    if (d.mood) out.push(`Mood ${d.mood}`);
    if (d.energy) out.push(`Energy ${d.energy}`);
    if (d.careerMin !== undefined) out.push(`${d.careerMin} min focus`);
    if (d.apps) out.push(`${d.apps} application${d.apps === 1 ? '' : 's'}`);
    if (d.workout) {
      const name = { done: 'Workout done', rest: 'Planned rest', skip: 'Workout skipped' }[d.workout];
      out.push(d.wtype ? `${name} (${d.wtype})` : name);
    }
    if (d.meals !== undefined) out.push(`${d.meals} of 3 meals on plan`);
    if (d.water) out.push(`${d.water} glasses of water`);
    const u = dayUrges || [];
    if (u.length) out.push(`${u.length} pause${u.length === 1 ? '' : 's'}, ${u.filter(x => x.held).length} held off`);
    return out;
  }

  // Dates from today back `count` days, then extended to the oldest logged day within `count`.
  function historyDates(days, today, count) {
    const out = [];
    for (let i = 0; i < count; i++) out.push(shift(today, -i));
    return out;
  }

  return { iso, shift, mondayOf, avg, streakInfo, heatmap, weekSummary, weekProgress, normalizeGoals, DEFAULT_GOALS, LEVELS, describeDay, historyDates };
});
