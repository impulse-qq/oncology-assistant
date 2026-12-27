"""Exactly one HTTP exchange. Receivers and credentials are operator controlled."""

import http.client
import json
import os
from pathlib import Path
from urllib.parse import urlsplit

from .packet import compact

LIMIT = 2 * 1024 * 1024


class InvalidReply(Exception):
    pass


def secret():
    path = os.environ.get("OA_AI_KEY_FILE")
    if not path:
        return None
    key = Path(path).read_text(encoding="utf-8").strip()
    if not key or not key.isascii() or len(key) > 4096 or "\r" in key or "\n" in key:
        raise ValueError("Invalid model credential")
    return key


def call(config, input_text, key):
    url = urlsplit(config["base"] + "/chat/completions")
    connection = (
        http.client.HTTPSConnection
        if url.scheme == "https"
        else http.client.HTTPConnection
    )
    conn = connection(url.hostname, url.port, timeout=90)
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    if key:
        headers["Authorization"] = "Bearer " + key
    body = compact(
        {
            "model": config["model"],
            "stream": False,
            "max_tokens": config["max_tokens"],
            "messages": [
                {"role": "system", "content": config["system"]},
                {"role": "user", "content": input_text},
            ],
        }
    ).encode()
    try:
        conn.request("POST", url.path, body, headers)
        res = conn.getresponse()
        if res.status != 200:
            raise OSError("Unknown provider outcome")
        raw = res.read(LIMIT + 1)
        if len(raw) > LIMIT:
            raise InvalidReply
    finally:
        conn.close()
    try:
        values = json.loads(raw)["choices"]
        if (
            not isinstance(values, list)
            or len(values) != 1
            or values[0]["finish_reason"] != "stop"
        ):
            raise InvalidReply
        message = values[0]["message"]
        if any(
            message.get(k) is not None
            for k in ("tool_calls", "refusal", "function_call")
        ):
            raise InvalidReply
        return json.loads(message["content"])
    except (ValueError, LookupError, TypeError, AttributeError, RecursionError):
        raise InvalidReply from None
