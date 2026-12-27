"""Paths and environment settings. Everything the app stores stays under DATA_DIR."""
import os
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CONFIG_DIR = ROOT / "config"
DEMO_DIR = ROOT / "demo"
DATA_DIR = Path(os.environ.get("CP_DATA_DIR", ROOT / "data"))
EVIDENCE_DIR = DATA_DIR / "evidence"
NOTICE_DIR = DATA_DIR / "notices"
DB_PATH = DATA_DIR / "patrol.db"

OLLAMA_URL = os.environ.get("CP_OLLAMA_URL", "http://127.0.0.1:11434")
CHROMIUM_PATH = os.environ.get("CP_CHROMIUM") or None  # only needed to use a browser other than Playwright's own
DEMO_MODE = os.environ.get("CP_DEMO", "1") == "1"
# The public demo: prepared results from demo/online, and no visits to websites, uploads or changes to settings
ONLINE = os.environ.get("CP_ONLINE") == "1"
DEMO_PORT = int(os.environ.get("CP_DEMO_PORT", "9100"))

if ONLINE and not DB_PATH.exists() and (DEMO_DIR / "online").exists():
    shutil.copytree(DEMO_DIR / "online", DATA_DIR, dirs_exist_ok=True)
for d in (DATA_DIR, EVIDENCE_DIR, NOTICE_DIR):
    d.mkdir(parents=True, exist_ok=True)
