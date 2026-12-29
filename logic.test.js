const test = require('node:test');
const assert = require('node:assert');
const L = require('./logic.js');

const done = { workout: 'done' };
const ok = d => d.workout === 'done' || d.workout === 'rest';
const T = '2026-12-23'; // a Wednesday

function run(spec) { // spec: array of 'o' (ok) or 'x' (logged miss) or '.' (no entry), last char is today
  const days = {};
  spec.split('').forEach((c, i) => {
    const k = L.shift(T, i - (spec.length - 1));
    if (c === 'o') days[k] = done; else if (c === 'x') days[k] = { workout: 'skip' };
  });
  return L.streakInfo(days, T, ok);
}

test('plain run of ok days', () => assert.deepStrictEqual(run('ooooo'), { current: 5, best: 5 }));
test('one miss does not break the streak', () => assert.deepStrictEqual(run('ooxoo'), { current: 4, best: 4 }));
test('an unlogged day counts as a miss, not a break', () => assert.deepStrictEqual(run('oo.oo'), { current: 4, best: 4 }));
test('two misses in a row break it', () => assert.deepStrictEqual(run('ooxxoo'), { current: 2, best: 2 }));
test('best survives a later break', () => assert.deepStrictEqual(run('oooooxxoo'), { current: 2, best: 5 }));
test('today not logged yet is not a miss', () => assert.deepStrictEqual(run('ooo.'), { current: 3, best: 3 }));
test('yesterday missed and today not logged keeps it alive', () => assert.deepStrictEqual(run('oox.'), { current: 2, best: 2 }));
test('two missed days then nothing is zero', () => assert.strictEqual(run('ooxx.').current, 0));
test('empty data', () => assert.deepStrictEqual(L.streakInfo({}, T, ok), { current: 0, best: 0 }));

test('mondayOf returns the Monday of that week', () => {
  assert.strictEqual(L.mondayOf('2026-12-23'), '2026-12-21');
  assert.strictEqual(L.mondayOf('2026-12-21'), '2026-12-21');
  assert.strictEqual(L.mondayOf('2026-12-27'), '2026-12-21'); // Sunday
});

test('heatmap is weeks x 7, starts on a Monday, marks the future', () => {
  const days = { [T]: { mood: 5 }, '2026-12-21': { mood: 1 } };
  const cells = L.heatmap(days, T, 'mood', 12);
  assert.strictEqual(cells.length, 84);
  assert.strictEqual(cells[0].date, L.shift(L.mondayOf(T), -77));
  assert.strictEqual(L.mondayOf(cells[0].date), cells[0].date);
  const byDate = Object.fromEntries(cells.map(c => [c.date, c]));
  assert.strictEqual(byDate[T].level, 4);
  assert.strictEqual(byDate['2026-12-21'].level, 0);
  assert.strictEqual(byDate['2026-12-22'].level, null);
  assert.strictEqual(byDate['2026-12-24'].future, true);
  assert.strictEqual(byDate[T].future, false);
});

test('track levels', () => {
  assert.strictEqual(L.LEVELS.career({ careerMin: 0 }), 0);
  assert.strictEqual(L.LEVELS.career({ careerMin: 60 }), 4);
  assert.strictEqual(L.LEVELS.career({ careerMin: 200 }), 4);
  assert.strictEqual(L.LEVELS.career({}), null);
  assert.strictEqual(L.LEVELS.workout({ workout: 'rest' }), 2);
  assert.strictEqual(L.LEVELS.eating({ meals: 3 }), 4);
  assert.strictEqual(L.LEVELS.eating({ meals: 0 }), 0);
  assert.strictEqual(L.LEVELS.mood({}), null);
});

