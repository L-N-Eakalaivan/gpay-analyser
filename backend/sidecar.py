"""Entry point for the Windows sidecar binary bundled with the Tauri app.

The desktop app launches this on 127.0.0.1 and talks to it over loopback, so
"local-only mode" still uses the real API, authentication and encryption.

Build (from the repository root):
    backend/.venv/Scripts/python.exe -m PyInstaller --noconfirm --onefile \
        --name gpay-analyser-backend \
        --distpath desktop/src-tauri/binaries \
        --add-data "shared/categories.json;shared" \
        --paths backend \
        backend/sidecar.py

PyInstaller output must be renamed to
desktop/src-tauri/binaries/gpay-analyser-backend-<target-triple>[.exe].
"""
from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path


def _bundle_root() -> Path:
    """Root that holds the bundled data when frozen, else the backend folder."""
    if getattr(sys, "frozen", False):
        return Path(getattr(sys, "_MEIPASS", Path(sys.executable).resolve().parent))
    return Path(__file__).resolve().parent


def main() -> None:
    parser = argparse.ArgumentParser(description="GPay Analyser local finance service")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--log-level", default="info")
    args = parser.parse_args()

    root = _bundle_root()
    if str(root) not in sys.path:
        sys.path.insert(0, str(root))

    if getattr(sys, "frozen", False):
        # Keep statements, the database and the key next to the user's profile.
        os.environ.setdefault(
            "GPAY_DATA_DIR", os.path.join(os.environ.get("LOCALAPPDATA", str(root)), "GPayAnalyser")
        )

    import uvicorn

    # Imported statically so PyInstaller bundles the package and every router.
    from app.main import app as fastapi_app

    uvicorn.run(fastapi_app, host=args.host, port=args.port, log_level=args.log_level)


if __name__ == "__main__":
    main()
