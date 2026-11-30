import json, re, urllib.request, urllib.error, time, secrets
TOPIC="btband-setlist-v3-9d2f81"
def norm(t):
    t=(t or "").lower(); t=re.sub(r"\(.*?\)"," ",t); t=re.sub(r"[^a-z0-9 ]"," ",t)
    t=re.sub(r"\s+"," ",t).strip()
    return t[4:] if t.startswith("the ") else t
def fetch():
    return [json.loads(l) for l in urllib.request.urlopen("https://ntfy.sh/%s/json?poll=1&since=all"%TOPIC,timeout=25).read().decode().splitlines() if l.strip()]
def state_of(m):
    d=None
    if m.get("message"):
        try: d=json.loads(m["message"])
        except: pass
    if d is None and m.get("attachment"):
        try: d=json.load(urllib.request.urlopen(m["attachment"]["url"],timeout=25))
        except: return None
    return d if d and d.get("app")=="btsetlist" and d.get("state",{}).get("sets") else None

new=json.load(open("parsed.json"))["new"]
for attempt in range(1,6):
    try:
        best=None
        for m in fetch():
            if m.get("event")!="message": continue
            d=state_of(m)
            if d and (best is None or d.get("ts",0)>best.get("ts",0)): best=d
        state=best["state"]
        have={norm(x.get("title","")) for x in state["sets"][0]["songs"]+state["library"] if x.get("title")}
        added=0
        for s in new:
            k=norm(s["title"])
            if k in have: continue
            have.add(k)
            state["library"].append({"id":secrets.token_hex(4)[:8],"title":s["title"],"notes":s.get("notes",""),"artist":s.get("artist",""),"from":""})
            added+=1
        payload=json.dumps({"app":"btsetlist","ts":int(time.time()*1000),"state":state})
        req=urllib.request.Request("https://ntfy.sh/"+TOPIC,data=payload.encode(),headers={"Cache":"yes"},method="POST")
        st=urllib.request.urlopen(req,timeout=25).status
        print("attempt",attempt,"| his set:",len([x for x in state["sets"][0]["songs"] if x.get("kind")!="break"]),"| pool:",len(state["library"]),"| added:",added,"| publish:",st)
        break
    except urllib.error.HTTPError as e:
        print("attempt",attempt,"HTTP",e.code,"- waiting")
        time.sleep(45)
    except Exception as e:
        print("attempt",attempt,"error",e); time.sleep(30)
