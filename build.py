#!/usr/bin/env python3
"""Build app.js — ONE running set holding every song, plus a movable SET BREAK."""
import json, re, io

MASTER = "/Users/benwieduwilt/.openclaw/workspace-dale/master-set-list-songs.txt"

# Benny's set order as sent 2026-11-30 (title, key/notes), flattened into one list
ORDER = [
    ("Amos Moses", "A bd EDA"),
    ("Redneck Woman", "F#"),
    ("Small Town", "b C G F C. CHRS FC"),
    ("Some Girls Do", "D - AGD GAGA"),
    ("Third Rate Romance", "A E. CHRS"),
    ("Drinkin' Problem", "B"),
    ("Rocky Top", "G • Bluegrass"),
    ("Brokenheartsville", "A# capo on G"),
    ("Jackson", "C"),
    ("Sold", "A"),
    ("Over and Over", "Mix V1"),
    ("Mama's Broken Heart", "E"),
    ("Red Necks Do", "Final mix"),
    ("Everything I Love", ""),
    ("Stop This Song", ""),
    ("Big Green Tractor", "EBC#A CHRS"),
    ("Daddy's at the Bar", ""),
    ("Copperhead Road", ""),
    ("Cherry Bomb", "GA ebac"),
    ("Achy Breaky Heart", "A E A"),
    ("Watermelon Crawl", "G • NO CLICK"),
    ("Any Man of Mine", "G DG - • Two-step"),
    ("Boys 'Round Here", "A D"),
    ("Tennessee Whiskey", "A"),
    ("Should've Been a Cowboy", "GDCD"),
    ("Cowboy", ""),
    ("Country Girl (Shake It for Me)", ""),
    ("I Wanna Go Fast", ""),
    ("Whole Damn Town", "a e b. A e B c#."),
    ("Be My Baby Tonight", ""),
    ("Boot Scootin' Boogie", "E"),
    ("Neon Moon", "A • Cowboy cha-cha"),
    ("Fancy Like", "f#"),
    ("Rich", "E"),
    ("The Joker", ""),
    ("Honky Tonk Women", "G"),
    ("Dirt on My Boots", "DCG • Into Sweet Home Alabama"),
    ("Sweet Home Alabama", "D"),
    ("Save a Horse (Ride a Cowboy)", "\u201cbla\u201d (cut off in original)"),
    ("Tequila Does", ""),
    ("That Summer", "A F#D E E DA DE"),
    ("Nothing On but the Radio", "E A"),
    ("Chicken Fried", "G version"),
    ("The Rodeo Song", "E A B • Dirty"),
    ("Born on the Bayou", "CCR medley"),
    ("A Boy Named Sue", "Live"),
    ("Before He Cheats", "f# • Slow two-step"),
    ("Feathered Indians", "capo a"),
    ("Good Luck With That", "Final mix"),
    ("Country Squire", ""),
    ("Lovin' on You", "E. A"),
    ("Chattahoochee", "C"),
    ("D'yer Mak'er", "B G# E F# --G# G#"),
    ("Friends in Low Places", "Last song of set"),
    ("Wildflowers and Wild Horses", ""),
]

# Artists Benny called out explicitly (beat whatever the master list says)
ARTIST_FIX = {
    "everything i love": "Morgan Wallen",
    "rich": "Maren Morris",
    "cowboy": "Kid Rock",
}

def norm(t):
    t = t.lower()
    t = re.sub(r"\(.*?\)", " ", t)
    t = re.sub(r"[^a-z0-9 ]", " ", t)
    t = re.sub(r"\s+", " ", t).strip()
    if t.startswith("the "):
        t = t[4:]
    return t

master = []
for line in io.open(MASTER, encoding="utf-8"):
    m = re.match(r"^\|\s*(\d+)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*$", line)
    if m:
        master.append({"title": m.group(2).strip(), "artist": m.group(3).strip()})
artist_of = {}
for s in master:
    artist_of.setdefault(norm(s["title"]), s["artist"])

songs = []
used = set()
for title, notes in ORDER:
    k = norm(title)
    used.add(k)
    songs.append({"title": title, "notes": notes, "artist": ARTIST_FIX.get(k, artist_of.get(k, ""))})

added = 0
for s in master:
    k = norm(s["title"])
    if k in used:
        continue
    used.add(k)
    songs.append({"title": s["title"], "notes": "", "artist": ARTIST_FIX.get(k, s["artist"])})
    added += 1

# one set break, dropped where his old SET 1 ended (after song 13) — he can move or delete it
items = []
for i, s in enumerate(songs):
    items.append(s)
    if i == 12:
        items.append({"kind": "break", "title": "SET BREAK"})

# everything else he sent on 2026-11-30 goes in the pool, never into the set
extra = json.load(open("/tmp/setlist/parsed.json"))["new"]
pool = []
seen2 = set(used)
for s2 in extra:
    k = norm(s2["title"])
    if k in seen2:
        continue
    seen2.add(k)
    pool.append({"title": s2["title"], "notes": s2.get("notes", ""), "artist": s2.get("artist", "")})

SEED = {"sets": [{"name": "SET", "songs": items}], "library": pool}

body = io.open("/tmp/setlist/app_body.js", encoding="utf-8").read()
out = "/* Setlist — Benny Thomas Band. Generated 2026-11-30. */\nconst SEED = " + \
      json.dumps(SEED, ensure_ascii=False, separators=(",", ":")) + ";\n\n" + body
io.open("/tmp/setlist/app.js", "w", encoding="utf-8").write(out)

n_songs = sum(1 for s in items if s.get("kind") != "break")
print("songs in one set:", n_songs, "| from his order:", len(ORDER), "| added from master:", added,
      "| breaks:", sum(1 for s in items if s.get("kind") == "break"))
print("pool songs (available to add):", len(pool))
print("app.js bytes:", len(out))
print("no-artist songs:", sum(1 for s in items if s.get("kind") != "break" and not s.get("artist")))
print("check artists:", [(s["title"], s["artist"]) for s in items if norm(s.get("title", "")) in ("everything i love", "rich", "cowboy")])
