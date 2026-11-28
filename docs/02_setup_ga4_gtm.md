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
