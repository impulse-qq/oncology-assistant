"""Prepare PaperQA's sparse control in isolation from the local inference server.

Capture and replay the actual Docs.aquery request, so indexing and inference
do not have to coexist in memory. No publisher requests or remote metadata.
"""

import argparse
import asyncio
import json
import os
from pathlib import Path
from time import perf_counter

from controls import MODEL, corpus, queries, write

os.environ["LITELLM_LOCAL_MODEL_COST_MAP"] = "True"
os.environ["OPENAI_API_KEY"] = "unused"
os.environ["OPENAI_API_BASE"] = "http://127.0.0.1:19651/v1"


class Captured(Exception):
    pass


class Deferred:
    def __init__(self, request=None, result=None):
        self.messages = request
        self.result = result

    async def call_single(self, *, messages, name, **kwargs):
        if name != "answer":
            raise ValueError("Unexpected model call " + name)
        payload = [{"role": str(m.role), "content": m.content} for m in messages]
        if self.result is None:
            self.messages = payload
            raise Captured
        if self.messages != payload:
            raise ValueError("Native prompt changed, cannot replay inference")
        from lmi import LLMResult
        usage = self.result["usage"]
        return LLMResult(text=self.result["answer"], model=MODEL,
                         prompt_count=usage["prompt_tokens"], completion_count=usage["completion_tokens"])


def map_source(text, doc):
    body = "\n".join(s["text"] for s in doc["sections"])
    start = body.find(text)
    if start == -1 or start != body.rfind(text):
        return []
    offset = 0
    ids = []
    for i, s in enumerate(doc["sections"], 1):
        right = offset + len(s["text"])
        # Do not count one or two coincidental boundary words as a hit.
        if min(start + len(text), right) - max(start, offset) >= 80:
            ids.append(doc["id"] + ":" + str(i))
        offset = right + 1
    return ids


async def main(args):
    from paperqa import Docs, Settings

    settings = Settings(embedding="sparse", llm="openai/" + MODEL, summary_llm="openai/" + MODEL,
                        temperature=0, parsing={"use_doc_details": False, "multimodal": False,
                                               "reader_config": {"chunk_chars": 850, "overlap": 80}},
                        answer={"evidence_k": 10, "answer_max_sources": 10, "evidence_skip_summary": True,
                                "max_concurrent_requests": 1, "answer_length": "at most 100 words"})
    collection = Docs()
    source = {doc["id"]: doc for doc in corpus(args.corpus)}
    d = args.out / "paperqa-texts"
    d.mkdir(parents=True, exist_ok=True)
    for key, doc in source.items():
        path = d / (key + ".txt")
        path.write_text("\n".join(s["text"] for s in doc["sections"]))
        await collection.aadd(path, citation=key, docname=key, title=key, settings=settings)
    if set(source) != {doc.docname for doc in collection.docs.values()}:
        raise RuntimeError("PaperQA did not load all the articles")
    print(len(collection.docs), "articles", len(collection.texts), "chunks")
    for case, lang, question in queries():
        name = f"paperqa-{case['id']}-{lang}"
        path = args.out / (name + ".json")
        t = perf_counter()
        session = await collection.aget_evidence(question, settings=settings)
        elapsed = round((perf_counter() - t) * 1000)
        # aget_evidence uses a set. Stable ordering is vital for replay.
        session.contexts.sort(key=lambda c: (c.text.doc.docname, c.text.name, c.text.text))
        passages = []
        for context in session.contexts:
            item = context.text
            docid = item.doc.docname
            ids = map_source(item.text, source[docid])
            passages.append({"article": docid, "name": item.name, "paragraphs": ids, "text": item.text})
        if args.replay:
            from paperqa.utils import get_citation_ids
            recorded = json.loads(path.read_text())
            if recorded["passages"] != passages:
                raise ValueError("PaperQA context changed: " + name)
            result = json.loads((args.out / "native" / (name + ".json")).read_text())
            if result["status"] == "truncated":
                print(name, "truncated, no answer to format", flush=True)
                continue
            model = Deferred(recorded["messages"], result)
            answer = await collection.aquery(session, settings=settings, llm_model=model)
            valid = {c.id: c.text.name for c in answer.contexts}
            keys = get_citation_ids(result["answer"])
            write(args.out / "native-formatted" / path.name, {
                "raw": answer.raw_answer, "formatted": answer.formatted_answer,
                "recognized": [valid[k] for k in keys if k in valid],
                "unknown_keys": sum(k not in valid for k in keys),
                "bibliography": [name for name in dict.fromkeys(valid.values())
                                 if f"({name}): " in answer.references],
                "usage": answer.token_counts, "language": lang, "id": case["id"],
            })
        else:
            model = Deferred()
            try:
                await collection.aquery(session, settings=settings, llm_model=model)
            except Captured:
                pass
            if not model.messages:
                raise ValueError(name + " has no native answer request")
            write(path, {"id": case["id"], "language": lang, "passages": passages, "elapsed": elapsed,
                         "messages": model.messages})
        print(name, len(passages), sum(bool(p["paragraphs"]) for p in passages), elapsed, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("corpus", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--replay", action="store_true")
    asyncio.run(main(parser.parse_args()))
