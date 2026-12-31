# PL-300 Study Coach

A web app I built to practise for the Microsoft **PL-300 (Power BI Data Analyst)** exam, with tracking designed before the first screen. The app is in Vietnamese.

**I no longer use or maintain it.** The database behind the sign-in is offline, so signing in and saving progress do not work. The code and the tracking plan stay here as a record.

## What I built

- 486 practice questions in five formats, each with an explanation and a link to its page on Microsoft Learn.
- Practice mode and a timed exam mode, with filters by exam area, by module and by history (new, wrong, flagged).
- Google sign-in, saved progress, and admin pages for reported questions.
- A [tracking plan](docs/01_tracking_plan.md) that starts from questions, then events, sent through Google Tag Manager to GA4.

## What I did not build

- The AI coach that answers from Microsoft Learn. Only the screen exists.
- The analysis of the tracking data in BigQuery and a Looker Studio dashboard.

```
Web app (GitHub Pages) -> Google Tag Manager -> GA4        built
GA4 -> BigQuery -> SQL -> Looker Studio                    not built
```

**Privacy:** no question or answer text is ever sent to analytics - only lengths, timings, ratings and the
skill area. Analytics runs only after consent.

Run locally: `python -m http.server 8765 -d site`, then open http://localhost:8765 (events are logged in the
browser console while `debug` is on in `site/config.js`).

## Licence

Font: Be Vietnam Pro, SIL Open Font License 1.1 ([`site/fonts/OFL.txt`](site/fonts/OFL.txt)). Practice questions: each links to its page on Microsoft Learn; for the terms of that content, see the source.
