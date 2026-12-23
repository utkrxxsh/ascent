# Ascent

A private daily tracker for goals and habits (career, workout, eating, mood) as an installable web app.
Plain HTML, CSS and JavaScript with no build step. It works offline, and entries stay in the browser.

## Features

Five tabs. Every tab has day arrows, so you can open and fix any past day.

- **Home:** today at a glance (one tile per area), weekly goal bars, every logged day newest first, and backup.
- **Workout:** done, rest or skipped, type, minutes, effort, body weight and notes. Week totals, streak, 12-week heatmap and recent workouts.
- **Eating:** breakfast, lunch, dinner and snack with what you ate and whether it was on plan (meals on plan is counted for you), water and protein. Week stats, streak and heatmap.
- **Career:** focus minutes, what you studied, practice problems, applications, interviews and a next step. Week stats, streak and heatmap.
- **Motivation:** mood, energy, a daily win, a one-line journal, your why, weekly goals you set yourself, a weekly review and a 28-day mood and energy chart.
- Forgiving streaks: one missed day never breaks a streak, two in a row do.
- Export a JSON backup or a CSV (one row per day) and import a backup.

## Files

- `logic.js`: pure date, streak, heatmap and weekly summary logic.
- `logic.test.js`: unit tests. Run `node --test logic.test.js`.
- `app.js`: the screens. `sw.js`: offline cache. `insights/insights.py`: analysis of the CSV export.

## Insights

    python3 insights/insights.py ascent-YYYY-MM-DD.csv

It reports which habits go with next-day mood and energy, and weekly averages. It needs at least 8 paired days.

## Updating

Bump `V` in `sw.js` whenever a cached file changes so installed copies refresh.