test('weekSummary', () => {
  const days = {
    '2026-12-21': { mood: 4, workout: 'done', careerMin: 60, apps: 2 },
    '2026-12-22': { mood: 2, workout: 'skip', careerMin: 30 },
    '2026-12-14': { mood: 5 }, // previous week, ignored
  };
  const urges = [
    { date: '2026-12-22', held: true },
    { date: '2026-12-22', held: false },
    { date: '2026-12-10', held: true },
  ];
  const s = L.weekSummary(days, urges, '2026-12-21', T);
  assert.deepStrictEqual(
    { logged: s.logged, workouts: s.workouts, focus: s.focusMinutes, apps: s.applications, mood: s.mood, urges: s.urges, held: s.urgesHeld },
    { logged: 2, workouts: 1, focus: 90, apps: 2, mood: 3, urges: 2, held: 1 }
  );
  assert.strictEqual(L.weekSummary({}, [], '2026-12-21', T).mood, null);
});

test('describeDay lists what was logged by domain, in order', () => {
  const d = { mood: 4, energy: 3, win: 'Shipped it', workout: 'done', wtype: 'Gym', wMin: 50, wInt: 4, meals: 2, careerMin: 45, topic: 'Graphs', problems: 2, apps: 1, interviews: 1 };
  assert.deepStrictEqual(L.describeDay(d), [
    'Mood 4', 'Energy 3', 'Win: Shipped it',
    'Workout done (Gym)', '50 min', 'Effort 4 of 5',
    '2 of 3 meals on plan',
    '45 min focus', 'Studied: Graphs', '2 problems solved', '1 application', '1 interview',
  ]);
  assert.deepStrictEqual(L.describeDay({ workout: 'rest', careerMin: 0, meals: 0 }), ['Planned rest', '0 of 3 meals on plan', '0 min focus']);
  assert.deepStrictEqual(L.describeDay(undefined), []);
});

test('describeDomain shows meal text and flags off-plan meals', () => {
  const d = { eat: { breakfast: { text: 'Eggs', ok: true }, snack: { text: 'Chips', ok: false }, lunch: { ok: true } } };
  assert.deepStrictEqual(L.describeDomain(d, 'eating'), ['Breakfast: Eggs', 'Snack: Chips (off plan)']);
});

test('mealsFromEat counts on-plan breakfast, lunch and dinner only', () => {
  assert.strictEqual(L.mealsFromEat(undefined), undefined);
  assert.strictEqual(L.mealsFromEat({ snack: { ok: true } }), undefined);
  assert.strictEqual(L.mealsFromEat({ breakfast: { ok: true }, lunch: { ok: false }, snack: { ok: true } }), 1);
  assert.strictEqual(L.mealsFromEat({ breakfast: { ok: true }, lunch: { ok: true }, dinner: { ok: true } }), 3);
});

test('weekFacts per domain counts this week only', () => {
  const days = {
    '2026-12-21': { workout: 'done', wMin: 40, wInt: 4, meals: 3, careerMin: 60, problems: 2, mood: 4, win: 'x' },
    '2026-12-22': { workout: 'done', wMin: 20, wInt: 2, meals: 1, careerMin: 0, apps: 2, interviews: 1, mood: 2 },
    '2026-12-14': { workout: 'done', wMin: 999 },
  };
  const f = (dom) => Object.fromEntries(L.weekFacts(days, '2026-12-21', T, dom));
  assert.deepStrictEqual(f('workout'), { Sessions: 2, Minutes: 60, 'Different exercises': 0, 'Average effort': 3, 'Planned rest days': 0, Skipped: 0 });
  assert.strictEqual(f('eating')['Days with 2+ meals on plan'], 1);
  assert.strictEqual(f('eating')['Average meals on plan'], 2);
  assert.strictEqual(f('eating')['Average water (glasses)'], undefined);
  assert.deepStrictEqual(Object.keys(f('eating')), ['Days with 2+ meals on plan', 'Average meals on plan']);
  assert.strictEqual(f('career')['Days studied'], 1);
  assert.strictEqual(f('career')['Problems solved'], 2);
  assert.strictEqual(f('career').Interviews, 1);
  assert.strictEqual(f('mood')['Average mood'], 3);
  assert.strictEqual(f('mood')['Wins noted'], 1);
});

