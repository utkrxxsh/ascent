# Ascent

A private daily tracker for goals and habits (career, workout, eating, mood) as an installable web app.
Plain HTML, CSS and JavaScript with no build step. It works offline, and entries stay in the browser.

## Features

- Two-minute daily check-in: mood, energy, urge to reach out, one line, career minutes and applications, workout, meals.
- Forgiving streaks: one missed day never breaks a streak, two in a row do. Current and best are shown.
- Weekly goals you set yourself (workouts, focus hours, applications, days eating on plan), with progress bars on Arc and a one-line summary on Today.
- A "my why" note shown on the Today tab.
- History tab: every day with what you logged, newest first. Tap a day to open it, fill in a missed day or fix one. Arrows on the Today screen step through days.
- Last 12 weeks heatmap for workout, career, eating and mood.
- Pause button: a two-minute timer and a place to write a message instead of sending it. Logs whether you held off.
- Weekly review with an auto summary and one focus, which shows on the Today tab.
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
