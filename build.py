#!/usr/bin/env python3
"""Build app.js with the full 148-song master list as the pool."""
import json, re, io

MASTER = "/Users/benewieduwilt/.openclaw/workspace-dale/master-set-list-songs.txt"
MASTER = "/Users/benwieduwilt/.openclaw/workspace-dale/master-set-list-songs.txt"

# Benny's four sets, exactly as sent 2026-11-30 (title, notes)
SETS = [
    ("SET 1", [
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
    ]),
    ("SET 2", [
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
    ]),
    ("SET 3", [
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
    ]),
    ("SET 4", [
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
    ]),
]

def norm(t):
    t = t.lower()
    t = re.sub(r"\(.*?\)", " ", t)
    t = re.sub(r"[^a-z0-9 ]", " ", t)
    t = re.sub(r"\s+", " ", t).strip()
    if t.startswith("the "):
        t = t[4:]
    return t

# ---- parse master list ----
master = []
for line in io.open(MASTER, encoding="utf-8"):
    m = re.match(r"^\|\s*(\d+)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*$", line)
    if m:
        master.append({"n": int(m.group(1)), "title": m.group(2).strip(), "artist": m.group(3).strip()})
print("master songs parsed:", len(master))

artist_by_norm = {}
for s in master:
    artist_by_norm.setdefault(norm(s["title"]), s["artist"])

in_sets = set()
sets_out = []
for name, songs in SETS:
    rows = []
    for title, notes in songs:
        in_sets.add(norm(title))
        rows.append({"title": title, "notes": notes, "artist": artist_by_norm.get(norm(title), "")})
    sets_out.append({"name": name, "songs": rows})

pool = []
seen = set()
for s in master:
    k = norm(s["title"])
    if k in in_sets or k in seen:
        continue
    seen.add(k)
    pool.append({"title": s["title"], "notes": "", "artist": s["artist"]})

SEED = {"sets": sets_out, "library": pool}

total_sets = sum(len(s["songs"]) for s in sets_out)
print("in sets:", total_sets, "| pool:", len(pool), "| on site:", total_sets + len(pool))

body = io.open("/tmp/setlist/app_body.js", encoding="utf-8").read()
out = ("/* Setlist — Benny Thomas Band. Generated " + "2026-11-30" + ". */\n"
       "const SEED = " + json.dumps(SEED, ensure_ascii=False, indent=0).replace("\n", " ") + ";\n\n" + body)
io.open("/tmp/setlist/app.js", "w", encoding="utf-8").write(out)
print("app.js bytes:", len(out))

# sanity: every song in the pool should have a chords/yt link built from title+artist
missing_artist = [p["title"] for p in pool if not p["artist"]]
print("pool songs without artist:", len(missing_artist), missing_artist[:5])