test('historyDates runs from today backwards', () => {
  assert.deepStrictEqual(L.historyDates({}, T, 3), ['2026-12-23', '2026-12-22', '2026-12-21']);
});

test('exercises: add, dedupe ignoring case, remove, clean', () => {
  assert.deepStrictEqual(L.addExercise(undefined, '  Push   ups '), ['Push ups']);
  assert.deepStrictEqual(L.addExercise(['Push ups'], 'push UPS'), ['Push ups']);
  assert.deepStrictEqual(L.addExercise(['Squat'], ''), ['Squat']);
  assert.deepStrictEqual(L.addExercise(['Squat'], 'Plank'), ['Squat', 'Plank']);
  assert.deepStrictEqual(L.removeExercise(['Squat', 'Plank'], 'Squat'), ['Plank']);
  assert.strictEqual(L.cleanExercise('x'.repeat(100)).length, 60);
});

test('exerciseCounts ranks by use and merges spellings', () => {
  const days = {
    '2026-12-20': { exercises: ['Squat', 'Plank'] },
    '2026-12-21': { exercises: ['squat', 'Lunges'] },
    '2026-12-22': { exercises: ['Plank', 'Squat'] },
  };
  assert.deepStrictEqual(L.exerciseCounts(days), [['Squat', 3], ['Plank', 2], ['Lunges', 1]]);
});

test('workout facts show the exercises and count different ones', () => {
  const d = { workout: 'done', exercises: ['Squat', 'Plank'] };
  assert.deepStrictEqual(L.describeDomain(d, 'workout'), ['Workout done', 'Exercises: Squat, Plank']);
  const days = { '2026-12-21': { exercises: ['Squat', 'Plank'] }, '2026-12-22': { exercises: ['squat', 'Lunges'] } };
  assert.strictEqual(Object.fromEntries(L.weekFacts(days, '2026-12-21', T, 'workout'))['Different exercises'], 3);
});

test('journal questions: four of them, counted when answered', () => {
  assert.strictEqual(L.QUESTIONS.length, 4);
  assert.deepStrictEqual(L.QUESTIONS.map(q => q.id), ['q1', 'q2', 'q3', 'q4']);
  assert.strictEqual(L.answered({ q1: 'ok', q2: '   ', q4: 'x' }), 2);
  assert.strictEqual(L.answered(undefined), 0);
  assert.deepStrictEqual(L.describeDomain({ rating: 'bad', q1: 'a', q2: 'b' }, 'mood'), ['Hard day', 'Journal: 2 of 4 answered']);
});

test('monthGrid covers the month in whole Monday-first weeks', () => {
  const g = L.monthGrid(2026, 11); // December 2026 starts on a Tuesday
  assert.strictEqual(g.length, 5);
  assert.ok(g.every(w => w.length === 7));
  assert.strictEqual(g[0][0].date, '2026-11-30');
  assert.strictEqual(g[0][0].inMonth, false);
  assert.strictEqual(g[0][1].date, '2026-12-01');
  assert.strictEqual(g[0][1].inMonth, true);
  assert.strictEqual(g[4][6].date, '2027-01-03');
  const feb = L.monthGrid(2027, 1); // February 2027 starts on a Monday and has 28 days
  assert.strictEqual(feb.length, 4);
  assert.strictEqual(feb[0][0].date, '2027-02-01');
  assert.strictEqual(L.monthGrid(2026, 0).flat().filter(c => c.inMonth).length, 31);
});

test('dayMarkers', () => {
  assert.deepStrictEqual(L.dayMarkers(undefined, 0), { logged: false, rating: null, workout: null, journal: false, photos: false });
  assert.deepStrictEqual(L.dayMarkers({ rating: 'good', workout: 'skip', q3: 'x' }, 2), { logged: true, rating: 'good', workout: 'skip', journal: true, photos: true });
  assert.strictEqual(L.dayMarkers({ journal: 'old one liner' }, 0).journal, true);
});

