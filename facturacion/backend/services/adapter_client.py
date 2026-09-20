from __future__ import annotations

import json
import os
import subprocess
import tempfile

import httpx

ADAPTER_URL = os.getenv("LIBREFACT_ADAPTER_URL", "http://localhost:8099")
ADAPTER_DIR = os.path.normpath(os.path.join(
    os.path.dirname(__file__), "..", "..", "..", "..", "..", "services", "greenter-adapter"
))
EMIT_SCRIPT = os.path.join(ADAPTER_DIR, "bin", "emit-inline.php")


def emit_document(payload: dict) -> dict:
    """Call adapter to emit document with auto_execute=true.

    Tries HTTP first; on failure, falls back to CLI subprocess.
    """
    payload_with_auto = {**payload, "auto_execute": True}

    try:
        response = httpx.post(
            f"{ADAPTER_URL}/documents/emit",
            json=payload_with_auto,
            timeout=90.0,
        )
        response.raise_for_status()
        return response.json()
    except Exception:
        return _emit_via_cli(payload_with_auto)


def _emit_via_cli(payload: dict) -> dict:
    """Execute adapter pipeline via PHP CLI subprocess."""
    if not os.path.exists(EMIT_SCRIPT):
        raise FileNotFoundError(f"Adapter emit script not found at {EMIT_SCRIPT}")

    with tempfile.NamedTemporaryFile(mode="w", suffix=".json", delete=False) as f:
        json.dump(payload, f)
        tmp_path = f.name
    try:
        result = subprocess.run(
            ["php", "-d", "max_execution_time=120", "-d", "default_socket_timeout=60", EMIT_SCRIPT, tmp_path],
            capture_output=True,
            text=True,
            timeout=120,
            cwd=ADAPTER_DIR,
        )
        if result.returncode != 0:
            raise RuntimeError(f"Adapter CLI failed: {result.stderr[:500]}")
        return json.loads(result.stdout)
    finally:
        os.unlink(tmp_path)
