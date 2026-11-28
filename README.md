# PL-300 Study Coach

An AI study coach for the Microsoft **PL-300 (Power BI Data Analyst)** exam that answers from
**Microsoft Learn** with links to its sources - and a full analytics pipeline that measures both the
learning and the coach:

```
Web app (GitHub Pages) --dataLayer--> Google Tag Manager --> GA4 --> BigQuery export --> SQL --> Looker Studio
        |
        +--> Cloudflare Worker --> LLM (Gemini; fallbacks swappable) + Microsoft Learn search
```

| Week | Deliverable | Status |
|---|---|---|
| 1 | [Tracking plan](docs/01_tracking_plan.md), static site emitting every planned event, Consent Mode, GTM loader, GitHub Pages deploy | done |
| 2 | Cloudflare Worker: LLM answers grounded in Microsoft Learn, citations, rate limit and provider fallback | planned |
| 3 | AI-generated quizzes by PL-300 skill area, ratings, full event coverage, DebugView QA | planned |
| 4-5 | Use it to study; weekly improvements driven by the data | planned |
| 6 | BigQuery analysis + Looker Studio dashboard: weak skill areas, answer quality by provider, latency and cost | planned |

**Privacy:** no question or answer text is ever sent to analytics - only lengths, timings, ratings and the
skill area. Analytics runs only after consent.

Run locally: `python -m http.server 8765 -d site`, then open http://localhost:8765 (events are logged in the
browser console while `debug` is on in `site/config.js`).