test('sleepLevel favours 7 to 9 hours', () => {
  assert.strictEqual(L.sleepLevel(undefined), null);
  assert.strictEqual(L.sleepLevel(0), null);
  assert.deepStrictEqual([3, 4.5, 5.5, 6.5, 7, 8, 9, 9.5, 11].map(L.sleepLevel), [0, 1, 2, 3, 4, 4, 4, 3, 0]);
});

test('habit levels', () => {
  const h = Object.fromEntries(L.HABITS.map(x => [x.id, x]));
  assert.strictEqual(h.morning.level({ morning: true }), 4);
  assert.strictEqual(h.morning.level({}), null);
  assert.deepStrictEqual([5, 15, 30, 90].map(m => h.reading.level({ readMin: m })), [1, 2, 3, 4]);
  assert.deepStrictEqual([3, 5, 10, 25].map(m => h.meditation.level({ medMin: m })), [1, 2, 3, 4]);
  assert.deepStrictEqual([1, 2, 4, 8].map(k => h.running.level({ runKm: k })), [1, 2, 3, 4]);
  assert.strictEqual(h.smoke.level({ smoked: 'no' }), 4);
  assert.strictEqual(h.smoke.level({ smoked: 'yes' }), 0);
  assert.strictEqual(h.smoke.level({}), null);
  assert.strictEqual(h.alcohol.level({ drank: 'yes' }), 0);
  assert.strictEqual(h.alcohol.ok({ drank: 'no' }), true);
  assert.strictEqual(h.sleep.ok({ sleep: 6.5 }), false);
  assert.strictEqual(h.workout.ok({ workout: 'rest' }), true);
});

test('habitMatrix: blanks are misses only after first use, empty days stay empty', () => {
  const days = {
    '2026-12-18': { mood: 3 },
    '2026-12-20': { readMin: 20 },
    '2026-12-21': { mood: 3, smoked: 'no' },
    '2026-12-22': { mood: 4, readMin: 30, smoked: 'yes' },
  };
  const m = Object.fromEntries(L.habitMatrix(days, T, 7).map(r => [r.id, r]));
  const lv = id => m[id].cells.map(c => c.level);
  // days: 17,18,19,20,21,22,23
  assert.deepStrictEqual(lv('reading'), [null, null, null, 2, 0, 3, null]);
  assert.deepStrictEqual(lv('smoke'), [null, null, null, null, 4, 0, null]);
  assert.strictEqual(m.reading.counted, 3);
  assert.strictEqual(m.reading.done, 2);
  assert.strictEqual(Math.round(m.reading.rate * 100), 67);
  assert.strictEqual(m.smoke.rate, 0.5);
  assert.strictEqual(L.habitMatrix({}, T, 3)[0].rate, null);
  assert.strictEqual(m.reading.cells.length, 7);
  assert.strictEqual(m.reading.cells[6].date, T);
});

test('habitScore counts done habits', () => {
  const s = L.habitScore({ morning: true, readMin: 10, sleep: 7.5, smoked: 'no', drank: 'yes', meals: 3, workout: 'done' });
  assert.strictEqual(s.total, 10);
  assert.strictEqual(s.done, 6);
  assert.strictEqual(L.habitScore(undefined).done, 0);
});

test('habit facts and week facts', () => {
  const d = { morning: true, readMin: 20, medMin: 10, runKm: 3.5, sleep: 7.5, smoked: 'yes', smokeN: 3, drank: 'no' };
  assert.deepStrictEqual(L.describeDomain(d, 'habits'),
    ['Morning exercise', 'Read 20 min', 'Meditated 10 min', 'Ran 3.5 km', 'Slept 7.5 h', 'Smoked (3)', 'No alcohol']);
  const f = Object.fromEntries(L.weekFacts({ '2026-12-21': d, '2026-12-22': { drank: 'no', smoked: 'no', readMin: 10 } }, '2026-12-21', T, 'habits'));
  assert.strictEqual(f['Reading minutes'], 30);
  assert.strictEqual(f['Alcohol-free days'], 2);
  assert.strictEqual(f['Smoke-free days'], 1);
  assert.strictEqual(f['Running km'], 3.5);
  assert.strictEqual(f['Average sleep (h)'], 7.5);
});

