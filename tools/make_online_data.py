"""Prepare the results that the public demo shows: python tools/make_online_data.py DATA_FOLDER

Copies one data folder to demo/online, without sessions or any account other than the three practice ones.
Use a folder that holds only the made-up practice complaints."""
import shutil
import sqlite3
import sys
from pathlib import Path

src, out = Path(sys.argv[1]), Path(__file__).resolve().parents[1] / "demo" / "online"
if out.exists():
    shutil.rmtree(out)
out.mkdir(parents=True)
old, new = sqlite3.connect(src / "patrol.db"), sqlite3.connect(out / "patrol.db")
old.backup(new)
new.execute("PRAGMA journal_mode=DELETE")
new.execute("DELETE FROM sessions")
new.execute("DELETE FROM users WHERE username NOT IN ('analyst','officer','admin')")
new.execute("UPDATE evidence SET path=replace(path, char(92), '/')")  # results made on Windows, shown on Linux
new.execute("UPDATE runs SET data=json_set(data, '$.folder', replace(json_extract(data, '$.folder'), char(92), '/')) WHERE json_extract(data, '$.folder') IS NOT NULL")
new.commit()
bad = [d for (d,) in new.execute("SELECT DISTINCT domain FROM sites WHERE kind='website'") if not d.endswith((".test", ".example"))]
new.execute("VACUUM")
new.close()
if bad:
    shutil.rmtree(out)
    sys.exit(f"Stopped. These are not practice websites: {', '.join(bad)}")
for d in ("evidence", "notices"):
    if (src / d).exists():
        shutil.copytree(src / d, out / d)
print(f"{sum(f.stat().st_size for f in out.rglob('*') if f.is_file()) / 1e6:.1f} MB in {out}")
