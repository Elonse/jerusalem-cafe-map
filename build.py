"""בונה את אתר המפה: קורא את הביקורים, בודק אותם, וכותב אתר מוכן לתיקייה docs.

    python build.py             בנייה מהעותק השמור ב-data/visits.csv
    python build.py --refresh   מושך קודם את הגיליון מגוגל ומעדכן את העותק
    python build.py --serve     בונה ומציג ב-http://localhost:8000

אין צורך להתקין כלום מעבר לפייתון 3.11 ומעלה.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import html
import io
import json
import re
import shutil
import sys
import tomllib
import urllib.request
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA, WEB, OUT = ROOT / "data", ROOT / "web", ROOT / "docs"

COLUMNS = {
    "date": "תאריך הביקור", "name": "שם בית הקפה", "coffee": "איכות הקפה",
    "croissant": "איכות הקרואסון", "space": "חלל ישיבה ושירות", "price": "מחיר",
    "score": "ציון סופי", "notes": "הערות ומשתתפים", "address": "adress",
    "lat": "lat", "lng": "lng", "place_id": "place_id",
}
METRICS = ("coffee", "croissant", "space", "price")


def download_sheet(sheet: dict) -> str:
    url = f"https://docs.google.com/spreadsheets/d/{sheet['id']}/export?format=csv&gid={sheet['gid']}"
    with urllib.request.urlopen(url, timeout=20) as response:
        return response.read().decode("utf-8-sig")


def number(text: str | None) -> float | None:
    try:
        return float((text or "").strip())
    except ValueError:
        return None


def parse_date(text: str) -> date | None:
    match = re.fullmatch(r"(\d{1,2})[./](\d{1,2})[./](\d{2}|\d{4})", (text or "").strip())
    if not match:
        return None
    day, month, year = map(int, match.groups())
    try:
        return date(year + 2000 if year < 100 else year, month, day)
    except ValueError:
        return None


def read_cafes(text: str, weights: dict) -> tuple[list[dict], list[str]]:
    """הופך את שורות הגיליון לבתי קפה. שורה שאי אפשר להציג נכנסת לרשימת האזהרות."""
    rows = list(csv.DictReader(io.StringIO(text)))
    if not rows:
        sys.exit("הגיליון ריק")
    missing = [c for k, c in COLUMNS.items() if k != "place_id" and c not in rows[0]]
    if missing:
        sys.exit("חסרות עמודות: " + ", ".join(missing))

    cafes: dict[str, dict] = {}
    warnings: list[str] = []
    for line, raw in enumerate(rows, start=2):
        row = {key: (raw.get(column) or "").strip() for key, column in COLUMNS.items()}
        if not any(row.values()):
            continue
        when, lat, lng = parse_date(row["date"]), number(row["lat"]), number(row["lng"])
        marks = {m: number(row[m]) for m in METRICS}
        score = number(row["score"])
        formula = None
        if all(v is not None for v in marks.values()):
            formula = sum(marks[m] * weights[m] for m in METRICS) / 100
        if score is None:
            score = formula
        if not row["name"] or when is None or score is None or lat is None or lng is None:
            warnings.append(f"שורה {line} לא תוצג, חסר בה פרט: {row['name'] or 'ללא שם'}")
            continue
        if not (31.6 < lat < 32.0 and 35.0 < lng < 35.4):
            warnings.append(f"שורה {line}: המיקום של {row['name']} מחוץ לאזור ירושלים")
        if formula is not None and abs(formula - score) > 0.051:
            warnings.append(f"שורה {line}: {row['name']}, הציון {score:g} והנוסחה נותנת {formula:.2f}")
        cafe = cafes.setdefault(row["name"], {"name": row["name"], "visits": []})
        cafe["visits"].append({
            "date": when.isoformat(), "score": round(score + 1e-9, 2), **marks,
            "notes": "" if row["notes"] == "לא צוין" else row["notes"],
            "_place": (row["address"], lat, lng, row["place_id"]),
        })

    for cafe in cafes.values():
        cafe["visits"].sort(key=lambda v: v["date"], reverse=True)
        places = [v.pop("_place") for v in cafe["visits"]]
        cafe["address"], cafe["lat"], cafe["lng"], _ = places[0]
        cafe["placeId"] = next((p[3] for p in places if p[3]), None)
    return sorted(cafes.values(), key=lambda c: (-c["visits"][0]["score"], c["name"])), warnings


def keep_known_places(fresh: str, saved: str, weights: dict) -> str:
    """משלים מזהי מקום של גוגל שאומתו ושמורים אצלנו, אם אינם בגיליון.
    מיקום שזז בגיליון ב-200 מטר ויותר נחשב לשינוי מכוון, ואז הגיליון קובע."""
    before, _ = read_cafes(saved, weights)
    after, _ = read_cafes(fresh, weights)
    if sum(len(c["visits"]) for c in after) < sum(len(c["visits"]) for c in before):
        sys.exit("בגיליון פחות ביקורים מאשר בעותק השמור. לא עדכנתי כלום")
    known = {c["name"]: c for c in before if c["placeId"]}
    rows = list(csv.DictReader(io.StringIO(fresh)))
    out = io.StringIO()
    writer = csv.DictWriter(out, fieldnames=list(COLUMNS.values()), extrasaction="ignore", lineterminator="\n")
    writer.writeheader()
    for row in rows:
        place = known.get((row.get(COLUMNS["name"]) or "").strip())
        lat, lng = number(row.get("lat")), number(row.get("lng"))
        if place and not row.get("place_id") and lat is not None and lng is not None:
            away = ((lat - place["lat"]) * 111_000) ** 2 + ((lng - place["lng"]) * 94_400) ** 2
            if away < 200 ** 2:
                row |= {"place_id": place["placeId"], "lat": place["lat"], "lng": place["lng"]}
        writer.writerow(row)
    return out.getvalue()


def city_layers() -> dict:
    """גבול העיר, ומסכה שמעמעמת את כל מה שמחוץ לו."""
    source = json.loads((DATA / "boundary.geojson").read_text(encoding="utf-8"))
    polygons = []
    for feature in source["features"]:
        shape = feature["geometry"]
        polygons += [shape["coordinates"]] if shape["type"] == "Polygon" else shape["coordinates"]
    polygons = [[[[round(x, 5), round(y, 5)] for x, y, *_ in ring] for ring in p] for p in polygons]
    frame = [[33.5, 30.5], [37, 30.5], [37, 33], [33.5, 33], [33.5, 30.5]]
    mask = [[frame, *(p[0] for p in polygons)], *([hole] for p in polygons for hole in p[1:])]

    def feature(kind, coordinates):
        return {"type": "Feature", "properties": {}, "geometry": {"type": kind, "coordinates": coordinates}}
    return {"mask": feature("MultiPolygon", mask),
            "border": feature("MultiLineString", [ring for p in polygons for ring in p])}


def script_json(value) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")


def build(refresh: bool) -> None:
    config = tomllib.loads((ROOT / "config.toml").read_text(encoding="utf-8"))
    if sum(config["weights"].values()) != 100:
        sys.exit("המשקלים ב-config.toml לא מסתכמים ל-100")

    saved = DATA / "visits.csv"
    text = saved.read_text(encoding="utf-8-sig")
    if refresh:
        text = keep_known_places(download_sheet(config["sheet"]), text, config["weights"])
        saved.write_text(text, encoding="utf-8-sig")
    cafes, warnings = read_cafes(text, config["weights"])

    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir()
    for folder in ("assets", "fonts", "vendor"):
        shutil.copytree(WEB / folder, OUT / folder)
    stamp = hashlib.sha1()
    for name in ("style.css", "app.js", "basemap.js"):
        content = (WEB / name).read_bytes()
        stamp.update(content)
        (OUT / name).write_bytes(content)

    page = (WEB / "index.html").read_text(encoding="utf-8")
    values = {
        "TITLE": html.escape(config["site"]["title"]),
        "SUBTITLE": html.escape(config["site"]["subtitle"]),
        "DESCRIPTION": html.escape(config["site"]["description"]),
        "VERSION": stamp.hexdigest()[:8],
        "DATA": script_json({"config": config, "cafes": cafes, "city": city_layers(),
                             "built": date.today().isoformat()}),
    }
    page = re.sub(r"\{\{(\w+)\}\}", lambda m: values[m[1]], page)
    (OUT / "index.html").write_text(page, encoding="utf-8")
    (OUT / ".nojekyll").touch()

    visits = sum(len(c["visits"]) for c in cafes)
    print(f"נבנה: {len(cafes)} מקומות, {visits} ביקורים")
    for warning in warnings:
        print("  שים לב:", warning)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="בניית אתר המפה")
    parser.add_argument("--refresh", action="store_true", help="למשוך קודם את הגיליון מגוגל")
    parser.add_argument("--serve", action="store_true", help="להציג את האתר מקומית אחרי הבנייה")
    options = parser.parse_args()
    build(options.refresh)
    if options.serve:
        from functools import partial
        from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
        print("http://localhost:8000")
        ThreadingHTTPServer(("localhost", 8000), partial(SimpleHTTPRequestHandler, directory=OUT)).serve_forever()
