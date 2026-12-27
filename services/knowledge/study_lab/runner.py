"""Child process only. Replay a single recorded response on a private loopback port."""

import asyncio
import json
import os
import secrets
import sys
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from importlib.metadata import version
from pathlib import Path

from knowledge.db import fingerprint
from knowledge.packet import Packet, validate

from .rdf import NS, catalog, documents, require, result, verify

INSTRUCTION = "Extract explicit relations only. Exclude background and negations."


def replay(packet, rows):
    require(version("ontocast") == "0.9.4", "unsupported adapter")
    seed, shapes, facts = documents(packet, rows)
    for folder, data in [("seed", seed), ("shapes", shapes)]:
        Path(folder).mkdir()
        Path(folder, "input.ttl").write_text(data, encoding="utf-8")
    text = packet.units[0].text
    key = secrets.token_urlsafe(32)
    calls = []
    ready = threading.Event()

    class Recording(BaseHTTPRequestHandler):
        def log_message(self, *_):
            pass

        def do_POST(self):
            if (
                self.path != "/v1/chat/completions"
                or self.headers.get("Authorization") != "Bearer " + key
            ):
                return self.send_error(403)
            calls.append("unexpected")
            if not ready.is_set() or len(calls) > 1:
                return self.send_error(400)
            request = json.loads(self.rfile.read(int(self.headers["content-length"])))
            prompt = "\n".join(m["content"] for m in request["messages"])
            if not all(
                s in prompt
                for s in [
                    "FactsRenderReport",
                    INSTRUCTION,
                    text,
                    *(row.predicate for row in rows),
                ]
            ):
                return self.send_error(400)
            calls[-1] = fingerprint(prompt)
            body = json.dumps(
                {
                    "id": "chatcmpl-replay",
                    "object": "chat.completion",
                    "created": 0,
                    "model": "gpt-4o-mini",
                    "choices": [
                        {
                            "index": 0,
                            "finish_reason": "stop",
                            "message": {
                                "role": "assistant",
                                "content": json.dumps({"semantic_graph": facts}),
                            },
                        }
                    ],
                    "usage": {
                        "prompt_tokens": 1,
                        "completion_tokens": 1,
                        "total_tokens": 2,
                    },
                }
            ).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    with HTTPServer(("127.0.0.1", 0), Recording) as stub:

        def local_only(event, args):
            if event == "socket.connect" and args[1] != stub.server_address:
                raise PermissionError("loopback replay only")

        sys.addaudithook(local_only)
        threading.Thread(target=stub.serve_forever, daemon=True).start()
        os.environ.update(
            LLM_PROVIDER="openai",
            LLM_MODEL_NAME="gpt-4o-mini",
            LLM_API_KEY=key,
            LLM_BASE_URL=f"http://127.0.0.1:{stub.server_port}/v1",
            LLM_MAX_INFLIGHT="1",
            LLM_CACHE_ENABLED="false",
            PARALLEL_WORKERS="1",
            CHUNK_CHUNKING_MODE="naive",
            FACTS_CRITIC_PASSES="0",
            ONTOLOGY_CRITIC_PASSES="0",
            ONTOLOGY_CONTEXT_REQUIRED="true",
            ONTOCAST_CACHE_DIR=str(Path("store").absolute()),
            LANGCHAIN_TRACING_V2="false",
            AGG_ENABLED="false",
            AGG_UNIT_SCOPED_FACT_IRIS="true",
            FACTS_SHACL_INFERENCE="none",
        )
        from fastapi.testclient import TestClient
        from ontocast.api.app import create_app
        from ontocast.cli.server import _abootstrap_tools

        rt = asyncio.run(
            _abootstrap_tools(
                tenant=None,
                project=None,
                wipe_vector_store=False,
                ontology_dir=str(Path("seed").absolute()),
                shapes_dir=str(Path("shapes").absolute()),
                flush_on_clean=False,
            )
        )
        app = create_app(
            tools=rt.tools,
            server_config=rt.config.server,
            head_chunks=None,
            active_tenant=rt.tenant,
            active_project=rt.project,
        )
        with TestClient(app) as client:
            before = catalog(client, seed)
            ready.set()
            answer = (
                client.post(
                    "/process_unit",
                    json={
                        "text": text,
                        "render_mode": "facts",
                        "strip_provenance": False,
                        "ontology_context_fixed_ontology_id": NS,
                        "facts_user_instruction": INSTRUCTION,
                    },
                )
                .raise_for_status()
                .json()
            )
            ready.clear()
            require(before == catalog(client, seed), "catalog changed")
        stub.shutdown()
    require(len(calls) == 1 and calls[0] != "unexpected", "unexpected model request")
    output = result(answer, len({r.subject for r in rows}))
    relations = verify(output, facts, shapes, text)
    return {
        "ontocast": "0.9.4",
        "externalCalls": 0,
        "replayedCalls": len(calls),
        "promptHash": calls[0],
        "seedHash": fingerprint(seed),
        "shapeHash": fingerprint(shapes),
        "observedCatalog": before,
        "unitVersionReceipt": False,
        "relations": relations,
        "explicitSHACL": True,
    }


if __name__ == "__main__":
    bundle = json.load(sys.stdin)
    packet = Packet.model_validate(bundle["packet"])
    rows = validate(packet, bundle["reply"]).units[0].rows
    Path("summary.json").write_text(json.dumps(replay(packet, rows)), encoding="utf-8")