test('normalizeGoals fills defaults and rejects bad values', () => {
  assert.deepStrictEqual(L.normalizeGoals(undefined), L.DEFAULT_GOALS);
  const g = L.normalizeGoals({ workouts: '3', focusHours: 0, applications: -2, eatingDays: 'x' });
  assert.deepStrictEqual(g, { workouts: 3, focusHours: 10, applications: 5, eatingDays: 5 });
});

test('weekProgress counts this week only and caps the ratio at 1', () => {
  const days = {
    '2026-12-21': { workout: 'done', careerMin: 90, apps: 3, meals: 3 },
    '2026-12-22': { workout: 'done', careerMin: 30, apps: 4, meals: 1 },
    '2026-12-23': { workout: 'skip', meals: 2 },
    '2026-12-14': { workout: 'done', careerMin: 600 }, // last week, ignored
    '2026-12-24': { workout: 'done' }, // after today, ignored
  };
  const p = Object.fromEntries(L.weekProgress(days, '2026-12-21', T, { workouts: 2, focusHours: 4 }).map(r => [r.key, r]));
  assert.strictEqual(p.workouts.value, 2);
  assert.strictEqual(p.workouts.done, true);
  assert.strictEqual(p.focusHours.value, 2);
  assert.strictEqual(p.focusHours.ratio, 0.5);
  assert.strictEqual(p.applications.value, 7);
  assert.strictEqual(p.applications.ratio, 1);
  assert.strictEqual(p.eatingDays.value, 2);
  assert.strictEqual(p.eatingDays.target, 5);
});

test('parseWeight accepts dot or comma and rejects nonsense', () => {
  assert.strictEqual(L.parseWeight('72.5'), 72.5);
  assert.strictEqual(L.parseWeight(' 72,46 '), 72.5);
  assert.strictEqual(L.parseWeight(80), 80);
  ['', 'abc', '5', '1000', null, undefined].forEach(v => assert.strictEqual(L.parseWeight(v), undefined));
});

test('weightSeries and weightStats', () => {
  const days = { '2026-01-01': { weight: 80 }, '2026-01-10': { weight: '79,2' }, '2026-01-20': { weight: 78 }, '2026-01-21': {}, '2026-02-01': { weight: 70 } };
  const all = L.weightSeries(days, '2026-01-25', null);
  assert.deepStrictEqual(all.map(p => p.kg), [80, 79.2, 78]);
  assert.deepStrictEqual(L.weightSeries(days, '2026-01-25', 10).map(p => p.date), ['2026-01-20']);
  const s = L.weightStats(all);
  assert.deepStrictEqual([s.latest, s.change, s.min, s.max, s.count], [78, -2, 78, 80, 3]);
  assert.strictEqual(L.weightStats([]), null);
});

test('workout types are multi select and accept old single strings', () => {
  assert.deepStrictEqual(L.workoutTypes('Run'), ['Run']);
  assert.deepStrictEqual(L.workoutTypes(undefined), []);
  assert.deepStrictEqual(L.toggleWorkoutType('Run', 'Strength'), ['Run', 'Strength']);
  assert.deepStrictEqual(L.toggleWorkoutType(['Run', 'Strength'], 'Run'), ['Strength']);
  assert.ok(L.describeDay({ workout: 'done', wtype: ['Run', 'Yoga'] }).join(' ').includes('Run, Yoga'));
});

