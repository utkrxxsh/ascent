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
  const d = { mood: 4, energy: 3, win: 'Shipped it', workout: 'done', wtype: 'Gym', wMin: 50, wInt: 4, meals: 2, water: 6, protein: 90, careerMin: 45, topic: 'Graphs', problems: 2, apps: 1, interviews: 1 };
  assert.deepStrictEqual(L.describeDay(d), [
    'Mood 4', 'Energy 3', 'Win: Shipped it',
    'Workout done (Gym)', '50 min', 'Effort 4 of 5',
    '2 of 3 meals on plan', '6 glasses of water', '90 g protein',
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
    '2026-12-21': { workout: 'done', wMin: 40, wInt: 4, meals: 3, water: 8, careerMin: 60, problems: 2, mood: 4, win: 'x' },
    '2026-12-22': { workout: 'done', wMin: 20, wInt: 2, meals: 1, careerMin: 0, apps: 2, interviews: 1, mood: 2 },
    '2026-12-14': { workout: 'done', wMin: 999 },
  };
  const f = (dom) => Object.fromEntries(L.weekFacts(days, '2026-12-21', T, dom));
  assert.deepStrictEqual(f('workout'), { Sessions: 2, Minutes: 60, 'Different exercises': 0, 'Average effort': 3, 'Planned rest days': 0, Skipped: 0 });
  assert.strictEqual(f('eating')['Days with 2+ meals on plan'], 1);
  assert.strictEqual(f('eating')['Average meals on plan'], 2);
  assert.strictEqual(f('eating')['Average protein (g)'], '-');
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
