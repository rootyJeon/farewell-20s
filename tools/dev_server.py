#!/usr/bin/env python3
"""Local preview: serves the site and fakes the RSVP endpoint at /__rsvp.

The mock mirrors backend/Code.gs (same validation, same upsert-by-rid, same JSON
answers) and keeps what it receives in tools/mock_rsvp.json, so the form can be
tried end to end before the real Google Sheet exists.

    python3 tools/dev_server.py --port 8791
"""
import argparse
import json
import os
import re
import threading
from datetime import datetime
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
STORE = os.path.join(HERE, "mock_rsvp.json")
LOCK = threading.Lock()


def load():
    try:
        with open(STORE, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return []


def clean(value, limit):
    text = re.sub(r"\s+", " ", str("" if value is None else value)).strip()
    return re.sub(r"^=+", "", text)[:limit]


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def reply(self, obj):
        data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        if self.path.split("?")[0] == "/__rsvp":
            return self.reply({"ok": True, "count": len(load())})
        return super().do_GET()

    def do_POST(self):
        if self.path.split("?")[0] != "/__rsvp":
            return self.send_error(404)
        try:
            raw = self.rfile.read(int(self.headers.get("Content-Length") or 0))
            body = json.loads(raw.decode("utf-8") or "{}")
        except ValueError:
            return self.reply({"ok": False, "error": "bad_json"})
        name, contact = clean(body.get("name"), 40), clean(body.get("contact"), 30)
        if not name or not contact:
            return self.reply({"ok": False, "error": "name_and_contact_required"})
        rid = re.sub(r"[^A-Za-z0-9_-]", "", str(body.get("rid") or ""))[:64]
        row = {
            "at": datetime.now().strftime("%Y-%m-%d %H:%M"),
            "name": name,
            "contact": contact,
            "plus": clean(body.get("plus"), 120),
            "eta": clean(body.get("eta"), 30) or "미정",
            "edits": 0,
            "rid": rid,
        }
        with LOCK:
            rows = load()
            hit = next((r for r in rows if rid and r.get("rid") == rid), None)
            if hit:
                row["edits"] = int(hit.get("edits", 0)) + 1
                rows[rows.index(hit)] = row
            else:
                rows.append(row)
            with open(STORE, "w", encoding="utf-8") as f:
                json.dump(rows, f, ensure_ascii=False, indent=2)
        return self.reply({"ok": True, "updated": bool(hit), "count": len(rows)})


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8791)
    args = parser.parse_args()
    print(f"serving {ROOT} on http://127.0.0.1:{args.port}")
    ThreadingHTTPServer(("127.0.0.1", args.port), Handler).serve_forever()