test('movingAverage uses a 7 day window', () => {
  const s = [{ date: '2026-01-01', kg: 80 }, { date: '2026-01-03', kg: 78 }, { date: '2026-01-20', kg: 70 }];
  assert.deepStrictEqual(L.movingAverage(s).map(p => p.kg), [80, 79, 70]);
});

test('proof totals, wins and rough days', () => {
  const days = {
    '2026-03-01': { workout: 'done', mood: 2, win: 'first', rating: 'good', careerMin: 60 },
    '2026-03-20': { rough: true, careerMin: 20, mood: 4, win: 'second' },
    '2026-03-21': { rough: true },
    '2026-04-01': {},
  };
  const p = L.proof(days, '2026-03-25');
  assert.strictEqual(p.daysLogged, 3);
  assert.strictEqual(p.workouts, 1);
  assert.strictEqual(p.focusHours, 1.3);
  assert.strictEqual(p.roughDaysDone, 1);
  assert.deepStrictEqual(p.wins.map(w => w.text), ['second', 'first']);
  assert.strictEqual(p.mood30, 3);
  assert.strictEqual(L.proof({}, '2026-03-25').daysLogged, 0);
});

test('feelings keep at most three and ignore unknown names', () => {
  assert.deepStrictEqual(L.toggleFeeling(undefined, 'Calm'), ['Calm']);
  assert.deepStrictEqual(L.toggleFeeling(['Calm', 'Proud', 'Tired'], 'Sad'), ['Proud', 'Tired', 'Sad']);
  assert.deepStrictEqual(L.toggleFeeling(['Calm', 'Proud'], 'Calm'), ['Proud']);
  assert.deepStrictEqual(L.feelingsOf(['Calm', 'Nope']), ['Calm']);
  const f = L.describeDomain({ mood: 4, feelings: ['Calm', 'Proud'], line: 'good run' }, 'mood');
  assert.ok(f.includes('Feeling: calm, proud') && f.includes('Note: good run'));
});

test('logical day, months back and on this day', () => {
  assert.strictEqual(L.logicalToday(new Date(2026, 11, 24, 2, 30)), '2026-12-23');
  assert.strictEqual(L.logicalToday(new Date(2026, 11, 24, 4, 0)), '2026-12-24');
  assert.strictEqual(L.monthsBack('2026-03-31', 1), '2026-02-28');
  assert.strictEqual(L.monthsBack('2026-01-15', 12), '2025-01-15');
  assert.strictEqual(L.monthsBack('2026-01-15', 3), '2025-10-15');
  const days = { '2025-12-23': { mood: 4, line: 'good run' }, '2026-06-23': { mood: 2 }, '2026-09-23': {} };
  const m = L.onThisDay(days, '2026-12-23');
  assert.strictEqual(m.date, '2025-12-23');
  assert.strictEqual(m.label, 'a year ago');
  assert.strictEqual(L.onThisDay({ '2026-09-23': { mood: 3 } }, '2026-12-23').label, '3 months ago');
  assert.strictEqual(L.onThisDay({}, '2026-12-23'), null);
});

const H = id => L.HABITS.find(h => h.id === id);
const neutralOf = id => d => L.neutralFor(H(id), d);

