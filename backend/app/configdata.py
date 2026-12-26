"""Loads the YAML files. Rules, categories and sources are copied to the database once, then edited there."""
import json
from functools import lru_cache

import yaml

from . import db, settings


def _yaml(name: str) -> dict:
    return yaml.safe_load((settings.CONFIG_DIR / name).read_text(encoding="utf-8"))


@lru_cache
def brands() -> dict:
    return _yaml("brands.yaml")


def seed() -> None:
    rules, cats, sources = _yaml("rules.yaml"), _yaml("categories.yaml"), _yaml("sources.yaml")
    with db.tx() as con:
        for i, r in enumerate(rules["rules"]):
            con.execute("INSERT OR IGNORE INTO rules(id,grp,name,weight,enabled,kind,target,patterns,params,position) VALUES(?,?,?,?,1,?,?,?,?,?)",
                        (r["id"], r["grp"], r["name"], r["weight"], r.get("kind", "builtin"), r.get("target"),
                         json.dumps(r.get("patterns", []), ensure_ascii=False), json.dumps(r.get("params", {})), i))
        for kind in ("website_types", "fraud_types"):
            for i, c in enumerate(cats[kind]):
                con.execute("INSERT OR IGNORE INTO categories(name,kind,keywords,notice_template,position) VALUES(?,?,?,?,?)",
                            (c["name"], kind, json.dumps(c["keywords"], ensure_ascii=False), c.get("notice", ""), i))
        for s in sources["sources"]:
            con.execute("INSERT OR IGNORE INTO blacklist_sources(name,kind,location,reliability,default_status,enabled,note) VALUES(?,?,?,?,?,?,?)",
                        (s["name"], s["kind"], s["location"], s["reliability"], s["default_status"], int(s["enabled"]), s.get("note")))
        for d in brands()["whitelist"] + [d for b in brands()["brands"] for d in b["domains"]]:
            con.execute("INSERT OR IGNORE INTO domain_intel(domain,status,category,source,updated_at) VALUES(?, 'Whitelisted', 'Benign', 'Starter list', ?)",
                        (d, db.now()))
    if db.get_setting("thresholds") is None:
        db.set_setting("thresholds", rules["thresholds"])


def thresholds() -> dict:
    return db.get_setting("thresholds") or {"medium": 30, "high": 60, "critical": 90}


def categories(kind: str) -> list[dict]:
    out = db.rows("SELECT * FROM categories WHERE kind=? ORDER BY position, name", (kind,))
    for c in out:
        c["keywords"] = json.loads(c["keywords"] or "[]")
    return out


def rules(enabled_only: bool = True) -> list[dict]:
    out = db.rows("SELECT * FROM rules" + (" WHERE enabled=1" if enabled_only else "") + " ORDER BY position, id")
    for r in out:
        r["patterns"], r["params"] = json.loads(r["patterns"] or "[]"), json.loads(r["params"] or "{}")
    return out
