# Ascent

A private daily tracker for goals and habits (career, workout, eating, mood) as an installable web app.
Plain HTML, CSS and JavaScript with no build step. It works offline, and entries stay in the browser.

## Features

Five tabs. Every tab has day arrows, so you can open and fix any past day.

- **Home:** a progress ring for the day's habits, then tap-to-log habit rows: morning exercise (switch), reading, meditation, running and sleep (steppers), and yes or no questions for smoking and alcohol, each with an optional count. Below that: a day rating, tiles for each area, the **habit heatmap**, a month calendar, weekly goal bars, every logged day and backup.
- **Habit heatmap:** one strip per habit (morning exercise, reading, workout, meditation, running, healthy eating, sleep, smoke-free, alcohol-free) over 2, 4, 8 or 12 weeks, with how often you did it and the current streak. Darker is better. Grey means nothing was recorded.
- **Calendar:** a marker per day (good, okay or hard; workout done, rest or skipped; journal; photo; dashed border when nothing was logged). Tap a day to see everything from it.
- **Workout:** done, rest or skipped, type, minutes, effort and notes. Log the exact exercises by name (no weights or reps), with one-tap re-add. Post-workout photos for each day and a gallery.
- **Eating:** breakfast, lunch, dinner and snack with what you ate and whether it was on plan (meals on plan is counted for you), water and protein.
- **Career:** focus minutes, practice problems, applications, interviews, what you studied and a next step.
- **Motivation:** mood faces, energy, an overall day rating, a daily win, a four question journal, your why, weekly goals, a weekly review and a 28-day mood and energy chart.
- Forgiving streaks: one missed day never breaks a streak, two in a row do.
- Export a JSON backup, a photos file, or a CSV (one row per day), and import them again.

## Journal questions

Four short questions, answered in two to four sentences each: name the feeling and what set it off, three good things and why they happened, what you would say to a friend who had your day, and one small thing for tomorrow. They are deliberately short and forward-looking. Research on writing after a separation found that long, open-ended writing about the split can slow recovery for people who ruminate.

## Photos

Photos are resized to about 1280 pixels and stored in the browser's IndexedDB on the device. They are not uploaded. Export them from Home to keep a copy.

## Files

- `logic.js`: pure date, streak, heatmap and weekly summary logic.
- `logic.test.js`: unit tests. Run `node --test logic.test.js`.
- `app.js`: the screens. `photos.js`: photo storage and resizing. `sw.js`: offline cache. `insights/insights.py`: analysis of the CSV export.

## Insights

    python3 insights/insights.py ascent-YYYY-MM-DD.csv

It reports which habits go with next-day mood and energy, and weekly averages. It needs at least 8 paired days.

## Updating

Bump `V` in `sw.js` whenever a cached file changes so installed copies refresh.
