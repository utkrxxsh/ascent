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
  // Skip modes for a day: 'lite' (effort habits are neutral) or 'hard' (a day off). An old `skip: true`
  // was a skip taken before the two levels existed, so it reads as a Light day whose blank guardrails stay neutral.
  const skipMode = d => (!d || !d.skip ? null : d.skip === 'hard' ? 'hard' : 'lite');
  const skipLegacy = d => !!d && d.skip === true;

  // True when a day's skip makes this habit neutral for that day. A habit that was done always counts.
  // group 'effort': neutral on both levels. group 'guard': neutral on a Day off (except a logged smoke or drink),
  // and on a Light day only for old skips whose guardrails were left blank.
  function neutralFor(h, d) {
    const mode = skipMode(d);
    if (!mode || h.ok(d)) return false;
    if (h.group === 'effort') return true;
    const logged = h.level(d) !== null;
    if (mode === 'hard') return h.id === 'smoke' || h.id === 'alcohol' ? !logged : true;
    return skipLegacy(d) && !logged;
  }

  // streakInfo takes an optional neutral(d) so each habit can say which skipped days it ignores.
  function streakInfo(days, today, ok, neutral) {
    const keys = Object.keys(days).sort();
    if (!keys.length) return { current: 0, best: 0 };
    const first = keys[0];
    const isOk = k => !!days[k] && ok(days[k]);

    // A day marked "not today" is skipped: it neither adds to the streak nor counts as a miss.
    const isSkip = k => !!neutral && !!days[k] && neutral(days[k]);
    let current = 0, misses = 0, k = isOk(today) ? today : shift(today, -1);
    while (k >= first) {
      if (isSkip(k)) { k = shift(k, -1); continue; }
      if (isOk(k)) { current++; misses = 0; } else if (++misses >= 2) break;
      k = shift(k, -1);
    }

    let best = 0, run = 0;
    misses = 0;
    for (k = first; k <= today; k = shift(k, 1)) {
      if (isSkip(k)) continue;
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

  const DOMAINS = ['mood', 'workout', 'eating', 'career', 'habits'];

  // ---- Habits: the aspects shown together on the heatmap.
  // level(d): 0 to 4 for the day, or null when nothing was recorded for it.
  // ok(d): did the day count as done. blankIsMiss: an empty entry means "did not do it".
  const stepLevel = (v, t) => (v >= t[3] ? 4 : v >= t[2] ? 3 : v >= t[1] ? 2 : v >= t[0] ? 1 : 0);
  function sleepLevel(h) {
    if (typeof h !== 'number' || !(h > 0)) return null;
    if (h >= 7 && h <= 9) return 4;
    if ((h >= 6 && h < 7) || (h > 9 && h <= 10)) return 3;
    if (h >= 5 && h < 6) return 2;
    if (h >= 4 && h < 5) return 1;
    return 0;
  }
  const yesNo = (v, good) => (v === good ? 4 : v === 'yes' || v === 'no' ? 0 : null);
  // Daily steps goal. The app sets it from settings; 8000 when unset or out of range.
  let stepGoal = 8000;
  function setStepGoal(v) {
    const n = Number(String(v == null ? '' : v).replace(/[,\s]/g, ''));
    stepGoal = Number.isFinite(n) && n >= 1000 && n <= 100000 ? Math.round(n) : 8000;
    return stepGoal;
  }
  const getStepGoal = () => stepGoal;
  const stepsLevel = s => (s > 0 ? (s >= stepGoal ? 4 : s >= stepGoal * 0.75 ? 3 : s >= stepGoal * 0.5 ? 2 : 1) : null);
  // Whether a day was physically active, worked out from what is already logged. Any one strong signal makes it
  // an active day: a workout marked done, morning exercise, a run, logged exercises, or steps at the daily goal.
  // Half the goal in steps, or a workout of 20+ minutes not marked done, makes it light movement.
  function activeDay(d) {
    d = d || {};
    const why = [], light = [];
    if (d.workout === 'done') {
      const t = workoutTypes(d.wtype);
      why.push(t.length ? 'Workout: ' + t.join(', ').toLowerCase() : 'Workout');
    }
    if (d.morning) why.push('Morning exercise');
    if (d.runKm > 0) why.push('Run ' + d.runKm + ' km');
    if (Array.isArray(d.exercises) && d.exercises.length && d.workout !== 'done') why.push(d.exercises.length + (d.exercises.length === 1 ? ' exercise' : ' exercises'));
    if (d.steps >= stepGoal) why.push(Number(d.steps).toLocaleString('en-US') + ' steps');
    else if (d.steps >= stepGoal / 2) light.push(Number(d.steps).toLocaleString('en-US') + ' steps');
    if (d.workout !== 'done' && d.wMin >= 20) light.push(d.wMin + ' min of movement');
    if (why.length) return { level: 'active', reasons: why.concat(light) };
    if (light.length) return { level: 'light', reasons: light };
    return { level: 'none', reasons: [] };
  }

  // A heatmap row and streak for active days. Days with nothing logged stay empty.
  function activeMatrix(days, today, count) {
    const cells = [];
    let counted = 0, done = 0;
    for (let i = count - 1; i >= 0; i--) {
      const date = shift(today, -i), d = days[date];
      const has = !!d && Object.keys(d).length > 0;
      const a = activeDay(d);
      const level = !has ? null : a.level === 'active' ? 4 : a.level === 'light' ? 2 : 0;
      if (level !== null) { counted++; if (a.level === 'active') done++; }
      cells.push({ date, level, skip: false });
    }
    return { id: 'active', label: 'Active days', icon: '\u{1F525}', cells, counted, done, rate: counted ? done / counted : null,
      streak: streakInfo(days, today, d => activeDay(d).level === 'active').current };
  }

  const HABITS = [
    { id: 'morning', group: 'effort', label: 'Morning exercise', icon: '\u{1F305}', blankIsMiss: true, level: d => (d.morning ? 4 : null), ok: d => !!d.morning },
    { id: 'reading', group: 'effort', label: 'Reading', icon: '\u{1F4D6}', blankIsMiss: true, level: d => (d.readMin > 0 ? stepLevel(d.readMin, [1, 15, 30, 60]) : null), ok: d => d.readMin > 0 },
    { id: 'workout', group: 'effort', label: 'Workout', icon: '\u{1F3CB}\uFE0F', level: d => LEVELS.workout(d), ok: d => d.workout === 'done' || d.workout === 'rest' },
    { id: 'meditation', group: 'effort', label: 'Meditation', icon: '\u{1F9D8}', blankIsMiss: true, level: d => (d.medMin > 0 ? stepLevel(d.medMin, [1, 5, 10, 20]) : null), ok: d => d.medMin > 0 },
    { id: 'running', group: 'effort', label: 'Running', icon: '\u{1F3C3}', blankIsMiss: true, level: d => (d.runKm > 0 ? stepLevel(d.runKm, [0.1, 2, 4, 7]) : null), ok: d => d.runKm > 0 },
    { id: 'steps', group: 'effort', label: 'Steps', icon: '\u{1F45F}', blankIsMiss: true, level: d => stepsLevel(d.steps), ok: d => d.steps >= stepGoal },
    { id: 'eating', group: 'guard', label: 'Healthy eating', icon: '\u{1F957}', level: d => LEVELS.eating(d), ok: d => (d.meals || 0) >= 2 },
    { id: 'sleep', group: 'guard', label: 'Sleep', icon: '\u{1F634}', level: d => sleepLevel(d.sleep), ok: d => d.sleep >= 7 },
    { id: 'smoke', group: 'guard', label: 'Smoke-free', icon: '\u{1F6AD}', level: d => yesNo(d.smoked, 'no'), ok: d => d.smoked === 'no' },
    { id: 'alcohol', group: 'guard', label: 'Alcohol-free', icon: '\u{1F6AB}', level: d => yesNo(d.drank, 'no'), ok: d => d.drank === 'no' },
  ];

  function habitFirstSeen(h, days) {
    const k = Object.keys(days).sort().find(x => days[x] && h.level(days[x]) !== null);
    return k || null;
  }

  // Level for one habit on one day. Days with no entries stay empty. For habits where a blank means
  // "did not do it", blanks count as misses once the habit has been used for the first time.
  function habitLevelOn(h, d, date, first) {
    if (!d || !Object.keys(d).length) return null;
    const v = h.level(d);
    if (v !== null) return v;
    return h.blankIsMiss && first && date >= first ? 0 : null;
  }

  // One row per habit, `count` days ending today, with how often it was done and the current streak.
  function habitMatrix(days, today, count) {
    return HABITS.map(h => {
      const first = habitFirstSeen(h, days);
      let counted = 0, done = 0;
      const cells = [];
      for (let i = count - 1; i >= 0; i--) {
        const date = shift(today, -i), d = days[date];
        const skip = neutralFor(h, d);
        const level = skip ? null : habitLevelOn(h, d, date, first);
        if (level !== null) { counted++; if (h.ok(d)) done++; }
        cells.push({ date, level, skip });
      }
      return { id: h.id, label: h.label, icon: h.icon, cells, counted, done,
        rate: counted ? done / counted : null, streak: streakInfo(days, today, d => h.ok(d), d => neutralFor(h, d)).current };
    });
  }

  // How many of the day's habits were done.
  // On a skipped day the habits the skip covers are left out, so the ring only counts what is still expected.
  function habitScore(d) {
    const mode = skipMode(d);
    const list = HABITS.filter(h => !mode || (mode === 'lite' && h.group === 'guard' && !(skipLegacy(d) && h.level(d || {}) === null)));
    const items = list.map(h => ({ id: h.id, label: h.label, icon: h.icon, done: !!h.ok(d || {}) }));
    return { done: items.filter(i => i.done).length, total: items.length, items };
  }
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
      if (skipMode(d) === 'hard') out.push('Day off');
      else if (skipMode(d) === 'lite') out.push('Light day');
      if (d.rating) out.push(RATING_NAMES[d.rating]);
      if (d.mood) out.push(`Mood ${d.mood}`);
      if (feelingsOf(d.feelings).length) out.push(`Feeling: ${feelingsOf(d.feelings).join(', ').toLowerCase()}`);
      if (d.line) out.push(`Note: ${d.line}`);
      if (d.energy) out.push(`Energy ${d.energy}`);
      if (d.win) out.push(`Win: ${d.win}`);
      if (answered(d)) out.push(`Journal: ${answered(d)} of ${QUESTIONS.length} answered`);
    } else if (domain === 'workout') {
      if (d.workout) {
        const name = { done: 'Workout done', rest: 'Planned rest', skip: 'Workout skipped' }[d.workout];
        const wt = workoutTypes(d.wtype);
        out.push(wt.length ? `${name} (${wt.join(', ')})` : name);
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
    } else if (domain === 'habits') {
      if (d.morning) out.push('Morning exercise');
      if (d.readMin) out.push(`Read ${d.readMin} min`);
      if (d.medMin) out.push(`Meditated ${d.medMin} min`);
      if (d.runKm) out.push(`Ran ${d.runKm} km`);
      if (d.steps) out.push(`${Number(d.steps).toLocaleString('en-US')} steps`);
      if (d.sleep) out.push(`Slept ${d.sleep} h`);
      if (d.smoked === 'no') out.push('No smoking');
      if (d.smoked === 'yes') out.push(d.smokeN ? `Smoked (${d.smokeN})` : 'Smoked');
      if (d.drank === 'no') out.push('No alcohol');
      if (d.drank === 'yes') out.push(d.drinkN ? `Drank (${d.drinkN})` : 'Drank');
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
      return [['Days with 2+ meals on plan', list.filter(d => (d.meals || 0) >= 2).length], ['Average meals on plan', mean(d => d.meals)]];
    }
    if (domain === 'habits') {
      return [['Morning exercise days', list.filter(d => d.morning).length], ['Reading minutes', sum(d => d.readMin)],
        ['Meditation minutes', sum(d => d.medMin)], ['Running km', Math.round(sum(d => d.runKm) * 10) / 10],
        ['Active days', list.filter(d => activeDay(d).level === 'active').length], ['Average steps', mean(d => d.steps)], ['Average sleep (h)', mean(d => d.sleep)], ['Smoke-free days', list.filter(d => d.smoked === 'no').length],
        ['Alcohol-free days', list.filter(d => d.drank === 'no').length]];
    }
    if (domain === 'career') {
      return [['Focus minutes', sum(d => d.careerMin)], ['Days studied', list.filter(d => (d.careerMin || 0) > 0).length],
        ['Problems solved', sum(d => d.problems)], ['Applications', sum(d => d.apps)], ['Interviews', sum(d => d.interviews)]];
    }
    return [['Average mood', mean(d => d.mood)], ['Average energy', mean(d => d.energy)],
      ['Good days', list.filter(d => d.rating === 'good').length], ['Hard days', list.filter(d => d.rating === 'bad').length],
      ['Days journaled', list.filter(d => answered(d) > 0).length], ['Wins noted', list.filter(d => d.win).length]];
  }

  const FEELINGS = ['Calm', 'Happy', 'Proud', 'Motivated', 'Grateful', 'Tired', 'Anxious', 'Stressed', 'Sad', 'Lonely', 'Angry', 'Numb'];
  const feelingsOf = v => (Array.isArray(v) ? v.filter(x => FEELINGS.includes(x)) : []);
  // Adds or removes a feeling, keeping at most `max` (the oldest pick drops first).
  function toggleFeeling(v, name, max = 3) {
    const cur = feelingsOf(v);
    return cur.includes(name) ? cur.filter(x => x !== name) : [...cur, name].slice(-max);
  }

  // The date a log belongs to. Before startHour (default 4 am) it is still the previous day.
  function logicalToday(now, startHour = 4) {
    return iso(new Date(now.getTime() - startHour * 3600000));
  }

  // The same calendar day n months back, clamped to the end of a shorter month.
  function monthsBack(date, n) {
    const [y, m, d] = date.split('-').map(Number);
    const t = new Date(y, m - 1 - n, 1, 12);
    const last = new Date(t.getFullYear(), t.getMonth() + 1, 0).getDate();
    t.setDate(Math.min(d, last));
    return iso(t);
  }

  // A past day worth showing again: 1 year, 6 months, 3 months or 1 month ago, whichever has a mood, line or win.
  function onThisDay(days, today) {
    for (const [n, label] of [[12, 'a year ago'], [6, '6 months ago'], [3, '3 months ago'], [1, 'a month ago']]) {
      const date = monthsBack(today, n), d = days[date];
      if (d && (d.mood || d.line || d.win)) return { date, label, mood: d.mood, line: d.line, win: d.win, feelings: feelingsOf(d.feelings) };
    }
    return null;
  }

  // Workout types as a list. Older entries stored a single string.
  function workoutTypes(v) {
    if (Array.isArray(v)) return v.filter(x => typeof x === 'string' && x);
    return typeof v === 'string' && v ? [v] : [];
  }

  function toggleWorkoutType(v, name) {
    const cur = workoutTypes(v);
    return cur.includes(name) ? cur.filter(x => x !== name) : [...cur, name];
  }

  // Totals and trends that show the effort is adding up.
  function proof(days, today) {
    const keys = Object.keys(days).filter(k => k <= today && Object.keys(days[k]).length).sort();
    const sum = f => keys.reduce((a, k) => a + (Number(days[k][f]) || 0), 0);
    const avgMood = (from, to) => avg(keys.filter(k => k >= from && k <= to).map(k => days[k].mood).filter(Boolean));
    return {
      daysLogged: keys.length, since: keys[0] || null,
      workouts: keys.filter(k => days[k].workout === 'done').length,
      focusHours: Math.round(sum('careerMin') / 6) / 10,
      goodDays: keys.filter(k => days[k].rating === 'good').length,
      roughDaysDone: keys.filter(k => days[k].rough && (days[k].workout === 'done' || (Number(days[k].careerMin) || 0) > 0 || days[k].meals >= 1)).length,
      wins: keys.filter(k => days[k].win).slice(-5).reverse().map(k => ({ date: k, text: days[k].win })),
      mood30: avgMood(shift(today, -29), today), moodPrev30: avgMood(shift(today, -59), shift(today, -30)),
    };
  }

  // Weight in kg from what the user typed. Accepts a comma or a dot. Returns undefined when not usable.
  function parseWeight(text) {
    const n = Number(String(text == null ? '' : text).trim().replace(',', '.'));
    if (!isFinite(n) || n < 20 || n > 400) return undefined;
    return Math.round(n * 10) / 10;
  }

  // [{date, kg}] oldest first, within the last `range` days (null = everything).
  function weightSeries(days, today, range) {
    const from = range ? shift(today, -(range - 1)) : '';
    return Object.keys(days).filter(k => k <= today && k >= from && parseWeight(days[k].weight) !== undefined).sort()
      .map(k => ({ date: k, kg: parseWeight(days[k].weight) }));
  }

  // Average of the entries in the 7 days up to and including each entry's date.
  function movingAverage(series, windowDays = 7) {
    const dn = d => Math.round(Date.parse(d + 'T00:00:00Z') / 86400000);
    return series.map(p => {
      const w = series.filter(q => dn(q.date) <= dn(p.date) && dn(q.date) > dn(p.date) - windowDays);
      return { date: p.date, kg: Math.round(w.reduce((a, q) => a + q.kg, 0) / w.length * 10) / 10 };
    });
  }

  function weightStats(series) {
    if (!series.length) return null;
    const kgs = series.map(p => p.kg), r = x => Math.round(x * 10) / 10;
    return { latest: series[series.length - 1].kg, first: series[0].kg, change: r(series[series.length - 1].kg - series[0].kg),
      min: Math.min(...kgs), max: Math.max(...kgs), count: series.length };
  }

  // Dates from today back `count` days, then extended to the oldest logged day within `count`.
  function historyDates(days, today, count) {
    const out = [];
    for (let i = 0; i < count; i++) out.push(shift(today, -i));
    return out;
  }

  return {
    iso, shift, mondayOf, avg, streakInfo, skipMode, skipLegacy, neutralFor, activeDay, activeMatrix, setStepGoal, getStepGoal, heatmap, weekSummary, weekProgress, normalizeGoals, DEFAULT_GOALS,
    LEVELS, describeDay, describeDomain, weekFacts, mealsFromEat, historyDates, DOMAINS, SLOTS,
    HABITS, sleepLevel, habitLevelOn, habitFirstSeen, habitMatrix, habitScore,
    QUESTIONS, RATING_NAMES, answered, addExercise, removeExercise, cleanExercise, exerciseCounts, monthGrid, dayMarkers,
    parseWeight, weightSeries, weightStats, movingAverage, proof, workoutTypes, toggleWorkoutType, logicalToday, monthsBack, onThisDay, FEELINGS, feelingsOf, toggleFeeling,
  };
});
