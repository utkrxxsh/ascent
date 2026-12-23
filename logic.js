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

  const DOMAINS = ['mood', 'workout', 'eating', 'career'];
  const SLOTS = [['breakfast', 'Breakfast'], ['lunch', 'Lunch'], ['dinner', 'Dinner'], ['snack', 'Snack']];

  // Meals on plan, counted from the breakfast, lunch and dinner entries the user marked on plan.
  // Returns undefined when none of the three has been marked, so a hand-entered count is kept.
  function mealsFromEat(eat) {
    if (!eat) return undefined;
    const three = ['breakfast', 'lunch', 'dinner'].map(s => eat[s] && eat[s].ok);
    if (three.every(v => v === undefined)) return undefined;
    return three.filter(v => v === true).length;
  }

  // The four daily journal questions. Short, forward-looking and time-boxed on purpose:
  // research on writing after a separation found that long, open-ended writing about the split
  // can slow recovery for people who ruminate.
  const QUESTIONS = [
    { id: 'q1', title: 'Name it', text: 'How am I feeling right now, and what set it off? Two or three sentences, then stop.' },
    { id: 'q2', title: 'Three good things', text: 'Three good things from today, and why each one happened.' },
    { id: 'q3', title: 'Be kind to me', text: 'What would I say to a close friend who had the day I had? Say it to myself.' },
    { id: 'q4', title: 'Tomorrow', text: 'One small thing I will do tomorrow for the person I am becoming.' },
  ];
  const answered = d => QUESTIONS.filter(q => d && typeof d[q.id] === 'string' && d[q.id].trim()).length;
  const RATING_NAMES = { good: 'Good day', ok: 'Okay day', bad: 'Hard day' };

  const cleanExercise = s => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 60);

  // Adds an exercise name to a day's list, ignoring blanks and case-insensitive duplicates.
  function addExercise(list, name) {
    const n = cleanExercise(name);
    const cur = Array.isArray(list) ? list : [];
    if (!n || cur.some(x => x.toLowerCase() === n.toLowerCase())) return cur.slice();
    return cur.concat(n);
  }
  const removeExercise = (list, name) => (Array.isArray(list) ? list : []).filter(x => x !== name);

  // Exercise names across all days, most used first, with the first spelling seen.
  function exerciseCounts(days) {
    const m = new Map();
    Object.keys(days).sort().forEach(k => (days[k].exercises || []).forEach(x => {
      const key = x.toLowerCase();
      const e = m.get(key) || { name: x, count: 0 };
      e.count++; m.set(key, e);
    }));
    return [...m.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).map(e => [e.name, e.count]);
  }

  // Weeks (Monday first) covering a month. month is 0 to 11.
  function monthGrid(year, month) {
    const first = iso(new Date(year, month, 1, 12));
    const weeks = [];
    let start = mondayOf(first);
    for (;;) {
      const week = [];
      for (let i = 0; i < 7; i++) {
        const date = shift(start, i);
        week.push({ date, inMonth: Number(date.slice(5, 7)) - 1 === month && Number(date.slice(0, 4)) === year });
      }
      weeks.push(week);
      start = shift(start, 7);
      const d = new Date(start + 'T12:00:00');
      if (d.getFullYear() * 12 + d.getMonth() > year * 12 + month) break;
    }
    return weeks;
  }

  // What the calendar shows for one day.
  function dayMarkers(d, photoCount) {
    d = d || {};
    return {
      logged: Object.keys(d).length > 0,
      rating: d.rating || null,
      workout: d.workout || null,
      journal: answered(d) > 0 || !!(d.journal && d.journal.trim()),
      photos: (photoCount || 0) > 0,
    };
  }

  // Short plain-text facts about one domain of one day. Empty when nothing was logged there.
  function describeDomain(d, domain) {
    const out = [];
    if (!d) return out;
    if (domain === 'mood') {
      if (d.rating) out.push(RATING_NAMES[d.rating]);
      if (d.mood) out.push(`Mood ${d.mood}`);
      if (d.energy) out.push(`Energy ${d.energy}`);
      if (d.win) out.push(`Win: ${d.win}`);
      if (answered(d)) out.push(`Journal: ${answered(d)} of ${QUESTIONS.length} answered`);
    } else if (domain === 'workout') {
      if (d.workout) {
        const name = { done: 'Workout done', rest: 'Planned rest', skip: 'Workout skipped' }[d.workout];
        out.push(d.wtype ? `${name} (${d.wtype})` : name);
      }
      if (d.exercises && d.exercises.length) out.push(`Exercises: ${d.exercises.join(', ')}`);
      if (d.wMin) out.push(`${d.wMin} min`);
      if (d.wInt) out.push(`Effort ${d.wInt} of 5`);
      if (d.weight) out.push(`${d.weight} kg`);
      if (d.wNote) out.push(d.wNote);
    } else if (domain === 'eating') {
      if (d.meals !== undefined) out.push(`${d.meals} of 3 meals on plan`);
      SLOTS.forEach(([k, name]) => {
        const s = d.eat && d.eat[k];
        if (s && s.text) out.push(`${name}: ${s.text}${s.ok === false ? ' (off plan)' : ''}`);
      });
      if (d.water) out.push(`${d.water} glasses of water`);
      if (d.protein) out.push(`${d.protein} g protein`);
    } else if (domain === 'career') {
      if (d.careerMin !== undefined) out.push(`${d.careerMin} min focus`);
      if (d.topic) out.push(`Studied: ${d.topic}`);
      if (d.problems) out.push(`${d.problems} problem${d.problems === 1 ? '' : 's'} solved`);
      if (d.apps) out.push(`${d.apps} application${d.apps === 1 ? '' : 's'}`);
      if (d.interviews) out.push(`${d.interviews} interview${d.interviews === 1 ? '' : 's'}`);
      if (d.careerStep) out.push(`Next: ${d.careerStep}`);
    }
    return out;
  }

  // Everything logged for the day, all domains, in a fixed order.
  function describeDay(d) {
    return DOMAINS.reduce((a, k) => a.concat(describeDomain(d, k)), []);
  }

  // Label and value pairs for the week starting at `monday`, counting days up to today.
  function weekFacts(days, monday, today, domain) {
    const list = [];
    for (let i = 0; i < 7; i++) { const k = shift(monday, i); if (k <= today && days[k]) list.push(days[k]); }
    const sum = f => list.reduce((a, d) => a + (f(d) || 0), 0);
    const mean = f => { const v = list.map(f).filter(x => x); return v.length ? Math.round(avg(v) * 10) / 10 : '-'; };
    if (domain === 'workout') {
      const names = new Set();
      list.forEach(d => (d.exercises || []).forEach(x => names.add(x.toLowerCase())));
      return [['Sessions', list.filter(d => d.workout === 'done').length], ['Minutes', sum(d => d.wMin)],
        ['Different exercises', names.size], ['Average effort', mean(d => d.wInt)],
        ['Planned rest days', list.filter(d => d.workout === 'rest').length], ['Skipped', list.filter(d => d.workout === 'skip').length]];
    }
    if (domain === 'eating') {
      return [['Days with 2+ meals on plan', list.filter(d => (d.meals || 0) >= 2).length], ['Average meals on plan', mean(d => d.meals)],
        ['Average water (glasses)', mean(d => d.water)], ['Average protein (g)', mean(d => d.protein)]];
    }
    if (domain === 'career') {
      return [['Focus minutes', sum(d => d.careerMin)], ['Days studied', list.filter(d => (d.careerMin || 0) > 0).length],
        ['Problems solved', sum(d => d.problems)], ['Applications', sum(d => d.apps)], ['Interviews', sum(d => d.interviews)]];
    }
    return [['Average mood', mean(d => d.mood)], ['Average energy', mean(d => d.energy)],
      ['Good days', list.filter(d => d.rating === 'good').length], ['Hard days', list.filter(d => d.rating === 'bad').length],
      ['Days journaled', list.filter(d => answered(d) > 0).length], ['Wins noted', list.filter(d => d.win).length]];
  }

  // Dates from today back `count` days, then extended to the oldest logged day within `count`.
  function historyDates(days, today, count) {
    const out = [];
    for (let i = 0; i < count; i++) out.push(shift(today, -i));
    return out;
  }

  return {
    iso, shift, mondayOf, avg, streakInfo, heatmap, weekSummary, weekProgress, normalizeGoals, DEFAULT_GOALS,
    LEVELS, describeDay, describeDomain, weekFacts, mealsFromEat, historyDates, DOMAINS, SLOTS,
    QUESTIONS, RATING_NAMES, answered, addExercise, removeExercise, cleanExercise, exerciseCounts, monthGrid, dayMarkers,
  };
});
