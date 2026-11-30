# Tracking plan

The contract between the web app, Google Tag Manager, GA4 and every query in this repo. An event that is
not in this table is not sent; a parameter that is not here is not analysed. Changes go through this file
first (version and date at the bottom).

## Questions the data must answer

| # | Question | Owner | Events used |
|---|---|---|---|
| Q1 | Which PL-300 skill areas am I weakest in, and am I improving week by week? | Learner | `quiz_answered` |
| Q2 | Are the AI answers useful, and does that differ by model / provider? | Product | `answer_received`, `answer_rated`, `doc_link_clicked`, `explain_more_clicked` |
| Q3 | How fast are answers, and how often do they fail? | Engineering | `answer_received`, `error_shown` |
| Q4 | How do people use the site: which features, how long, do they come back? | Product | `virtual_page_view`, `session_start` (GA4 automatic), `quiz_started`, `quiz_completed` |
| Q5 | How much does each answer cost? | Engineering | `answer_received` (`input_tokens`, `output_tokens`, `provider`) |
| Q6 | How many visitors who reach the sign-in screen sign in, and where do sign-ins drop off? | Product | `sign_up`, `login_started`, `login`, `progress_deleted` |

## Rules

1. **No personal data in GA4.** The question text, the answer text and anything a user types are **never**
   sent - only their length and the skill area the app assigns. (GA4's terms forbid personal data, and a free-text
   field can contain it.)
2. **Event and parameter names are `snake_case`**, at most 40 characters; values at most 100 characters.
3. **Every event carries `app_version`** so a change in behaviour can be tied to a release.
4. **Analytics runs only after consent** (Consent Mode: `analytics_storage` is `denied` until the user accepts).
5. **Skill areas** use the four PL-300 domains below (verify against the current official study guide before the exam):
   `prepare_data`, `model_data`, `visualize_analyze`, `manage_secure`, plus `other` when a question fits none.

## Events

| Event | When it fires | Parameters | Answers |
|---|---|---|---|
| `virtual_page_view` | The app switches view (single-page app, so GA4's automatic page view fires only once) | `page_path`, `page_title` | Q4 |
| `consent_updated` | User accepts or declines analytics | `analytics_consent` (`granted` / `denied`) | - |
| `question_asked` | User sends a question to the coach | `question_length`, `question_index` (n-th question in the session), `skill_area` | Q2, Q4 |
| `answer_received` | The answer is shown | `provider` (`gemini` / `deepseek` / `claude` / `stub`), `model`, `latency_ms`, `answer_length`, `doc_links` (count of Microsoft Learn links), `input_tokens`, `output_tokens`, `skill_area`, `is_fallback` (0/1) | Q2, Q3, Q5 |
| `answer_rated` | User clicks helpful / not helpful | `rating` (`helpful` / `not_helpful`), `provider`, `model`, `skill_area` | Q2 |
| `doc_link_clicked` | User opens a Microsoft Learn link from an answer | `link_domain`, `link_path`, `provider` | Q2 |
| `explain_more_clicked` | User asks for a deeper explanation | `provider`, `skill_area` | Q2 |
| `quiz_started` | User starts a quiz | `skill_area` (domain or `mixed`), `quiz_length`, `quiz_mode` (`practice` / `exam`), `pool` (`all` / `new` / `wrong` / `flagged` / `retry`), `module` (`M01`-`M20` or `all`) | Q1, Q4 |
| `quiz_answered` | User submits one answer | `skill_area`, `question_type` (`single` / `multi` / `order` / `yesno` / `dropdown`), `module`, `quiz_mode`, `is_correct` (0/1), `time_to_answer_ms`, `question_id` | Q1 |
| `quiz_completed` | Results are shown (all answered, ended early or time ran out) | `skill_area`, `quiz_length`, `score` (correct answers), `duration_ms`, `quiz_mode`, `passed` (0/1, pass mark 70%) | Q1, Q4 |
| `error_shown` | The app shows an error | `error_type` (`network` / `rate_limit` / `provider` / `timeout` / `save_failed` / `progress_load` / `sign_in`), `provider` | Q3 |
| `sign_up` | *Retired in v0.5.0* (was: an anonymous trial account was created) | `method` (`anonymous`) | Q6 |
| `login_started` | User clicks *Sign in with Google* | `method` (`google`) | Q6 |
| `login` | Google sign-in completes (new account or trial account upgraded) | `method` (`google`) | Q6 |
| `progress_deleted` | User deletes their saved progress | - | Q6 |
| `question_flagged` | User flags or unflags a question for review | `question_id`, `skill_area`, `flagged` (0/1) | Q1 |
| `question_reported` | User sends an error report for a question | `question_id`, `skill_area`, `error_type` (reason: `wrong_answer` / `unclear` / `typo` / `outdated` / `other`) | Q1 |
| `report_resolved` | Admin marks a report fixed, dismissed or open again (dataLayer only, not sent to GA4) | `question_id`, `error_type` (new status) | - |

*v0.6.0:* admin pages and question error reports. `question_reported` reuses the `error_type` parameter for the reason, so GTM only needs the event name added to its trigger. Admin page views are `virtual_page_view` with `page_path` `/admin`.

*v0.6.1:* practice quizzes show a question map (right, wrong, fixed on retry) and let the learner retry a wrong question at once. Retries are not tracked or saved: the first answer stays the score, so `quiz_answered` and `quiz_attempts` keep measuring first-try accuracy.
*v0.5.0:* Google sign-in is required. Signed-out visitors see the sign-in screen (`virtual_page_view` with `page_path` `/login`); the anonymous trial and `sign_up` are gone. Funnel for Q6: `/login` view -> `login_started` -> `login`.
*v0.4.1:* several Learn modules can be chosen together; `quiz_started.module` then lists them, comma-separated (for example `M03,M04`).
*v0.4.0:* redesign. The interface is now in Vietnamese and opens on a new Home view (`virtual_page_view` with `page_path` `/home`); events and parameters are unchanged.
*v0.3.0:* the quiz uses the 486-question bank; `difficulty` is no longer sent (the bank has no difficulty), `question_type`, `module`, `quiz_mode`, `pool`, `passed` and `question_flagged` are new.
*v0.2.0:* account events added. `login_started` vs `login` measures how many sign-ins are abandoned at Google's consent screen.

GA4 also collects `session_start`, `first_visit` and `user_engagement` automatically.

## GA4 configuration this plan needs

Custom definitions (Admin -> Custom definitions), all **event-scoped**:

| Dimension | Parameter | | Metric | Parameter | Unit |
|---|---|---|---|---|---|
| Skill area | `skill_area` | | Latency | `latency_ms` | milliseconds |
| Provider | `provider` | | Input tokens | `input_tokens` | standard |
| Model | `model` | | Output tokens | `output_tokens` | standard |
| Rating | `rating` | | Time to answer | `time_to_answer_ms` | milliseconds |
| Difficulty (retired in v0.3.0) | `difficulty` | | Quiz score | `score` | standard |
| Error type | `error_type` | | | | |
| App version | `app_version` | | | | |
| Question type | `question_type` | | | | |
| Learn module | `module` | | | | |
| Quiz mode | `quiz_mode` | | | | |
| Sign-in method | `method` | | | | |

`is_correct`, `is_fallback`, `pool`, `passed` and `flagged` stay unregistered: analysis reads them from the BigQuery export, which keeps
every parameter whether it is registered or not.

**BigQuery export:** Admin -> Product links -> BigQuery, daily export. The analysis SQL in `sql/` reads
`events_*` from that export.

---
Version 1.0 - 2026-11-28
