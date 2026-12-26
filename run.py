"""Start Cyber Patrol: python run.py   (add --reset to clear all stored data first)"""
import argparse
import os
import shutil
import threading
import webbrowser


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8000)
    ap.add_argument("--reset", action="store_true", help="delete all stored complaints, evidence and settings, then start")
    ap.add_argument("--no-browser", action="store_true")
    ap.add_argument("--real", action="store_true", help="turn off the practice websites and demo accounts")
    a = ap.parse_args()
    if a.real:
        os.environ["CP_DEMO"] = "0"
    from backend.app import settings
    if a.reset and settings.DB_PATH.exists():
        if input(f"Delete everything in {settings.DATA_DIR}? Type yes: ").strip().lower() != "yes":
            return
        shutil.rmtree(settings.DATA_DIR)
        for d in (settings.EVIDENCE_DIR, settings.NOTICE_DIR):
            d.mkdir(parents=True)
    import uvicorn
    url = f"http://127.0.0.1:{a.port}"
    print(f"Cyber Patrol is starting at {url}  (Ctrl+C stops it)")
    if not a.no_browser:
        threading.Timer(2, webbrowser.open, [url]).start()
    uvicorn.run("backend.app.main:app", host="127.0.0.1", port=a.port, log_level="warning")


if __name__ == "__main__":
    main()
