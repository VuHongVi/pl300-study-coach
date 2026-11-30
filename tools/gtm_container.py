"""Generate a Google Tag Manager container (import file) from the tracking plan.

    python tools/gtm_container.py G-XXXXXXXXXX      # writes gtm/pl300-gtm-container.json

What it creates (GTM -> Admin -> Import container -> Merge):
- one Data Layer Variable per event parameter in docs/01_tracking_plan.md
- a Google tag (GA4 configuration) firing on every page
- one GA4 Event tag that forwards every planned event with its parameters
- a Custom Event trigger matching exactly the planned event names
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
# The owner's GTM container (public identifiers; GTM's importer looks these up)
ACCOUNT_ID, CONTAINER_ID, PUBLIC_ID = "6408691459", "289209799", "GTM-M9F4VMMJ"

EVENTS = ["virtual_page_view", "consent_updated", "question_asked", "answer_received", "answer_rated",
          "doc_link_clicked", "explain_more_clicked", "quiz_started", "quiz_answered", "quiz_completed", "error_shown",
          "sign_up", "login_started", "login", "progress_deleted",
          "question_flagged", "question_reported"]
PARAMS = ["app_version", "page_path", "page_title", "analytics_consent", "question_length", "question_index",
          "skill_area", "provider", "model", "latency_ms", "answer_length", "doc_links", "input_tokens",
          "output_tokens", "is_fallback", "rating", "link_domain", "link_path", "quiz_length", "difficulty",
          "is_correct", "time_to_answer_ms", "question_id", "score", "duration_ms", "error_type", "method",
          "question_type", "module", "quiz_mode", "pool", "passed", "flagged"]


def t(key: str, value: str) -> dict:
    return {"type": "TEMPLATE", "key": key, "value": value}


def container(measurement_id: str) -> dict:
    variables = [{
        "variableId": str(100 + i), "name": f"DLV - {p}", "type": "v",
        "parameter": [{"type": "INTEGER", "key": "dataLayerVersion", "value": "2"},
                      {"type": "BOOLEAN", "key": "setDefaultValue", "value": "false"},
                      t("name", p)],
    } for i, p in enumerate(PARAMS)]
    trigger = {
        "triggerId": "10", "name": "CE - tracking plan events", "type": "CUSTOM_EVENT",
        "customEventFilter": [{"type": "MATCH_REGEX", "parameter": [
            t("arg0", "{{_event}}"), t("arg1", "^(" + "|".join(EVENTS) + ")$")]}],
    }
    google_tag = {
        "tagId": "1", "name": "Google tag - GA4", "type": "googtag",
        "parameter": [t("tagId", measurement_id)],
        "firingTriggerId": ["2147479553"],  # built-in All Pages trigger
        "tagFiringOption": "ONCE_PER_EVENT",
    }
    event_tag = {
        "tagId": "2", "name": "GA4 event - tracking plan", "type": "gaawe",
        "parameter": [
            t("eventName", "{{Event}}"),
            t("measurementIdOverride", measurement_id),
            {"type": "LIST", "key": "eventSettingsTable", "list": [
                {"type": "MAP", "map": [t("parameter", p), t("parameterValue", "{{DLV - " + p + "}}")]} for p in PARAMS]},
        ],
        "firingTriggerId": ["10"],
        "tagFiringOption": "ONCE_PER_EVENT",
    }
    ids = {"accountId": ACCOUNT_ID, "containerId": CONTAINER_ID}
    for entity in [google_tag, event_tag, trigger, *variables]:
        entity.update(ids)
        entity.setdefault("fingerprint", "0")
    return {
        "exportFormatVersion": 2,
        "exportTime": "2026-11-28 00:00:00",
        "containerVersion": {
            **ids,
            "containerVersionId": "0",
            "container": {**ids, "name": "pl300-study-coach", "publicId": PUBLIC_ID,
                          "usageContext": ["WEB"], "fingerprint": "0"},
            "tag": [google_tag, event_tag],
            "trigger": [trigger],
            "variable": variables,
            "builtInVariable": [{**ids, "type": "EVENT", "name": "Event"}],
        },
    }


def main() -> None:
    mid = sys.argv[1] if len(sys.argv) > 1 else "G-XXXXXXXXXX"
    if not mid.startswith("G-"):
        raise SystemExit("usage: python tools/gtm_container.py G-XXXXXXXXXX")
    out = ROOT / "gtm" / "pl300-gtm-container.json"
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps(container(mid), indent=2) + "\n", encoding="utf-8")
    print(f"{out.relative_to(ROOT)}: 2 tags, 1 trigger, {len(PARAMS)} variables for {mid}")


if __name__ == "__main__":
    main()
