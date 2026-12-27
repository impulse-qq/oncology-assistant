"""Only application-specific data crosses this API. No arbitrary SQL or Cypher."""

import os

import psycopg
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from .db import connect
from .extractions import router as extractions
from .links import router

app = FastAPI(
    title="Oncology knowledge service",
    version="1",
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)
app.include_router(router)
app.include_router(extractions)


@app.middleware("http")
async def limits(request: Request, call_next):
    if request.method not in {"GET", "POST"}:
        return JSONResponse({"detail": "method"}, status_code=405)
    if request.method == "POST":
        size = request.headers.get("content-length", "")
        if (
            request.headers.get("transfer-encoding")
            or not size.isdigit()
            or len(size) > 7
            or int(size) > 262144
        ):
            return JSONResponse({"detail": "body_limit"}, status_code=413)
        if (
            request.headers.get("content-type", "").split(";")[0].lower()
            != "application/json"
        ):
            return JSONResponse({"detail": "json_required"}, status_code=415)
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(RequestValidationError)
def invalid(request, exc):
    # FastAPI's standard diagnostics echo the rejected input.
    return JSONResponse({"detail": "invalid_request"}, status_code=422)


@app.exception_handler(psycopg.Error)
def unavailable(request, exc):
    return JSONResponse({"detail": "storage_unavailable"}, status_code=503)


@app.get("/healthz")
def health():
    with connect() as db:
        db.execute("SELECT 1 FROM oa.releases LIMIT 1")
    return {"ok": True, "graph": os.getenv("OA_GRAPH", "sql")}


@app.get("/v1/catalogs/current")
def catalog():
    with connect() as db:
        row = db.execute(
            "SELECT content,signature,manifest FROM oa.releases ORDER BY release DESC LIMIT 1"
        ).fetchone()
        if not row:
            raise HTTPException(404, "no_published_directory")
        return row