test('skip modes: Light day covers effort habits, Day off covers blanks, slips and done habits always count', () => {
  const lite = { skip: 'lite' }, hard = { skip: 'hard' }, old = { skip: true };
  assert.strictEqual(L.skipMode(old), 'lite');
  assert.strictEqual(L.skipMode(hard), 'hard');
  assert.strictEqual(L.skipMode({}), null);
  // effort habits are neutral on both levels
  ['workout', 'morning', 'running', 'meditation', 'reading'].forEach(id => {
    assert.ok(L.neutralFor(H(id), lite), id + ' lite');
    assert.ok(L.neutralFor(H(id), hard), id + ' hard');
  });
  // guardrails are not neutral on a Light day
  ['eating', 'sleep', 'smoke', 'alcohol'].forEach(id => assert.ok(!L.neutralFor(H(id), lite), id + ' lite stays counted'));
  // on a Day off blanks are neutral, but a logged cigarette or drink still counts
  assert.ok(L.neutralFor(H('sleep'), hard) && L.neutralFor(H('eating'), hard));
  assert.ok(L.neutralFor(H('smoke'), { skip: 'hard' }));
  assert.ok(!L.neutralFor(H('smoke'), { skip: 'hard', smoked: 'yes' }));
  assert.ok(!L.neutralFor(H('alcohol'), { skip: 'hard', drank: 'yes' }));
  // an old skip: blank guardrails stay neutral, logged ones count
  assert.ok(L.neutralFor(H('sleep'), old) && L.neutralFor(H('smoke'), old));
  assert.ok(!L.neutralFor(H('smoke'), { skip: true, smoked: 'yes' }));
  // a habit that was done counts as done, skip or not
  assert.ok(!L.neutralFor(H('workout'), { skip: 'lite', workout: 'done' }));
});

test('skipped days do not break streaks, but only for what the skip covers', () => {
  const ok = d => d.workout === 'done';
  const days = { '2026-03-01': { workout: 'done' }, '2026-03-02': { skip: 'lite' }, '2026-03-03': {}, '2026-03-04': { workout: 'done' } };
  assert.strictEqual(L.streakInfo(days, '2026-03-04', ok, neutralOf('workout')).current, 2);
  const noSkip = Object.assign({}, days, { '2026-03-02': {} });
  assert.strictEqual(L.streakInfo(noSkip, '2026-03-04', ok, neutralOf('workout')).current, 1);
  // a Light day does not protect sleep: two empty days in a row still break it
  const sleepOk = d => d.sleep >= 7;
  const sd = { '2026-03-01': { sleep: 8 }, '2026-03-02': { skip: 'lite' }, '2026-03-03': { skip: 'lite' }, '2026-03-04': { sleep: 8 } };
  assert.strictEqual(L.streakInfo(sd, '2026-03-04', sleepOk, neutralOf('sleep')).current, 1);
  // but the same two days as old skips keep it alive
  const old = { '2026-03-01': { sleep: 8 }, '2026-03-02': { skip: true }, '2026-03-03': { skip: true }, '2026-03-04': { sleep: 8 } };
  assert.strictEqual(L.streakInfo(old, '2026-03-04', sleepOk, neutralOf('sleep')).current, 2);
  // a logged drink on a Day off breaks the alcohol streak
  const drinkOk = d => d.drank === 'no';
  const dr = { '2026-03-01': { drank: 'no' }, '2026-03-02': { skip: 'hard', drank: 'yes' }, '2026-03-03': { skip: 'hard', drank: 'yes' }, '2026-03-04': { drank: 'no' } };
  assert.strictEqual(L.streakInfo(dr, '2026-03-04', drinkOk, neutralOf('alcohol')).current, 1);
});

test('heatmap cells, ring and labels follow the skip mode', () => {
  const days = { '2026-03-01': { workout: 'done', sleep: 8 }, '2026-03-02': { skip: 'lite', sleep: 5 } };
  const rows = L.habitMatrix(days, '2026-03-02', 2);
  const wk = rows.find(r => r.id === 'workout'), sl = rows.find(r => r.id === 'sleep');
  assert.deepStrictEqual(wk.cells.map(c => c.skip), [false, true]);
  assert.deepStrictEqual(sl.cells.map(c => c.skip), [false, false]);
  assert.strictEqual(wk.counted, 1);
  const lite = L.habitScore({ skip: 'lite', sleep: 8, smoked: 'no' });
  assert.deepStrictEqual([lite.done, lite.total], [2, 4]);
  assert.deepStrictEqual([L.habitScore({ skip: 'hard' }).total], [0]);
  const old = L.habitScore({ skip: true, smoked: 'no' });
  assert.deepStrictEqual([old.done, old.total], [1, 1]);
  assert.deepStrictEqual([L.habitScore({}).total], [10]);
  assert.ok(L.describeDomain({ skip: 'hard' }, 'mood').includes('Day off'));
  assert.ok(L.describeDomain({ skip: 'lite' }, 'mood').includes('Light day'));
  assert.ok(L.describeDomain({ skip: true }, 'mood').includes('Light day'));
});

