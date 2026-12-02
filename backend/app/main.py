"""Application factory and route wiring."""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncIterator

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import Settings, get_settings
from .db import init_db
from .deps import ruleset_stamp
from .engine import load_ruleset
from .routers import (
    analytics,
    auth,
    budgets,
    custom_categories,
    data,
    export,
    groups,
    labels,
    statements,
    sync,
    transactions,
)
from .security import FieldCipher, configure_logging
from .services.ratelimit import RateLimiter

log = logging.getLogger("gpay_analyser")


def create_app(settings: Settings | None = None) -> FastAPI:
    resolved = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        configure_logging()
        init_db(resolved)
        log.info("GPay Analyser API ready (data dir: %s)", resolved.data_dir)
        yield
        log.info("GPay Analyser API stopped")

    app = FastAPI(
        title="GPay Analyser API",
        version="1.0.0",
        description=(
            "Local-first personal finance API. Statements never leave the device "
            "unless the user explicitly enables sync."
        ),
        lifespan=lifespan,
    )

    app.state.settings = resolved
    app.state.cipher = FieldCipher(resolved.resolved_key_path())
    app.state.ruleset = load_ruleset(resolved.ruleset_path)
    app.state.ruleset_stamp = ruleset_stamp(Path(resolved.ruleset_path))
    app.state.limiter = RateLimiter(limit=12, window_seconds=60)

    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(resolved.allowed_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
    )

    @app.middleware("http")
    async def security_headers(request: Request, call_next):
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Cache-Control"] = "no-store"
        if request.url.path.startswith("/api/"):
            response.headers["Content-Security-Policy"] = "default-src 'none'"
        return response

    @app.get("/api/health")
    def health() -> JSONResponse:
        return JSONResponse({
            "status": "ok",
            "version": "1.0.0",
            "syncEnabled": resolved.allow_cloud_sync,
            "storage": "local-sqlite",
        })

    app.include_router(auth.router)
    app.include_router(statements.router)
    app.include_router(groups.router)
    app.include_router(labels.router)
    app.include_router(transactions.router)
    app.include_router(analytics.router)
    app.include_router(budgets.router)
    app.include_router(custom_categories.router)
    app.include_router(export.router)
    app.include_router(sync.router)
    app.include_router(data.router)
    return app


app = create_app()
