#!/usr/bin/env python3
"""Parse Benny's new song list, classify artist/key/performer, dedupe against what's live."""
import re, json, sys, urllib.request

RAW = "/tmp/setlist/new_songs.txt"

PERFORMERS = ["kayla", "stevie", "lily", "benny", "ben"]
KEY_RE = re.compile(r"^[A-G][#b]?(?:\s*/\s*[A-G][#b]?)*$")
NOTE_HINT = re.compile(r"capo|drop d|\bkey of\b|fiddle|intro:|chorus:|bridge:|slide|play high|bass:|clean|explicit|original|live version|medley|option|transition|alternate", re.I)

def norm(t):
    t = t.lower()
    t = re.sub(r"\(.*?\)", " ", t)
    t = re.sub(r"[^a-z0-9 ]", " ", t)
    t = re.sub(r"\s+", " ", t).strip()
    if t.startswith("the "):
        t = t[4:]
    return t

def split_line(line):
    line = line.replace("\u2014", "|").replace("\u2013", "|")
    parts = [p.strip() for p in line.split("|") if p.strip()]
    return parts

def classify(parts):
    title = parts[0]
    artist = ""
    notes = []
    for p in parts[1:]:
        low = p.lower()
        if any(low.startswith(x) for x in PERFORMERS) or re.match(r"^(kayla|stevie|lily|benny|ben)\b", low):
            notes.insert(0, p.upper() if p.lower() in ("kayla", "stevie") else p)
            continue
        if KEY_RE.match(p) or NOTE_HINT.search(p):
            notes.append(p)
            continue
        if not artist:
            artist = p
        else:
            notes.append(p)
    return title, artist, " · ".join(dict.fromkeys(notes))

songs = []
ambiguous = []
for line in open(RAW, encoding="utf-8"):
    line = line.strip()
    if not line:
        continue
    parts = split_line(line)
    title, artist, notes = classify(parts)
    flag = "confirm" in line.lower() or "→" in title or "medley" in title.lower()
    rec = {"title": title, "artist": artist, "notes": notes}
    songs.append(rec)
    if flag:
        ambiguous.append(rec)

print("parsed lines:", len(songs))

# ---- what's already live ----
LIVE = "https://ntfy.sh/file/N7x7UAQhYnVl.json"
try:
    with urllib.request.urlopen(LIVE, timeout=20) as r:
        live = json.load(r)["state"]
    existing = {}
    for s in live["sets"][0]["songs"]:
        if s.get("kind") != "break":
            existing[norm(s["title"])] = ("set", s.get("artist", ""), s.get("notes", ""))
    for s in live.get("library", []):
        existing.setdefault(norm(s["title"]), ("pool", s.get("artist", ""), s.get("notes", "")))
    print("already on his phone:", len(existing))
except Exception as e:
    print("could not read live state:", e)
    existing = {}

new = []
updated = []
for s in songs:
    k = norm(s["title"])
    if k in existing:
        where, a, n = existing[k]
        if (s["artist"] and not a) or (s["notes"] and not n):
            updated.append((s["title"], where, s["artist"] or "(keeps)", s["notes"]))
        continue
    existing[k] = ("new", s["artist"], s["notes"])
    new.append(s)

print("new songs:", len(new))
print("existing that gain artist/key:", len(updated))
print("needs his confirmation:", len(ambiguous))
for a in ambiguous[:12]:
    print("   ?", a["title"], "|", a["artist"], "|", a["notes"][:60])

json.dump({"new": new, "updated": updated, "ambiguous": ambiguous}, open("/tmp/setlist/parsed.json", "w"), indent=1)

print("\nsample new:")
for s in new[:15]:
    print("  ", s["title"], "|", s["artist"] or "-", "|", s["notes"] or "-")
