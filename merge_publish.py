#!/usr/bin/env python3
"""Merge Benny's new song list into the LIVE setlist without disturbing his arrangement."""
import json, re, urllib.request, urllib.error

TOPIC = "btband-setlist-v3-9d2f81"

def norm(t):
    t = (t or "").lower()
    t = re.sub(r"\(.*?\)", " ", t)
    t = re.sub(r"[^a-z0-9 ]", " ", t)
    t = re.sub(r"\s+", " ", t).strip()
    if t.startswith("the "):
        t = t[4:]
    return t

# ---- newest live snapshot ----
url = "https://ntfy.sh/%s/json?poll=1&since=all" % TOPIC
msgs = []
with urllib.request.urlopen(url, timeout=25) as r:
    for line in r.read().decode().splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            m = json.loads(line)
        except Exception:
            continue
        if m.get("event") != "message":
            continue
        msgs.append(m)

def load_state(m):
    d = None
    if m.get("message"):
        try:
            d = json.loads(m["message"])
        except Exception:
            d = None
    if d is None and m.get("attachment"):
        try:
            with urllib.request.urlopen(m["attachment"]["url"], timeout=25) as f:
                d = json.load(f)
        except Exception:
            return None
    if not d:
        return None
    try:
        return d if d.get("app") == "btsetlist" and d.get("state", {}).get("sets") else None
    except Exception:
        return None

live = None
for m in reversed(msgs):
    d = load_state(m)
    if d:
        live = d
        break
if not live:
    raise SystemExit("no live state found")

state = live["state"]
songs = state["sets"][0]["songs"]
real = [x for x in songs if x.get("kind") != "break"]
pool = state.get("library", [])
print("live before: %d songs in set, %d in pool" % (len(real), len(pool)))

# ---- new songs parsed from his message ----
parsed = json.load(open("/tmp/setlist/parsed.json"))
new = parsed["new"]

lookup = {}
for x in real + pool:
    if x.get("title"):
        lookup.setdefault(norm(x["title"]), x)

# enrich blanks where the new list has info
filled = 0
for s in new:
    k = norm(s["title"])
    if k in lookup:
        tgt = lookup[k]
        if not tgt.get("artist") and s.get("artist"):
            tgt["artist"] = s["artist"]; filled += 1
        if not tgt.get("notes") and s.get("notes"):
            tgt["notes"] = s["notes"]; filled += 1

# append genuinely new songs to the pool
import secrets
def uid():
    return secrets.token_hex(4)[:8]

added = 0
for s in new:
    k = norm(s["title"])
    if k in lookup:
        continue
    item = {"id": uid(), "title": s["title"], "notes": s.get("notes", ""),
            "artist": s.get("artist", ""), "from": ""}
    pool.append(item)
    lookup[k] = item
    added += 1

state["library"] = pool
state["ts"] = 0
payload = json.dumps({"app": "btsetlist", "ts": int(__import__("time").time() * 1000), "state": state})

print("enriched blanks: %d | new songs added to pool: %d" % (filled, added))
print("live after: %d songs in set, %d in pool" % (len(real), len(pool)))

req = urllib.request.Request("https://ntfy.sh/" + TOPIC, data=payload.encode(),
                             headers={"Cache": "yes", "Content-Type": "text/plain"}, method="POST")
with urllib.request.urlopen(req, timeout=25) as r:
    print("publish status:", r.status, "| bytes:", len(payload))
