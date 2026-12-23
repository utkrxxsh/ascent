#!/usr/bin/env python3
"""Usage: python3 insights.py recovery-arc-YYYY-MM-DD.csv

Pairs behaviours with next-day mood and energy, and shows weekly trends.
Standard library only (needs Python 3.10+ for statistics.correlation).
"""
import csv
import statistics as st
import sys
from collections import defaultdict
from datetime import date, timedelta


def num(v):
    return float(v) if v not in ("", None) else None


def load(path):
    rows = {}
    with open(path, newline="", encoding="utf-8") as f:
        for r in csv.DictReader(f):
            rows[date.fromisoformat(r["date"])] = r
    return rows


def corr(xs, ys):
    pairs = [(x, y) for x, y in zip(xs, ys) if x is not None and y is not None]
    if len(pairs) < 8 or len({p[0] for p in pairs}) < 2 or len({p[1] for p in pairs}) < 2:
        return None, len(pairs)
    return st.correlation([p[0] for p in pairs], [p[1] for p in pairs]), len(pairs)


def main(path):
    rows = load(path)
    days = sorted(rows)
    print(f"{len(days)} days, {days[0]} to {days[-1]}\n")

    def series(field, shift=0):
        out = []
        for d in days:
            r = rows.get(d + timedelta(days=shift))
            out.append(num(r.get(field)) if r else None)
        return out

    workout = [1.0 if rows[d]["workout"] in ("done",) else (0.0 if rows[d]["workout"] == "skip" else None) for d in days]
    drivers = {
        "workout done": workout,
        "career minutes": series("career_minutes"),
        "meals on plan": series("meals_on_plan"),
        "water": series("water"),
        "workout minutes": series("workout_minutes"),
        "workout effort": series("workout_effort"),
        "protein (g)": series("protein"),
        "problems solved": series("problems_solved"),
    }
    print("Correlation with NEXT-day mood and energy (needs 8+ paired days):")
    for name, xs in drivers.items():
        cm, n = corr(xs, series("mood", 1))
        ce, _ = corr(xs, series("energy", 1))
        f = lambda c: "n/a" if c is None else f"{c:+.2f}"
        print(f"  {name:20s} mood {f(cm)}  energy {f(ce)}  (n={n})")

    weeks = defaultdict(list)
    for d in days:
        monday = d - timedelta(days=d.weekday())
        weeks[monday].append(rows[d])
    print("\nWeekly averages:")
    print("  week of     mood  energy  career_min  workouts  meals")
    for w in sorted(weeks):
        rs = weeks[w]
        m = lambda k: [num(r[k]) for r in rs if num(r[k]) is not None]
        avg = lambda v: f"{st.mean(v):5.1f}" if v else "  n/a"
        wo = sum(1 for r in rs if r["workout"] == "done")
        print(f"  {w}  {avg(m('mood'))} {avg(m('energy'))}   {avg(m('career_minutes'))}      {wo:>3}      {avg(m('meals_on_plan'))}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])
