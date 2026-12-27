"""Asks installed Ollama models the same questions the app asks, and compares speed and answers.

    python tools/compare_models.py gemma4:e2b qwen3.5:2b     compare models
    python tools/compare_models.py --sites MODEL             only the 12 website questions
    python tools/compare_models.py --record                  rebuild the questions after changing a prompt

The questions come from the made-up sample complaints and practice websites. The app's own data is not touched.
"""
import json
import os
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
os.environ["CP_DATA_DIR"] = tempfile.mkdtemp(prefix="patrol-compare-")
os.environ.setdefault("CP_DEMO_PORT", "9401")
QUESTIONS = ROOT / "tools" / "ai_questions.json"

PHISHING = ["Phishing website", "Fake banking/financial website"]
EXPECTED = {  # answers an officer would accept
    "nilabank.test": PHISHING, "nilabank-kyc.test": PHISHING,
    "growfast-invest.test": ["Fake investment/trading website"], "growfast-invest.example": ["Fake investment/trading website"],
    "pm-solar-yojana.test": ["Fake government website"], "quickrupee-loan.test": ["Fake loan website"],
    "megadeal-bazaar.test": ["Fake e-commerce/shopping website"], "paysecure-gw.test": ["Fraudulent payment website", *PHISHING],
    "usdt-doubler.test": ["Cryptocurrency/virtual-asset scam website"], "royal-rummy365.test": ["Gambling/betting-related website"],
    "easyjobs-wfh.test": ["Fake job/recruitment website"], "greenleaf-books.example": ["Benign/legitimate website"],
}


def record() -> None:
    from backend.app import configdata, db, demo, importer, llm, pipeline, settings
    db.init()
    configdata.seed()
    server, asked = demo.start(), []
    name = ""

    def note(system, content, schema, **_):
        asked.append({"name": name, "system": system, "content": content, "schema": schema})

    llm.ask_json = note
    f = settings.DEMO_DIR / "ncrp_sample.xlsx"
    importer.import_file(f.name, f.read_bytes(), "compare")
    for c in db.rows("SELECT id, complaint_id FROM complaints ORDER BY id"):
        name = str(c["complaint_id"])
        for found in importer.process_complaint(c["id"]):
            if found["type"] == "url":  # the exact page from the complaint, as in the app
                pipeline.add_site(found["value"])
    for domain in EXPECTED:
        name = domain
        site = db.row("SELECT id FROM sites WHERE domain=?", (domain,))
        pipeline.investigate(site["id"] if site else pipeline.add_site("http://" + domain))
    server.shutdown()
    QUESTIONS.write_text(json.dumps(asked, ensure_ascii=False, indent=1), encoding="utf-8")
    print(f"Saved {len(asked)} questions.")


def compare(models: list[str], sites_only: bool = False) -> None:
    from backend.app import llm
    questions = json.loads(QUESTIONS.read_text(encoding="utf-8"))
    if sites_only:
        questions = [q for q in questions if q["name"] in EXPECTED]
    totals = []
    for model in models:
        print(f"\n=== {model} ===", flush=True)
        llm.ask_json("Answer in JSON.", "Say ok.", {"type": "object", "properties": {"ok": {"type": "boolean"}}}, model=model)  # load it first
        right, missing, times = 0, 0, []
        for q in questions:
            start = time.time()
            out = llm.ask_json(q["system"], q["content"], q["schema"], model=model)
            times.append(time.time() - start)
            missing += out is None
            out = out or {}
            if q["name"] in EXPECTED:
                ok = out.get("website_type") in EXPECTED[q["name"]]
                right += ok
                text = f"{'right' if ok else 'WRONG'}: {out.get('website_type')} | {out.get('reason')}"
            else:
                text = out.get("summary")
            print(f"{times[-1]:5.1f}s  {q['name']}  {text}", flush=True)
        totals.append(f"{model}: {right}/{len(EXPECTED)} website types right, {missing} questions unanswered, "
                      f"{sum(times) / len(times):.1f}s per question on average, {sum(times) / 60:.1f} min in total")
    print("\n" + "\n".join(totals))


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    if sys.argv[1:] == ["--record"]:
        record()
    elif len(sys.argv) > 1:
        compare([a for a in sys.argv[1:] if a != "--sites"], "--sites" in sys.argv)
    else:
        print(__doc__)
