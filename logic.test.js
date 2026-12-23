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

test('describeDay lists what was logged, in order', () => {
  const d = { mood: 4, energy: 3, careerMin: 45, apps: 1, workout: 'done', wtype: 'Gym', meals: 2, water: 6 };
  assert.deepStrictEqual(L.describeDay(d, [{ held: true }, { held: false }]), [
    'Mood 4', 'Energy 3', '45 min focus', '1 application', 'Workout done (Gym)',
    '2 of 3 meals on plan', '6 glasses of water', '2 pauses, 1 held off',
  ]);
  assert.deepStrictEqual(L.describeDay({ workout: 'rest', careerMin: 0, meals: 0 }, []), ['0 min focus', 'Planned rest', '0 of 3 meals on plan']);
  assert.deepStrictEqual(L.describeDay(undefined, []), []);
});

test('historyDates runs from today backwards', () => {
  assert.deepStrictEqual(L.historyDates({}, T, 3), ['2026-12-23', '2026-12-22', '2026-12-21']);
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
