# Ascent

A private daily tracker for goals and habits (career, workout, eating, mood) as an installable web app.
Plain HTML, CSS and JavaScript with no build step. It works offline, and entries stay in the browser.

## Features

Five tabs. Every tab has day arrows, so you can open and fix any past day.

- **Motivation tab:** a 15 second check-in (mood face, up to 3 feeling chips, one optional line), Rough day mode, and a mood-coloured month grid. Everything else is folded away: Go deeper (energy, win, journal), Proof it is working, My plan (why, if-then plan and hard-day minimum per area), weekly review and goals. The one line and plan text are encrypted when sync encryption is on.
- **Home extras:** a 7-day strip (tap a day to fix it), an On this day card, and a gold Today card when every habit is done. A day runs until 4 am, so late-night logging lands on the right day.
- **Not today:** two levels on Home. **Light day** skips workouts, morning exercise, running, meditation and reading, but sleep, eating, smoking and drinking still count. **Day off** makes everything neutral, except that a cigarette or drink you log still counts. Neither breaks a streak or counts as a miss for what it covers. Skips made before the two levels existed read as Light days with blank sleep, eating, smoking and drinking left neutral. Skipped days show striped in the 7-day strip and the heatmap.
- **Weight:** type your weight in kg on the Workout tab (a comma or dot both work). The menu has a line graph with 1M, 3M, 1Y and All ranges, plus latest, change, lowest and highest.
- **Greeting:** Home says "Good morning, Utkarsh" and a short welcome shows on launch. Change the name in the menu.
- **Menu (top right):** a side drawer with Weight, Your name, Sync with Dropbox, App lock and Manual backup, kept off the Home screen. The dot on the button is green when synced, amber when sync is off and red when it needs attention.
- **Home:** a progress ring for the day's habits, then tap-to-log habit rows: morning exercise (switch), reading, meditation, running and sleep (steppers), and yes or no questions for smoking and alcohol, each with an optional count. Below that: a day rating, tiles for each area, the **habit heatmap**, a month calendar, weekly goal bars, every logged day and backup.
- **Habit heatmap:** one strip per habit (morning exercise, reading, workout, meditation, running, healthy eating, sleep, smoke-free, alcohol-free) over 2, 4, 8 or 12 weeks, with how often you did it and the current streak. Darker is better. Grey means nothing was recorded.
- **Calendar:** a marker per day (good, okay or hard; workout done, rest or skipped; journal; photo; dashed border when nothing was logged). Tap a day to see everything from it.
- **Workout:** done, rest or skipped, type, minutes, effort and notes. Log the exact exercises by name (no weights or reps), with one-tap re-add. Post-workout photos for each day and a gallery.
- **Eating:** breakfast, lunch, dinner and snack with what you ate and whether it was on plan (meals on plan is counted for you).
- **Career:** focus minutes, practice problems, applications, interviews, what you studied and a next step.
- **Motivation:** mood faces, energy, an overall day rating, a daily win, a four question journal, your why, weekly goals, a weekly review and a 28-day mood and energy chart.
- Forgiving streaks: one missed day never breaks a streak, two in a row do.
- **Dropbox sync:** entries, settings, goals, reviews and photos sync to your own Dropbox by themselves a few seconds after each change, and are pulled whenever you open the app. A new phone signs in once and everything comes back. The journal answers, win, why and review text can be encrypted on the phone with a passphrase before they upload, so Dropbox only holds ciphertext for them. Numbers and photos are not encrypted. If two phones edit the same day, the newer edit wins. Sign-in uses Dropbox's PKCE flow, so no secret is stored anywhere, and the app only sees its own App folder.
- **PIN lock:** an optional 4 to 8 digit PIN on opening the app and when it returns from the background (right away, after 1 minute or after 5). The PIN is stored only as a salted hash. Five wrong tries start a wait that grows with each miss. It keeps people who pick up your unlocked phone out of your entries. It is a screen lock, not encryption. A forgotten PIN has no bypass: the lock screen can erase this phone's copy, including the Dropbox sign-in, and you bring your data back from Dropbox.
- **Not listed by search engines:** the page asks crawlers not to index, cache or snippet it. That is a request to well-behaved crawlers, not access control. Anyone with the link can still open the empty app, and your data is never on the website.
- **Backup to Files:** one tap builds a single `.zip` with your entries and every photo as a normal `.jpg`, then opens the iPhone share sheet. Choose Save to Files (iCloud Drive or On My iPhone). A banner on Home reminds you when the last backup is a week old. Restore from the same zip. Photos can also be saved one at a time to the Photos app. A CSV (one row per day) is available for analysis.

## Journal questions

Four short questions, answered in two to four sentences each: name the feeling and what set it off, three good things and why they happened, what you would say to a friend who had your day, and one small thing for tomorrow. They are deliberately short and forward-looking. Research on writing after a separation found that long, open-ended writing about the split can slow recovery for people who ruminate.

## Photos and your data

Photos are resized to about 1280 pixels and stored in the browser's IndexedDB on the device. They are not uploaded. A web app on iPhone cannot save to Files in the background, so the safety net is the one-tap backup above. The Backup section also shows whether the app was opened from the Home Screen and whether Safari has agreed to keep the data.

## Files

- `logic.js`: pure date, streak, heatmap and weekly summary logic.
- `logic.test.js`: unit tests. Run `node --test logic.test.js`.
- `app.js`: the screens. `photos.js`: photo storage and resizing. `zip.js`: backup file writer and reader. `sync.js`: Dropbox sign-in, client, encryption and merge. `lock.js`: PIN hashing and wrong-guess delays (`node --test logic.test.js zip.test.js sync.test.js lock.test.js`). `sw.js`: offline cache. `insights/insights.py`: analysis of the CSV export.

## Insights

    python3 insights/insights.py ascent-YYYY-MM-DD.csv

It reports which habits go with next-day mood and energy, and weekly averages. It needs at least 8 paired days.

## Updating

Bump `V` in `sw.js` whenever a cached file changes so installed copies refresh.

## Setting up Dropbox sync (once)

1. Make a free Dropbox account if you do not have one.
2. At dropbox.com/developers/apps choose Create app, then Scoped access, then App folder, and name it anything.
3. On the Permissions tab tick `files.content.write` and `files.content.read`, then Submit.
4. On the Settings tab add the redirect URI shown in the app (for the hosted copy it is `https://utkrxxsh.github.io/ascent/`, with the final slash), and copy the App key.
5. In the app, tap the menu button at the top right, paste the App key under Sync with Dropbox, and choose Connect Dropbox.


## Watch steps and sleep (optional)

A web app on iPhone cannot read Apple Health or talk to a watch over Bluetooth. The bridge is a Shortcut:

1. Your watch app (for example Noise: NoiseFit) shares steps and sleep with Apple Health.
2. A daily iPhone Shortcut reads them from Health and saves a small file named `yyyy-MM-dd.json` into the `health-inbox` folder of Ascent's Dropbox app folder. Example content: `{"steps": 8421, "sleep": 7.5}`. Use `sleepMin` instead of `sleep` for minutes.
3. On its next sync Ascent reads the inbox, fills in steps and sleep, then deletes the files.

Rules: steps must be 0 to 200000 and sleep 0 to 24 hours or the value is ignored. Sleep you enter yourself is never replaced. The setup steps are in the app menu under Watch steps and sleep.


Run all tests with `node --test logic.test.js zip.test.js sync.test.js lock.test.js smoke.test.js`. `smoke.test.js` renders the real screens against a stubbed browser.
