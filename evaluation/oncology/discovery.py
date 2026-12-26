"""Run LDR on the same complete 30-day PubMed discovery window used by the app.

The direct run uses no model. The two report runs use the loopback model.
Save local traces outside the repository.
"""

import argparse
import json
import re
import time
import urllib.parse
import urllib.request
from pathlib import Path

from local_deep_research.mcp import server
from local_deep_research.web_search_engines.engines.search_engine_pubmed import PubMedSearchEngine

QUERY = '("breast cancer" AND "quality of life" AND fatigue) AND ("2026/11/26"[EDAT] : "2026/12/25"[EDAT])'
SOURCES = re.compile(r"pubmed\.ncbi\.nlm\.nih\.gov/(\d+)")
trace = []
original = PubMedSearchEngine._search_pubmed


def reference():
    params = urllib.parse.urlencode({"tool": "oncology_assistant", "db": "pubmed", "retmode": "json",
                                    "retmax": 100, "term": QUERY})
    url = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?" + params
    with urllib.request.urlopen(url, timeout=60) as response:
        data = json.load(response)["esearchresult"]
    if data.get("errorlist") or not data["idlist"] or int(data["count"]) != len(data["idlist"]):
        raise ValueError("Incomplete PubMed reference")
    result = {"query": QUERY, "standard": data["idlist"], "total": int(data["count"]),
              "translation": data.get("querytranslation")}
    for limit in (10, 100):
        time.sleep(0.8)
        engine = PubMedSearchEngine(max_results=limit, get_abstracts=False, get_full_text=False,
                                    optimize_queries=False)
        failures = []
        result[f"ldr_{limit}"] = engine._search_pubmed(QUERY, failures=failures)
        result[f"errors_{limit}"] = [type(e).__name__ for e in failures]
    return result


def record(engine, query, *, failures=None):
    started = time.monotonic()
    values = original(engine, query, failures=failures)
    trace.append({"terms": query, "ids": list(values), "max": engine.max_results,
                  "elapsed": round((time.monotonic() - started) * 1000),
                  "errors": [type(e).__name__ for e in (failures or [])]})
    return values


def run(args):
    trace.clear()
    if args.action == "reference":
        args.out.write_text(json.dumps(reference(), indent=2))
        return
    PubMedSearchEngine._search_pubmed = record
    listed = server.list_search_engines()
    names = [s["name"] for s in listed["engines"]]
    if "pubmed" not in names:
        raise RuntimeError("PubMed unavailable")
    print("discovered", len(names), "engines including pubmed", flush=True)
    result = {"query": QUERY, "engines": names}
    if args.action == "direct":
        for limit in [10, 100]:
            trace.clear()
            response = server.search(QUERY, engine="pubmed", max_results=limit)
            urls = [r.get("link", "") for r in response.get("results", [])]
            ids = [m[1] for url in urls if (m := SOURCES.search(url))]
            result[str(limit)] = {"status": response["status"], "total": len(urls),
                                  "ids": ids, "trace": list(trace), "error": response.get("error_type")}
            print("MCP", limit, response["status"], len(urls), len(ids), flush=True)
            time.sleep(1)
    else:
        from local_deep_research.api.settings_utils import create_settings_snapshot
        from local_deep_research.api.research_functions import generate_report
        overrides = {
            "llm.provider": "openai_endpoint", "llm.model": "oa-eval", "llm.temperature": 0,
            "llm.require_local_endpoint": True,
            "llm.openai_endpoint.url": "http://127.0.0.1:19651/v1", "llm.openai_endpoint.api_key": "local-only",
            "llm.max_tokens": 640, "search.tool": "pubmed", "search.iterations": 1,
            "search.questions_per_iteration": 1, "search.snippets_only": True,
            "search.engine.web.pubmed.default_params.optimize_queries": False,
            "search.engine.web.pubmed.default_params.get_full_text": False,
            "search.engine.web.pubmed.default_params.max_results": 10,
        }
        # This alternate configuration is a separate run, not a retry to be
        # pooled with the default report. LDR also has a *global* result cap
        # and a strategy-specific iteration budget.
        limited = {
            "search.search_strategy": "source-based", "search.max_results": 10,
            "llm.context_window_unrestricted": False, "llm.context_window_size": 8192,
            "llm.local_context_window_size": 8192,
        } if args.action == "report-sources" else {}
        overrides.update(limited)
        settings = create_settings_snapshot(overrides=overrides)
        for key in ["llm.provider", "llm.model", "search.tool", "llm.openai_endpoint.url",
                    "llm.require_local_endpoint", *limited]:
            raw = settings[key]
            if (raw.get("value") if isinstance(raw, dict) else raw) != overrides[key]:
                raise RuntimeError(f"Did not apply {key}")
        result["mode"] = args.action
        started = time.monotonic()
        try:
            report = generate_report(QUERY, settings_snapshot=settings, searches_per_section=1)
        except Exception as error:
            args.out.write_text(json.dumps({**result, "trace": trace, "error": type(error).__name__}))
            raise
        content = report.get("content", "")
        args.out.with_suffix(".md").write_text(content)
        result["report"] = {"characters": len(content), "trace": trace,
                            "elapsed": round((time.monotonic() - started) * 1000),
                            "error": report.get("error_type") or bool(report.get("error")),
                            "ids": list(dict.fromkeys(SOURCES.findall(content)))}
    args.out.write_text(json.dumps(result, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["reference", "direct", "report", "report-sources"])
    parser.add_argument("out", type=Path)
    run(parser.parse_args())
