# Setting up GA4, Google Tag Manager and the BigQuery export

All free. Done once, in the owner's own Google account.

## 1. GA4 property and web stream
1. analytics.google.com -> Admin -> **Create property** (time zone and currency of your choice).
2. **Data streams -> Web**, URL `https://vuhongvi.github.io/pl300-study-coach/`.
3. In the stream's **Enhanced measurement** settings, turn **off** "Page changes based on browser history events":
   the app sends its own `virtual_page_view`, and both would count every view twice.
4. Copy the **Measurement ID** (`G-...`).

## 2. Custom definitions
Admin -> Custom definitions: create the event-scoped dimensions and metrics listed in
[01_tracking_plan.md](01_tracking_plan.md#ga4-configuration-this-plan-needs).

## 3. Google Tag Manager
1. tagmanager.google.com -> create an account and a **Web** container. Copy its ID (`GTM-...`).
2. `python tools/gtm_container.py G-YOURID` writes `gtm/pl300-gtm-container.json`.
3. GTM -> Admin -> **Import container** -> choose the file -> workspace *Default* -> **Merge** (rename conflicts).
   It adds the Google tag, one GA4 event tag, one trigger and a Data Layer Variable per parameter.
   If the import is rejected, create the same items by hand: one *Data Layer Variable* per parameter, a
   *Custom Event* trigger with the regex from the generator, a *Google tag* on All Pages and a *GA4 Event* tag
   with event name `{{Event}}` and the parameter table.
4. Put the `GTM-...` ID in `site/config.js` (`gtmId`) and push - the site redeploys itself.

## 4. Test before publishing the container
1. GTM -> **Preview**, enter the site URL, accept analytics in the banner, ask a question, take the quiz.
2. In Tag Assistant every planned event should show the *GA4 event* tag as **fired**.
3. GA4 -> Admin -> **DebugView** shows the events with their parameters.
4. GTM -> **Submit** -> Publish.

## 5. BigQuery export
GA4 -> Admin -> Product links -> **BigQuery links** -> Link -> choose the Google Cloud project
-> **Daily** export. Tables `analytics_<property id>.events_YYYYMMDD` appear from the next day.
In the BigQuery Sandbox, tables expire after 60 days: the analysis step keeps a snapshot in the repo.

## As configured (2026-11-28)
| Item | Value |
|---|---|
| GA4 property | PL-300 Study Coach, property `566099149` (Vietnam time, VND) |
| Web stream | `pl300-web`, measurement ID `G-RPZ31H43E2`; enhanced measurement without history page changes, site search or form interactions |
| Custom definitions | 11 event dimensions (`question_type`, `module`, `quiz_mode`, `method` added for 0.3.0), 5 event metrics (`latency_ms`, `time_to_answer_ms` in milliseconds) |
| GTM container | `GTM-M9F4VMMJ`, version 5 published (2 tags, 1 trigger, 33 Data Layer Variables; v3 added the account events, v4 the quiz parameters of app 0.3.0, v5 `question_reported`) |
| Consent | basic consent mode: `site/index.html` loads GTM only after the visitor clicks *Allow*, so nothing reaches Google before consent |
| BigQuery | daily export to Google Cloud project `pl300-study-coach` (BigQuery Sandbox, no billing account, US); dataset `analytics_566099149` |

Verified on the live site: no request to Google before *Allow*; after it, `quiz_answered` arrives with
`skill_area`, `question_id`, `is_correct` and `app_version`.

**Costs: none.** No billing account is linked to the Cloud project, so BigQuery runs as the Sandbox
(10 GB storage, 1 TB queries a month, tables expire after 60 days) and streaming export is unavailable by design.

GTM's *Container quality* panel flags two items, both expected:
- **0% consent rate.** The app never asks for ad consent, so the `ad_*` signals stay denied on purpose.
- **Only one administrator.** This is a one-person portfolio account.

Re-importing the generated file: always choose **Merge -> Overwrite conflicting**. *Overwrite* would delete GTM's built-in variables.
