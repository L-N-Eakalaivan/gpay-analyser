"""Runtime configuration.

Everything is optional and defaulted so the desktop sidecar starts with no
setup: data lives in a per-user application directory and nothing leaves the
machine unless the user configures sync.
"""
from __future__ import annotations

import os
import sys
from dataclasses import dataclass, field
from pathlib import Path

if getattr(sys, "frozen", False):
    # PyInstaller sidecar: data files land in the unpacked bundle root, not in a
    # source checkout, so PROJECT_ROOT has to follow the bundle instead.
    PROJECT_ROOT = Path(getattr(sys, "_MEIPASS", Path(sys.executable).resolve().parent))
else:
    PROJECT_ROOT = Path(__file__).resolve().parents[2]
SHARED_RULESET = PROJECT_ROOT / "shared" / "categories.json"


def _default_data_dir() -> Path:
    override = os.environ.get("GPAY_DATA_DIR")
    if override:
        return Path(override).expanduser().resolve()
    if os.name == "nt":  # pragma: no cover - platform specific
        base = Path(os.environ.get("LOCALAPPDATA", Path.home() / "AppData" / "Local"))
        return base / "GPayAnalyser"
    return Path.home() / ".local" / "share" / "gpay-analyser"


@dataclass(frozen=True)
class Settings:
    data_dir: Path = field(default_factory=_default_data_dir)
    db_path: Path | None = None
    key_path: Path | None = None
    ruleset_path: Path = SHARED_RULESET
    # Sync is opt-in. In local-only mode the API still works but the sync
    # endpoints refuse and no outbound connection is ever made.
    allow_cloud_sync: bool = True
    token_ttl_hours: int = 24 * 7
    max_upload_bytes: int = 12 * 1024 * 1024
    allowed_origins: tuple[str, ...] = (
        "http://localhost:1420",
        "http://127.0.0.1:1420",
        # Tauri v2 wrapped the webview on Windows as http://tauri.localhost; macOS
        # and Linux keep tauri://localhost. Both spellings are needed or the
        # packaged app's requests fail preflight.
        "tauri://localhost",
        "http://tauri.localhost",
        "https://tauri.localhost",
        "http://localhost:8081",
        "http://127.0.0.1:8081",
    )

    def resolved_db_path(self) -> Path:
        return self.db_path or (self.data_dir / "gpay-analyser.db")

    def resolved_key_path(self) -> Path:
        return self.key_path or (self.data_dir / "secrets.key")


def get_settings() -> Settings:
    """Build settings from the environment (evaluated per call for tests)."""
    data_dir = _default_data_dir()
    data_dir.mkdir(parents=True, exist_ok=True)
    return Settings(
        data_dir=data_dir,
        allow_cloud_sync=os.environ.get("GPAY_ALLOW_SYNC", "1") not in {"0", "false", "False"},
    )