test('steps habit follows the daily goal', () => {
  const h = L.HABITS.find(x => x.id === 'steps');
  assert.strictEqual(h.group, 'effort');
  assert.strictEqual(L.setStepGoal(undefined), 8000);
  assert.strictEqual(L.setStepGoal('10,000'), 10000);
  assert.strictEqual(L.setStepGoal('5'), 8000);
  assert.strictEqual(L.setStepGoal('abc'), 8000);
  L.setStepGoal(10000);
  assert.deepStrictEqual([0, 3000, 5000, 7500, 10000, 15000].map(n => h.level({ steps: n })), [null, 1, 2, 3, 4, 4]);
  assert.ok(h.ok({ steps: 10000 }) && !h.ok({ steps: 9999 }) && !h.ok({}));
  // a Light day makes a blank steps day neutral, but 12,000 steps still counts
  assert.ok(L.neutralFor(h, { skip: 'lite' }) && !L.neutralFor(h, { skip: 'lite', steps: 12000 }));
  const ok = d => h.ok(d), nl = d => L.neutralFor(h, d);
  const days = { '2026-03-01': { steps: 11000 }, '2026-03-02': { skip: 'lite' }, '2026-03-03': {}, '2026-03-04': { steps: 12000 } };
  assert.strictEqual(L.streakInfo(days, '2026-03-04', ok, nl).current, 2);
  L.setStepGoal(undefined);
});

test('activeDay reads physical activity from what is logged', () => {
  L.setStepGoal(8000);
  assert.strictEqual(L.activeDay({}).level, 'none');
  assert.strictEqual(L.activeDay({ workout: 'rest' }).level, 'none');
  assert.strictEqual(L.activeDay({ workout: 'skip' }).level, 'none');
  const w = L.activeDay({ workout: 'done', wtype: ['Run', 'Yoga'] });
  assert.strictEqual(w.level, 'active');
  assert.deepStrictEqual(w.reasons, ['Workout: run, yoga']);
  assert.strictEqual(L.activeDay({ morning: true }).level, 'active');
  assert.deepStrictEqual(L.activeDay({ runKm: 3 }).reasons, ['Run 3 km']);
  assert.strictEqual(L.activeDay({ steps: 8000 }).level, 'active');
  assert.deepStrictEqual(L.activeDay({ steps: 12345 }).reasons, ['12,345 steps']);
  assert.strictEqual(L.activeDay({ steps: 4000 }).level, 'light');
  assert.strictEqual(L.activeDay({ steps: 3999 }).level, 'none');
  assert.strictEqual(L.activeDay({ wMin: 25 }).level, 'light');
  assert.strictEqual(L.activeDay({ exercises: ['Squat'] }).level, 'active');
  // a strong signal also lists the lighter ones
  assert.deepStrictEqual(L.activeDay({ morning: true, steps: 5000 }).reasons, ['Morning exercise', '5,000 steps']);
  const m = L.activeMatrix({ '2026-03-01': { runKm: 2 }, '2026-03-02': { steps: 4500 }, '2026-03-03': { mood: 3 } }, '2026-03-04', 4);
  assert.deepStrictEqual(m.cells.map(c => c.level), [4, 2, 0, null]);
  assert.strictEqual(m.counted, 3);
  assert.strictEqual(m.done, 1);
  assert.ok(L.weekFacts({ '2026-03-02': { runKm: 2 }, '2026-03-03': { morning: true } }, '2026-03-02', '2026-03-04', 'habits').some(([k, v]) => k === 'Active days' && v === 2));
});
