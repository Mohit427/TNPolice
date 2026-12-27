"""Local AI through Ollama. Nothing leaves this computer.

The model only reads and suggests. It never sets a score, and whatever it extracts or quotes is
checked against the source text before use, so an invented value is dropped.
"""
import json
import logging
import time

import httpx

from . import db, settings

log = logging.getLogger("patrol.llm")
PREFERRED = ["gemma4:e2b-it-qat", "gemma4:e2b", "qwen3.5:4b", "qwen3:4b", "gemma3:4b", "qwen3.5:2b", "phi4-mini", "qwen3:1.7b", "llama3.2:3b"]
_cache = {"at": 0.0, "value": None}


def status(refresh: bool = False) -> dict:
    """Which model will be used, or why none is available."""
    if not refresh and _cache["value"] and time.time() - _cache["at"] < 20:
        return _cache["value"]
    chosen = db.get_setting("llm_model") or ""
    enabled = db.get_setting("llm_enabled", True)
    out = {"enabled": enabled, "available": False, "model": None, "installed": [], "reason": ""}
    try:
        tags = httpx.get(f"{settings.OLLAMA_URL}/api/tags", timeout=3, trust_env=False).json()
        out["installed"] = [m["name"] for m in tags.get("models", []) if "embed" not in m["name"]]
    except (httpx.HTTPError, ValueError):
        out["reason"] = "Ollama is not running. Rules and patterns are used on their own."
    if out["installed"]:
        out["model"] = chosen if chosen in out["installed"] else next(
            (p for p in PREFERRED if p in out["installed"]), out["installed"][0])
        out["available"] = bool(enabled)
        if not enabled:
            out["reason"] = "Local AI is switched off in Settings."
    elif not out["reason"]:
        out["reason"] = "Ollama is running but has no model installed."
    _cache.update(at=time.time(), value=out)
    return out


def ask_json(system: str, content: str, schema: dict, timeout: float = 180, model: str | None = None) -> dict | None:
    """One question, answered as JSON that follows the schema. None when the model can't answer."""
    if not model:
        st = status()
        if not st["available"]:
            return None
        model = st["model"]
    body = {
        "model": model, "stream": False, "think": False, "format": schema, "keep_alive": "20m",
        "options": {"temperature": 0, "num_ctx": 4096, "num_predict": 900},
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": content}],
    }
    problem = None
    for temperature in (0, 0.4):  # small models sometimes loop until the answer is cut off; a second try usually works
        body["options"]["temperature"] = temperature
        try:
            r = httpx.post(f"{settings.OLLAMA_URL}/api/chat", json=body, timeout=timeout, trust_env=False)
            if r.status_code == 400 and "think" in r.text:  # models without a thinking mode reject the option
                body.pop("think", None)
                r = httpx.post(f"{settings.OLLAMA_URL}/api/chat", json=body, timeout=timeout, trust_env=False)
            r.raise_for_status()
            out = json.loads(r.json()["message"]["content"])
            if isinstance(out, dict):
                return out
            problem = "not an object"
        except httpx.HTTPError as e:
            problem = e
            break
        except (KeyError, ValueError) as e:
            problem = e
    log.warning("Local AI gave no usable answer: %s", problem)
    return None
