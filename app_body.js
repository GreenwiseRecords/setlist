/* Setlist — Benny Thomas Band. One running set, movable set breaks.
   Vanilla JS. No build step, no dependencies.
   State: localStorage (instant) + ntfy.sh topic (live sync to the band's read-only view). */

const TOPIC = 'btband-setlist-v3-9d2f81';
const LS_KEY = ['btsetlist', 'v5'].join(':');
const APP = 'btsetlist';
const GH = { owner: 'GreenwiseRecords', repo: 'setlist', path: 'data/setlist.json', branch: 'main' };
const GH_TOKEN_KEY = ['btsetlist', 'gh'].join(':');
const ghRaw = () => `https://raw.githubusercontent.com/${GH.owner}/${GH.repo}/${GH.branch}/${GH.path}`;
const ghApi = () => `https://api.github.com/repos/${GH.owner}/${GH.repo}/contents/${GH.path}`;
function ghToken() { try { return localStorage.getItem(GH_TOKEN_KEY) || ''; } catch (e) { return ''; } }
function setGhToken(t) { try { localStorage.setItem(GH_TOKEN_KEY, t || ''); } catch (e) { } }
const b64 = str => btoa(unescape(encodeURIComponent(str)));

async function pushGitHub() {
  const token = ghToken();
  if (!token || songCount(state) === 0) return false;
  try {
    const headers = { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' };
    let sha = null;
    const cur = await fetch(ghApi() + '?ref=' + GH.branch, { headers, cache: 'no-store' });
    if (cur.ok) { const j = await cur.json(); sha = j.sha; }
    const body = JSON.stringify({
      message: 'setlist update ' + new Date().toISOString(),
      content: b64(JSON.stringify({ app: APP, ts: Date.now(), state })),
      branch: GH.branch,
      ...(sha ? { sha } : {}),
    });
    const put = await fetch(ghApi(), { method: 'PUT', headers: { ...headers, 'Content-Type': 'application/json' }, body });
    if (!put.ok) throw new Error('github ' + put.status);
    flash('Saved to the band link');
    return true;
  } catch (e) {
    flash('GitHub save failed — kept on this phone');
    return false;
  }
}

async function pullGitHub() {
  // Same-origin first (GitHub Pages serves the repo file directly), then the
  // raw.githubusercontent CDN as a backup. Same-origin avoids CDN caching and
  // networks that block raw.githubusercontent.
  for (const u of ['data/setlist.json', ghRaw()]) {
    try {
      const r = await fetch(u + '?cb=' + Date.now(), { cache: 'no-store' });
      if (!r.ok) continue;
      const d = await r.json();
      if (d && d.app === APP && d.state && songCount(d.state) > 0) return d;
    } catch (e) { }
  }
  return null;
}
const SUGGEST_TOPIC = 'btband-setlist-sugg-4c81bd';
const SUGG_KEY = 'btsetlist-sugg-v1';
const NOTES_TOPIC = 'btband-setlist-notes-5e7a3c';
const NOTES_KEY = 'btsetlist:notes:v1';
const NAME_KEY = 'btsetlist:myname';
const SEED_FLAG = 'btsetlist-poolseed-v1';
const SEED_FLAG_V2 = 'btsetlist-medley-label-v1';

/* ---------- utils ---------- */
const uid = () => Math.random().toString(36).slice(2, 10);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = sel => document.querySelector(sel);
const isView = new URLSearchParams(location.search).get('v') === '1';
const isBreak = x => x && x.kind === 'break';
const nrm = t => String(t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function unionPool(local, remote) {
  const have = new Set((local || []).map(x => nrm(x.title)));
  const extra = (remote || []).filter(x => x && x.title && !have.has(nrm(x.title)));
  return (local || []).concat(extra);
}
const inSetAlready = title => curSet().songs.some(x => !isBreak(x) && nrm(x.title) === nrm(title));
const songCount = st => (st && st.sets ? st.sets.reduce((n, s) => n + (s.songs || []).filter(x => !isBreak(x)).length, 0) : 0);

const ugUrl = s => 'https://www.ultimate-guitar.com/search.php?search_type=title&value=' +
  encodeURIComponent((s.title || '') + ' ' + (s.artist || '') + ' chords');
const ytUrl = s => 'https://www.youtube.com/results?search_query=' +
  encodeURIComponent(((s.artist || '') + ' ' + (s.title || '') + ' cover').trim());

function isMedley(x) {
  const t = (x && x.title) || '';
  return t.indexOf('\u2192') >= 0 || /medley/i.test(t) || /\s\/\s/.test(t);
}

function labelMedleys() {
  let n = 0;
  const touch = list => (list || []).forEach(x => {
    if (!isMedley(x)) return;
    if (!/^MEDLEY/.test(x.notes || '')) { x.notes = ('MEDLEY' + (x.notes ? ' · ' + x.notes : '')); n++; }
  });
  touch(state.library);
  state.sets.forEach(set => touch(set.songs));
  return n;
}

function seedPoolInto(current) {
  // union the shipped master pool into whatever he already has, without touching his set
  const have = new Set(current.map(x => nrm(x.title)));
  const add = (SEED.library || []).filter(x => !have.has(nrm(x.title)));
  return { list: current.concat(add.map(x => ({ id: uid(), title: x.title, notes: x.notes || '', artist: x.artist || '', from: '' }))), added: add.length };
}

function seedState() {
  return {
    ts: 0,
    sets: SEED.sets.map(set => ({
      id: uid(), name: set.name,
      songs: set.songs.map(s => isBreak(s)
        ? { id: uid(), kind: 'break', title: s.title || 'SET BREAK' }
        : { id: uid(), title: s.title, notes: s.notes || '', artist: s.artist || '', skipped: false }),
    })),
    library: (SEED.library || []).map(s => ({ id: uid(), title: s.title, notes: s.notes || '', artist: s.artist || '', from: '' })),
    shows: [],
  };
}

/* ---------- state ---------- */
let state = seedState();
let history = [];
let activeTab = 0;
let libQuery = '';
let setQuery = '';
let suggestions = [];
let notes = {};          // { songKey: [ {mid, by, text, ts} ] }

function loadNotes() { try { notes = JSON.parse(localStorage.getItem(NOTES_KEY) || '{}') || {}; } catch (e) { notes = {}; } }
function saveNotes() { try { localStorage.setItem(NOTES_KEY, JSON.stringify(notes)); } catch (e) { } }
function noteList(title) { return notes[nrm(title)] || []; }
function myName() { try { return localStorage.getItem(NAME_KEY) || ''; } catch (e) { return ''; } }
function setMyName(n) { try { localStorage.setItem(NAME_KEY, n); } catch (e) { } }

async function pollNotes() {
  try {
    const r = await fetch('https://ntfy.sh/' + NOTES_TOPIC + '/json?poll=1&since=all', { cache: 'no-store' });
    if (!r.ok) return;
    const txt = await r.text();
    let changed = false;
    for (const line of txt.split('\n')) {
      if (!line.trim()) continue;
      let m; try { m = JSON.parse(line); } catch (e) { continue; }
      if (m.event !== 'message' || !m.message) continue;
      let d; try { d = JSON.parse(m.message); } catch (e) { continue; }
      if (!d || d.k !== 'note' || !d.song) continue;
      const key = nrm(d.song);
      const list = notes[key] || (notes[key] = []);
      if (list.some(x => x.mid === m.id)) continue;
      list.push({ mid: m.id, by: d.by || 'band', text: d.text || '', ts: d.ts || m.time });
      changed = true;
    }
    if (changed) { saveNotes(); render(); }
  } catch (e) { }
}

async function postNote(songTitle, text) {
  const by = ($('#nName') ? $('#nName').value : '').trim() || myName() || 'band';
  const body = JSON.stringify({ k: 'note', song: songTitle, by, text, ts: Date.now() });
  try {
    await fetch('https://ntfy.sh/' + NOTES_TOPIC, { method: 'POST', headers: { 'Cache': 'yes' }, body });
    setMyName(by);
    const key = nrm(songTitle);
    (notes[key] = notes[key] || []).push({ mid: 'local' + Date.now(), by, text, ts: Date.now() });
    saveNotes(); closeSheet(); render(); flash('Note sent');
  } catch (e) { flash('Could not send — no connection'); }
}

function loadSugg() {
  try { suggestions = JSON.parse(localStorage.getItem(SUGG_KEY) || '[]') || []; }
  catch (e) { suggestions = []; }
}
function saveSugg() {
  try { localStorage.setItem(SUGG_KEY, JSON.stringify(suggestions)); } catch (e) { }
}
function suggBadge() {
  const b = $('#suggCount');
  if (b) b.textContent = suggestions.length ? String(suggestions.length) : '';
  const btn = $('#suggBtn');
  if (btn) btn.classList.toggle('on', suggestions.length > 0);
}

async function pollSuggestions() {
  try {
    const r = await fetch('https://ntfy.sh/' + SUGGEST_TOPIC + '/json?poll=1&since=all', { cache: 'no-store' });
    if (!r.ok) return;
    const txt = await r.text();
    let changed = false;
    for (const line of txt.split('\n')) {
      if (!line.trim()) continue;
      let m; try { m = JSON.parse(line); } catch (e) { continue; }
      if (m.event !== 'message' || !m.message) continue;
      let d; try { d = JSON.parse(m.message); } catch (e) { continue; }
      if (!d || d.k !== 'sugg') continue;
      if (suggestions.some(x => x.mid === m.id)) continue;
      if (suggestions.some(x => nrm(x.title) === nrm(d.title))) continue;   // same song already queued
      suggestions.unshift({ mid: m.id, name: d.name || '', title: d.title || '', artist: d.artist || '', note: d.note || '', ts: d.ts || m.time });
      changed = true;
    }
    if (changed) { saveSugg(); suggBadge(); flash(suggestions.length + ' song suggestion' + (suggestions.length === 1 ? '' : 's')); }
  } catch (e) { }
}

function loadLocal() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return false;
    const s = JSON.parse(raw);
    if (!s || !Array.isArray(s.sets)) return false;
    if (!Array.isArray(s.shows)) s.shows = [];
    state = s;
    return true;
  } catch (e) { return false; }
}

function save() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) { }
  schedulePush();
}

let pushTimer = null;
function schedulePush() { clearTimeout(pushTimer); pushTimer = setTimeout(doPush, 700); }
async function doPush() {
  // Autosave keeps the live channel warm; GitHub (the band link) is written only
  // when Benny taps the Save button, so commits land in batches he controls.
  pushRemote();
}

async function pushRemote() {
  if (songCount(state) === 0) return;
  try {
    state.ts = Date.now();
    const body = JSON.stringify({ app: APP, ts: state.ts, state });
    await fetch('https://ntfy.sh/' + TOPIC, { method: 'POST', headers: { 'Cache': 'yes' }, body });
    flash('Saved');
  } catch (e) { flash('Saved on this phone'); }
}

async function pullRemote() {
  const parse = raw => {
    try {
      const d = JSON.parse(raw);
      return (d && d.app === APP && d.state && songCount(d.state) > 0) ? d : null;
    } catch (e) { return null; }
  };
  try {
    const r = await fetch('https://ntfy.sh/' + TOPIC + '/json?poll=1&since=all', { cache: 'no-store' });
    if (!r.ok) return null;
    const txt = await r.text();
    let best = null;
    for (const line of txt.split('\n')) {
      if (!line.trim()) continue;
      let m; try { m = JSON.parse(line); } catch (e) { continue; }
      if (m.event !== 'message') continue;
      let d = m.message ? parse(m.message) : null;
      if (!d && m.attachment && m.attachment.url) {          // ntfy turns >4 KB payloads into files
        try { const fr = await fetch(m.attachment.url, { cache: 'no-store' }); if (fr.ok) d = parse(await fr.text()); } catch (e) { }
      }
      if (d && (!best || (d.ts || 0) > (best.ts || 0))) best = d;
    }
    return best;
  } catch (e) { return null; }
}

/* ---------- history ---------- */
function snapshot() {
  history.push(JSON.stringify({ sets: state.sets, library: state.library }));
  if (history.length > 60) history.shift();
  updateUndoBtn();
}
function undo() {
  if (!history.length) return;
  const prev = JSON.parse(history.pop());
  state.sets = prev.sets; state.library = prev.library;
  updateUndoBtn(); save(); render(); flash('Undone');
}
function updateUndoBtn() { const b = $('#undoBtn'); if (b) b.disabled = !history.length; }

let toastTimer = null;
function flash(msg) {
  const t = $('#toast'); if (!t) return;
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 1400);
}

/* ---------- explicit save (writes the band link) ---------- */
async function manualSave(btn) {
  if (songCount(state) === 0) { flash('Nothing to save yet'); return; }
  if (!ghToken()) {
    flash('Save is not connected on this device');
    btn.textContent = '⚠️ Not connected';
    setTimeout(() => { btn.textContent = '💾 Save'; }, 1800);
    return;
  }
  btn.disabled = true; btn.textContent = 'Saving…';
  let ok = false;
  try { ok = await pushGitHub(); } catch (e) { ok = false; }
  btn.textContent = ok ? 'Saved ✓' : 'Save failed';
  btn.disabled = false;
  setTimeout(() => { btn.textContent = '💾 Save'; }, 2000);
}

function initSaveFab() {
  if (document.getElementById('saveFab')) return;
  const b = document.createElement('button');
  b.id = 'saveFab';
  b.type = 'button';
  b.textContent = '💾 Save';
  b.setAttribute('aria-label', 'Save the set to the band link');
  b.style.cssText = 'position:fixed;right:14px;bottom:calc(78px + env(safe-area-inset-bottom));z-index:60;border:0;' +
    'border-radius:999px;padding:14px 20px;font:inherit;font-size:15px;font-weight:800;letter-spacing:.3px;' +
    'background:#1c1c1c;color:#fff;box-shadow:0 6px 18px rgba(0,0,0,.28);cursor:pointer';
  b.addEventListener('click', () => manualSave(b));
  document.body.appendChild(b);
}

/* ---------- new show ---------- */
function newShow() {
  const name = prompt('Name the new show (venue, date, or band):', 'New show');
  if (!name) return;
  snapshot();
  state.sets.push({ id: uid(), name: name.trim(), songs: [] });
  activeTab = state.sets.length - 1;
  save(); render(); flash('New show “' + name.trim() + '” — drag songs in from the side bar');
}

/* ---------- song dock (drag / tap to place) ---------- */
let dockOpen = false, dockPick = null, dockQuery = '';

function dockPool() {
  const q = dockQuery.trim().toLowerCase();
  const set = curSet();
  const inSet = new Set(((set && set.songs) || []).filter(x => !isBreak(x)).map(x => nrm(x.title)));
  return state.library
    .filter(s => !inSet.has(nrm(s.title)))
    .filter(s => !q || (s.title || '').toLowerCase().includes(q) || (s.artist || '').toLowerCase().includes(q));
}

function renderDock() {
  const el = $('#dock'); if (!el) return;
  document.body.classList.toggle('dock-open', dockOpen);
  el.classList.toggle('open', dockOpen);
  if (!dockOpen) return;
  const items = dockPool();
  $('#dockList').innerHTML = items.map(s => {
    const k = nrm(s.title);
    return `<div class="dockitem${dockPick === k ? ' picked' : ''}" draggable="true" data-dock="${esc(k)}">
      <div class="dt">${esc(s.title)}</div>${s.artist ? `<div class="da">${esc(s.artist)}</div>` : ''}</div>`;
  }).join('') || '<div class="empty-note">No songs match.</div>';
  $('#dockCount').textContent = items.length + ' songs';
}

function insertFromDock(key, pos) {
  const set = curSet();
  if (!set) return;
  if (key === '__break__') {
    snapshot();
    const at = Math.max(0, Math.min(pos, set.songs.length));
    set.songs.splice(at, 0, { id: uid(), kind: 'break', title: 'SET BREAK' });
    dockPick = null;
    save(); render(); flash('Set break added');
    return;
  }
  const idx = state.library.findIndex(s => nrm(s.title) === key);
  if (idx < 0) { flash('That song is no longer in the pool'); return; }
  snapshot();
  const song = state.library.splice(idx, 1)[0];
  const at = Math.max(0, Math.min(pos, set.songs.length));
  set.songs.splice(at, 0, { id: uid(), title: song.title, notes: song.notes || '', artist: song.artist || '', skipped: false });
  dockPick = null;
  save(); render(); flash('Added “' + song.title + '”');
}

function moveSongTo(from, pos) {
  const set = curSet();
  if (!set || pos === from || pos === from + 1) return;
  snapshot();
  const [song] = set.songs.splice(from, 1);
  const at = pos > from ? pos - 1 : pos;
  set.songs.splice(at, 0, song);
  save(); render(); flash('Moved');
}

function initDock() {
  if (document.getElementById('dockBtn')) return;
  const style = document.createElement('style');
  style.textContent = `
  #dockBtn{position:fixed;left:14px;bottom:calc(78px + env(safe-area-inset-bottom));z-index:60;border:1px solid var(--line);
    background:var(--panel);color:var(--ink);border-radius:999px;padding:12px 16px;font-weight:800;box-shadow:0 6px 18px rgba(0,0,0,.35)}
  #dock{position:fixed;top:0;right:0;height:100%;width:min(340px,92vw);background:var(--panel);border-left:1px solid var(--line);
    transform:translateX(103%);transition:transform .2s;z-index:75;display:flex;flex-direction:column;padding:10px}
  #dock.open{transform:none}
  .dockhead{display:flex;align-items:center;gap:8px;padding:4px 2px 8px}
  .dockhead b{font-size:13px;letter-spacing:1.2px;text-transform:uppercase;color:var(--accent)}
  .dockhead span{color:var(--dim);font-size:12px;flex:1}
  #dockClose{font-size:18px;color:var(--dim)}
  .docklist{flex:1;overflow:auto;margin-top:8px;-webkit-overflow-scrolling:touch}
  .dockitem{padding:10px 8px;border-bottom:1px solid var(--line);cursor:grab}
  .dockitem.picked{outline:2px solid var(--accent);border-radius:8px;background:var(--panel2)}
  .dockitem .dt{font-weight:700;font-size:14px}
  .dockitem .da{color:var(--dim);font-size:12px}
  .dockbreak{margin:8px 0 0;padding:11px 10px;border:1px dashed var(--accent);border-radius:10px;color:var(--accent);
    font-weight:800;font-size:14px;cursor:grab;display:flex;align-items:center;gap:8px}
  .dockbreak span{color:var(--dim);font-weight:600;font-size:11px}
  .dockbreak.picked{background:rgba(224,163,62,.18)}
  .dockhint{color:var(--dim);font-size:11px;padding:8px 2px 2px;line-height:1.4}
  .drop{height:10px;margin:1px 2px;border-radius:5px}
  .drop.over{background:rgba(224,163,62,.45)}
  @media(max-width:640px){#dock{width:100%;height:72%;top:auto;bottom:0;border-left:0;border-top:1px solid var(--line);
    border-radius:16px 16px 0 0;transform:translateY(103%)}#dock.open{transform:none}}
  @media(min-width:900px){
    body.dock-open main{margin-right:calc(340px + 24px);margin-left:auto}
    body.dock-open #dock{transform:none;box-shadow:-10px 0 34px rgba(0,0,0,.35)}
  }
  `;
  document.head.appendChild(style);

  const btn = document.createElement('button');
  btn.id = 'dockBtn'; btn.type = 'button'; btn.textContent = '🎵 All songs';
  btn.addEventListener('click', () => { dockOpen = !dockOpen; renderDock(); });
  document.body.appendChild(btn);

  const d = document.createElement('aside');
  d.id = 'dock';
  d.innerHTML = `<div class="dockhead"><b>Songs</b><span id="dockCount"></span><button id="dockClose" type="button">✕</button></div>
    <input class="field" id="dockSearch" placeholder="Search all songs…" autocomplete="off">
    <div class="dockbreak${dockPick === '__break__' ? ' picked' : ''}" draggable="true" data-dock="__break__">➕ SET BREAK <span>drag between two songs</span></div>
    <div id="dockList" class="docklist"></div>
    <div class="dockhint">Drag a song onto a slot in the set — or tap a song, then tap a slot.</div>`;
  document.body.appendChild(d);
  document.getElementById('dockSearch').addEventListener('input', e => { dockQuery = e.target.value; renderDock(); });
  document.getElementById('dockClose').addEventListener('click', () => { dockOpen = false; renderDock(); });
  if (window.innerWidth >= 900) { dockOpen = true; renderDock(); }
}

/* dock + new-show events */
document.addEventListener('click', e => {
  const ns = e.target.closest('[data-new-show]');
  if (ns && !isView) { newShow(); return; }
  const bs = e.target.closest('[data-band-show]');
  if (bs && !isView) { saveBandAsShow(); return; }
  const it = e.target.closest('[data-dock]');
  if (it) { const k = it.dataset.dock; dockPick = (dockPick === k ? null : k); renderDock(); return; }
  const z = e.target.closest('.drop');
  if (z && dockPick) insertFromDock(dockPick, parseInt(z.dataset.pos, 10));
});
document.addEventListener('dragstart', e => {
  const mv = e.target.closest('[data-move]');
  if (mv) {
    e.dataTransfer.setData('text/plain', 'move:' + mv.dataset.move);
    e.dataTransfer.effectAllowed = 'move';
    return;
  }
  const it = e.target.closest('[data-dock]');
  if (!it) return;
  e.dataTransfer.setData('text/plain', it.dataset.dock);
  e.dataTransfer.effectAllowed = 'copy';
});
document.addEventListener('dragover', e => {
  const z = e.target.closest('.drop');
  if (z) { e.preventDefault(); z.classList.add('over'); }
});
document.addEventListener('dragleave', e => {
  const z = e.target.closest('.drop');
  if (z) z.classList.remove('over');
});
document.addEventListener('drop', e => {
  const z = e.target.closest('.drop');
  if (!z) return;
  e.preventDefault(); z.classList.remove('over');
  const key = e.dataTransfer.getData('text/plain');
  const pos = parseInt(z.dataset.pos, 10);
  if (key.indexOf('move:') === 0) moveSongTo(parseInt(key.slice(5), 10), pos);
  else if (key) insertFromDock(key, pos);
});

/* ---------- render ---------- */
function render() {
  const removed = state.library.length;
  $('#tabs').innerHTML = state.sets.map((s, i) => {
    const n = s.songs.filter(x => !isBreak(x));
    return `<button class="tab ${activeTab === i ? 'active' : ''}" data-tab="${i}">${esc(s.name)}<small>${n.filter(x => !x.skipped).length}/${n.length}</small></button>`;
  }).join('') + `<button class="tab ${activeTab === 4 ? 'active' : ''}" data-tab="4">Pool<small>${removed}</small></button>`
    + `<button class="tab ${activeTab === 5 ? 'active' : ''}" data-tab="5">Shows<small>${(state.shows || []).length}</small></button>`
    + `<button class="tab" data-new-show="1" title="Create a new show">＋ New</button>`;

  $('#main').innerHTML = activeTab === 5 ? renderShows()
    : activeTab === 4 ? renderLibrary()
    : renderSet(state.sets[activeTab], activeTab);
  updateUndoBtn();
}

function songLinks(song) {
  return `<div class="links">
      <a class="lnk" href="${esc(ugUrl(song))}" target="_blank" rel="noopener">Chords</a>
      <a class="lnk yt" href="${esc(ytUrl(song))}" target="_blank" rel="noopener">YouTube</a>
    </div>`;
}

function renderSong(song, i, num) {
  if (isBreak(song)) {
    const ops = isView ? '' :
      `<div class="ops">
        <button class="op" data-act="up" data-i="${i}" title="Move up">↑</button>
        <button class="op" data-act="down" data-i="${i}" title="Move down">↓</button>
        <button class="op" data-act="moveto" data-i="${i}" title="Move to position">⇕</button>
        <button class="op danger" data-act="remove" data-i="${i}" title="Remove break">⌫</button>
      </div>`;
    return `<div class="brk" data-break="${i}">
      <div class="brkline"><span>${esc(song.title || 'SET BREAK')}</span></div>${ops}
    </div>`;
  }

  const ops = isView ? '' : `<div class="ops">
      <button class="op ${song.skipped ? 'warn' : ''}" data-act="skip" data-i="${i}" title="Skip">${song.skipped ? '↺' : '✕'}</button>
      <button class="op" data-act="replace" data-i="${i}" title="Replace">⇄</button>
      <button class="op danger" data-act="remove" data-i="${i}" title="Remove">⌫</button>
      <button class="op" data-act="up" data-i="${i}" title="Up">↑</button>
      <button class="op" data-act="down" data-i="${i}" title="Down">↓</button>
      <button class="op" data-act="edit" data-i="${i}" title="Edit">✎</button>
    </div>`;

  return `<div class="song ${song.skipped ? 'skipped' : ''}"${isView ? '' : ` draggable="true" data-move="${i}"`}>
      <div class="num">${num}</div>
      <div class="body">
        <div class="t">${esc(song.title)}</div>
        <div class="k ${song.notes ? '' : 'empty'}">${song.notes ? esc(song.notes) : '—'}</div>
        ${isView
          ? (song.artist ? `<div class="art">${esc(song.artist)}</div>` : '')
          : `<div class="art ${song.artist ? '' : 'add'}" data-act="editArtist" data-i="${i}">${song.artist ? esc(song.artist) : '＋ add artist'}</div>`}
        ${songLinks(song)}
        <button class="notechip ${noteList(song.title).length ? 'has' : ''}" data-note="${esc(song.title)}">💬 ${noteList(song.title).length ? noteList(song.title).length + ' note' + (noteList(song.title).length === 1 ? '' : 's') : 'Add note'}</button>
      </div>
      ${ops}
    </div>`;
}

function renderSet(set, si) {
  if (!set) return '';
  const q = setQuery.trim().toLowerCase();
  let num = 0;
  const zone = (pos) => (isView || q) ? '' : `<div class="drop" data-pos="${pos}"></div>`;
  const rows = set.songs.map((song, i) => {
    if (isBreak(song)) {
      if (q) return '';
      return zone(i) + renderSong(song, i, 0);
    }
    num++;
    if (q && !((song.title || '').toLowerCase().includes(q) || (song.artist || '').toLowerCase().includes(q) || (song.notes || '').toLowerCase().includes(q))) return '';
    return zone(i) + renderSong(song, i, num);
  }).join('') + zone(set.songs.length);

  const songs = set.songs.filter(x => !isBreak(x));
  return `<div class="setHead"><h2>${esc(set.name)}</h2>
      <span class="n">${songs.length} songs · ${songs.filter(x => x.skipped).length} skipped · ${set.songs.filter(isBreak).length} break${set.songs.filter(isBreak).length === 1 ? '' : 's'}${isView ? ' · updated ' + new Date(state.ts || Date.now()).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : ''}</span></div>
    <input class="field search" id="setSearch" placeholder="Search this set…" value="${esc(setQuery)}" autocomplete="off">
    <div id="setRows">${rows || '<div class="empty-note">Nothing matches.</div>'}</div>`;
}

function renderShows() {
  const shows = state.shows || [];
  const rows = shows.map((sh, i) => {
    const n = (sh.songs || []).filter(x => !isBreak(x)).length;
    const d = new Date(sh.ts || Date.now());
    return `<div class="song">
      <div class="body">
        <div class="t">${esc(sh.name)}</div>
        <div class="k">${n} songs · saved ${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</div>
      </div>
      <div class="ops">
        <button class="op" data-show-load="${i}" title="Load">↧</button>
        <button class="op danger" data-show-del="${i}" title="Delete">⌫</button>
      </div>
    </div>`;
  }).join('');
  return `<div class="setHead"><h2>Saved shows</h2><span class="n">${shows.length || 'none'} saved</span></div>
    <button class="addbtn" data-save-show="1" style="border-style:solid;color:var(--accent)">＋ Save the current set as a new show</button>
    <button class="addbtn" data-band-show="1" style="border-style:solid;margin-top:8px">⬇ Save the BAND LINK as a show</button>
    ${rows || '<div class="empty-note">No saved shows yet. Arrange the set, then save it here under a name — “Tootsies Friday”, “Band A set 1”, whatever.</div>'}`;
}

async function saveBandAsShow() {
  const name = prompt('Name this show — it is copied from the band link:', 'Band link copy');
  if (!name) return;
  const d = await pullGitHub();
  if (!d || !d.state) { flash('Could not read the band link'); return; }
  const first = (d.state.sets || [])[0];
  if (!first) { flash('The band link has no songs'); return; }
  snapshot();
  state.shows = state.shows || [];
  state.shows.unshift({
    id: uid(), name: name.trim(), ts: Date.now(),
    songs: JSON.parse(JSON.stringify(first.songs || [])),
  });
  save(); render(); flash('Saved “' + name.trim() + '” from the band link');
}

function saveShow() {
  const name = prompt('Name this setlist (show, venue, or band):');
  if (!name) return;
  snapshot();
  state.shows = state.shows || [];
  state.shows.unshift({
    id: uid(),
    name: name.trim(),
    ts: Date.now(),
    songs: JSON.parse(JSON.stringify(curSet().songs)),
  });
  save(); render(); flash('Saved “' + name.trim() + '”');
}

function loadShow(i) {
  const sh = (state.shows || [])[i];
  if (!sh) return;
  if (!confirm('Load “' + sh.name + '”? This replaces the set on screen (Undo still works).')) return;
  snapshot();
  curSet().songs = JSON.parse(JSON.stringify(sh.songs || []));
  activeTab = 0;
  save(); render(); flash('Loaded “' + sh.name + '”');
}

function deleteShow(i) {
  const sh = (state.shows || [])[i];
  if (!sh) return;
  if (!confirm('Delete the saved show “' + sh.name + '”?')) return;
  snapshot();
  state.shows.splice(i, 1);
  save(); render(); flash('Deleted');
}

function libRowsHtml() {
  const q = libQuery.trim().toLowerCase();
  const items = state.library.filter(s => !q || (s.title || '').toLowerCase().includes(q) || (s.artist || '').toLowerCase().includes(q));
  if (!items.length) return `<div class="empty-note">${state.library.length ? 'Nothing matches.' : 'Nothing in the pool yet. Songs you chip out of the set land here too.'}</div>`;
  return items.map(song => {
    const realIdx = state.library.indexOf(song);
    return `<div class="song">
      <div class="body">
        <div class="t">${esc(song.title)}</div>
        <div class="k ${song.notes ? '' : 'empty'}">${song.notes ? esc(song.notes) : '—'}</div>
        ${isView
          ? (song.artist ? `<div class="art">${esc(song.artist)}</div>` : '')
          : `<div class="art ${song.artist ? '' : 'add'}" data-act="libArtist" data-i="${realIdx}">${song.artist ? esc(song.artist) : '＋ add artist'}</div>`}
        ${songLinks(song)}
        ${song.from ? `<div class="art">pulled from ${esc(song.from)}</div>` : ''}
      </div>
      ${isView ? '' : `<div class="ops"><button class="op" data-act="libadd" data-i="${realIdx}" title="Put back">＋</button>
        <button class="op" data-act="libedit" data-i="${realIdx}" title="Edit">✎</button></div>`}
    </div>`;
  }).join('');
}

function renderLibrary() {
  return `<div class="setHead"><h2>Song pool</h2><span class="n">${state.library.length} available to add</span></div>
    <input class="field search" id="libSearch" placeholder="Search the pool…" value="${esc(libQuery)}" autocomplete="off">
    <div id="libRows">${libRowsHtml()}</div>`;
}

/* ---------- mutations ---------- */
function curSet() { return state.sets[activeTab]; }

function neighbour(set, i, dir) {           // nearest non-break item in a direction
  let j = i + dir;
  while (j >= 0 && j < set.songs.length && isBreak(set.songs[j])) j += dir;
  return (j >= 0 && j < set.songs.length) ? j : -1;
}

function act(a, i, el) {
  const set = curSet();
  const item = set.songs[i];

  if (a === 'skip') { snapshot(); item.skipped = !item.skipped; }
  else if (a === 'remove') {
    snapshot();
    const [gone] = set.songs.splice(i, 1);
    if (!isBreak(gone)) { gone.from = set.name; gone.skipped = false; state.library.unshift(gone); flash('Set aside in Removed'); }
    else flash('Break removed');
  } else if (a === 'up' || a === 'down') {
    const j = neighbour(set, i, a === 'up' ? -1 : 1);
    if (j < 0) return;
    snapshot();
    [set.songs[i], set.songs[j]] = [set.songs[j], set.songs[i]];
  } else if (a === 'moveto') {
    const answer = prompt('Move the break to after song number… (1–' + set.songs.filter(x => !isBreak(x)).length + ')');
    if (!answer) return;
    const target = parseInt(answer, 10);
    if (!target || target < 1) { flash('Enter a song number'); return; }
    snapshot();
    const [brk] = set.songs.splice(i, 1);
    let seen = 0, insertAt = set.songs.length;
    for (let k = 0; k < set.songs.length; k++) {
      if (!isBreak(set.songs[k])) { seen++; if (seen === target) { insertAt = k + 1; break; } }
    }
    set.songs.splice(insertAt, 0, brk);
    flash('Break moved after song ' + target);
  } else if (a === 'replace') { openReplace(i); return; }
  else if (a === 'edit') { openEdit(i); return; }
  else if (a === 'add') { openAdd(parseInt(el.dataset.set, 10)); return; }
  else if (a === 'libadd') { openPutBack(i); return; }
  else if (a === 'libedit') { openLibEdit(i); return; }
  else if (a === 'editArtist') { openArtist(i, false); return; }
  else if (a === 'libArtist') { openArtist(i, true); return; }

  save(); render();
}

/* ---------- sheets ---------- */
function openSheet(html) { $('#sheetCard').innerHTML = html; $('#sheet').classList.add('open'); }
function closeSheet() { $('#sheet').classList.remove('open'); }

function openReplace(i) {
  const set = curSet();
  const target = set.songs[i];
  const inSet = new Set(set.songs.filter(x => !isBreak(x)).map(x => x.title.toLowerCase()));
  const pool = state.library.filter(s => !inSet.has(s.title.toLowerCase()));
  openReplace.pool = pool; openReplace.index = i;
  openSheet(`<h3>Replace “${esc(target.title)}”</h3>
    <p class="sub">Lands in the same spot with its own key and notes. The song it replaces goes to Removed.</p>
    <input class="field search" id="pickSearch" placeholder="Search ${pool.length} set-aside songs…" autocomplete="off">
    <div id="pickRows">${pickRowsHtml('')}</div>`);
}

function pickRowsHtml(q) {
  const pool = openReplace.pool || [];
  const query = (q || '').trim().toLowerCase();
  const items = pool.filter(s => !query || (s.title || '').toLowerCase().includes(query) || (s.artist || '').toLowerCase().includes(query));
  if (!items.length) return '<div class="empty-note">Nothing to swap in — Removed is empty.</div>';
  return items.map(s => {
    const idx = pool.indexOf(s);
    return `<button class="pick" data-pick="${idx}">
       <span><span class="t">${esc(s.title)}</span><span class="k">${s.notes ? esc(s.notes) : esc(s.artist || '—')}</span></span></button>`;
  }).join('');
}

function doReplace(pickIdx) {
  const song = (openReplace.pool || [])[pickIdx];
  if (!song) return;
  snapshot();
  const set = curSet();
  const old = set.songs[openReplace.index];
  old.from = set.name; old.skipped = false;
  state.library = state.library.filter(x => x.id !== song.id);
  state.library.unshift(old);
  set.songs[openReplace.index] = { id: song.id, title: song.title, notes: song.notes || '', artist: song.artist || '', skipped: false };
  closeSheet(); save(); render(); flash('Swapped in ' + song.title);
}

function editSheet(song, action) {
  openSheet(`<h3>Edit song</h3>
    <label class="lbl">Title</label>
    <input class="field" id="fTitle" value="${esc(song.title)}" autocapitalize="words">
    <label class="lbl">Key / notes</label>
    <input class="field" id="fNotes" value="${esc(song.notes || '')}" placeholder="e.g. A • Bluegrass">
    <label class="lbl">Artist (shows under the song, feeds the links)</label>
    <input class="field" id="fArtist" value="${esc(song.artist || '')}" placeholder="e.g. Morgan Wallen">
    <div class="row2"><button class="pick" data-do="${action}" style="justify-content:center">Save</button>
    <button class="pick" data-close style="justify-content:center">Cancel</button></div>`);
}

function openEdit(i) { editSheet(curSet().songs[i], 'saveEdit'); openEdit.index = i; }
function openLibEdit(i) { editSheet(state.library[i], 'saveLibEdit'); openLibEdit.index = i; }

function openArtist(i, isLib) {
  const song = isLib ? state.library[i] : curSet().songs[i];
  openSheet(`<h3>Artist</h3>
    <p class="sub">${esc(song.title)}</p>
    <input class="field" id="fArtistOnly" value="${esc(song.artist || '')}" placeholder="Who plays it?" autocapitalize="words">
    <div class="row2"><button class="pick" data-do="saveArtist" style="justify-content:center">Save</button>
    <button class="pick" data-close style="justify-content:center">Cancel</button></div>`);
  openArtist.index = i; openArtist.isLib = isLib;
}

function openAdd(si) {
  openSheet(`<h3>Add a song</h3>
    <label class="lbl">Title</label>
    <input class="field" id="fTitle" placeholder="Song title" autocapitalize="words">
    <label class="lbl">Key / notes (optional)</label>
    <input class="field" id="fNotes" placeholder="e.g. G • NO CLICK">
    <label class="lbl">Artist (optional)</label>
    <input class="field" id="fArtist" placeholder="e.g. Alan Jackson">
    <div class="row2"><button class="pick" data-do="saveAdd" style="justify-content:center">Add</button>
    <button class="pick" data-close style="justify-content:center">Cancel</button></div>`);
  openAdd.setIndex = si;
}

function openPutBack(libIdx) {
  const song = state.library[libIdx];
  const rows = state.sets.map((s, i) => `<button class="pick" data-putset="${i}">
      <span><span class="t">${esc(s.name)}</span><span class="k">${s.songs.filter(x => !isBreak(x)).length} songs</span></span></button>`).join('');
  openSheet(`<h3>Put “${esc(song.title)}” back</h3><p class="sub">Goes to the end of the set.</p>${rows}`);
  openPutBack.idx = libIdx;
}

function doPutBack(setIdx) {
  const song = state.library[openPutBack.idx];
  if (!song) return;
  snapshot();
  state.library.splice(openPutBack.idx, 1);
  state.sets[setIdx].songs.push({ id: song.id, title: song.title, notes: song.notes || '', artist: song.artist || '', skipped: false });
  closeSheet(); save(); render(); flash('Back in the set');
}

function openSuggest() {
  openSheet(`<h3>Suggest a song</h3>
    <p class="sub">Goes straight to Benny — he decides whether it makes the set.</p>
    <label class="lbl">Song</label>
    <input class="field" id="sTitle" placeholder="Song title" autocapitalize="words">
    <label class="lbl">Artist</label>
    <input class="field" id="sArtist" placeholder="Who plays it" autocapitalize="words">
    <label class="lbl">Your name</label>
    <input class="field" id="sName" placeholder="So he knows who asked" autocapitalize="words">
    <label class="lbl">Note (optional)</label>
    <input class="field" id="sNote" placeholder="e.g. key of A, or why it fits">
    <div class="row2"><button class="pick" data-do="sendSugg" style="justify-content:center">Send suggestion</button>
    <button class="pick" data-close style="justify-content:center">Cancel</button></div>`);
  setTimeout(() => { const f = $('#sTitle'); if (f) f.focus(); }, 60);
}

async function sendSuggestion() {
  const title = ($('#sTitle') ? $('#sTitle').value : '').trim();
  const artist = ($('#sArtist') ? $('#sArtist').value : '').trim();
  const name = ($('#sName') ? $('#sName').value : '').trim();
  const note = ($('#sNote') ? $('#sNote').value : '').trim();
  if (!title) { flash('Song title required'); return; }
  const body = JSON.stringify({ k: 'sugg', title, artist, name, note, ts: Date.now() });
  try {
    await fetch('https://ntfy.sh/' + SUGGEST_TOPIC, { method: 'POST', headers: { 'Cache': 'yes' }, body });
    closeSheet(); flash('Sent — thanks!');
  } catch (e) { flash('Could not send, try again'); }
}

function openSuggList() {
  const rows = suggestions.length ? suggestions.map((x, i) => {
    const dup = inSetAlready(x.title);
    return `
      <div class="pick" style="align-items:flex-start;flex-direction:column;gap:2px">
        <span class="t">${esc(x.title)}${x.artist ? ' <span style="font-weight:500;color:var(--dim)">— ' + esc(x.artist) + '</span>' : ''}</span>
        ${x.note ? `<span class="k">${esc(x.note)}</span>` : ''}
        <span class="tag">${x.name ? esc(x.name) : 'band'} · ${new Date(x.ts || Date.now()).toLocaleDateString()}${dup ? ' · already in set' : ''}</span>
        <div class="row2" style="width:100%;margin-top:8px">
          ${dup
            ? `<button class="pick" data-sugg-drop="${i}" style="justify-content:center;opacity:.6">Already in the set</button>`
            : `<button class="pick" data-sugg-accept="${i}" style="justify-content:center">Add to set</button>
               <button class="pick" data-sugg-drop="${i}" style="justify-content:center">Dismiss</button>`}
        </div>
      </div>`;
  }).join('') : '<div class="empty-note">No suggestions yet. Anything the band sends lands here — nothing goes into the set unless you tap Add.</div>';
  openSheet(`<h3>Band suggestions</h3>
    <p class="sub">Nothing is added automatically, and nothing duplicates what you already have. Adding puts the song at the end of the set with its artist.</p>${rows}`);
}

function acceptSuggestion(i) {
  const s2 = suggestions[i];
  if (!s2) return;
  if (inSetAlready(s2.title)) {
    suggestions.splice(i, 1);
    saveSugg(); closeSheet(); render(); suggBadge();
    flash('Already in the set — nothing added');
    return;
  }
  snapshot();
  curSet().songs.push({ id: uid(), title: s2.title, notes: s2.note || '', artist: s2.artist || '', skipped: false });
  suggestions.splice(i, 1);
  saveSugg(); closeSheet(); save(); render(); suggBadge();
  flash('Added ' + s2.title);
}

function dismissSuggestion(i) {
  suggestions.splice(i, 1);
  saveSugg(); closeSheet(); save(); render(); suggBadge();
}

function openNotes(title) {
  const list = noteList(title);
  const rows = list.length ? list.map(x => `<div class="noterow">
      <div class="nrhead"><b>${esc(x.by)}</b> · ${new Date(x.ts || Date.now()).toLocaleString([], { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</div>
      <div class="nrtext">${esc(x.text)}</div>
    </div>`).join('') : '<div class="empty-note">No notes on this one yet.</div>';
  openSheet(`<h3>${esc(title)}</h3>
    <p class="sub">Notes and questions between the band. Everyone with the link can read and add.</p>
    ${rows}
    <label class="lbl">Your name</label>
    <input class="field" id="nName" value="${esc(myName())}" placeholder="Who's asking" autocapitalize="words">
    <label class="lbl">Note or question</label>
    <input class="field" id="nText" placeholder="e.g. are we doing the tag on the outro?">
    <div class="row2"><button class="pick" data-do="sendNote" data-song="${esc(title)}" style="justify-content:center">Send</button>
    <button class="pick" data-close style="justify-content:center">Close</button></div>`);
}

async function loadFromGitHub(silentConfirm) {
  const d = await pullGitHub();
  if (!d || songCount(d.state) === 0) { flash('Nothing saved on the band link yet'); return; }
  const songs = d.state.sets[0].songs || [];
  const n = songs.filter(x => !isBreak(x)).length;
  const b = songs.filter(x => isBreak(x)).length;
  if (!silentConfirm && !confirm('Replace what is on screen with the saved list from the band link?\n\n' + n + ' songs, ' + b + ' set break' + (b === 1 ? '' : 's'))) return;
  snapshot();
  state.sets = d.state.sets;
  state.library = d.state.library || [];
  activeTab = 0;
  save(); render();
  flash('Loaded ' + n + ' songs from the band link');
}

function openShare() {
  const base = location.origin + location.pathname;
  openSheet(`<h3>Share</h3>
    <p class="sub">The band link is read-only and follows your changes live.</p>
    <label class="lbl">Band (read-only)</label>
    <input class="field" id="fBand" value="${esc(base + '?v=1')}" readonly>
    <div class="row2">
      <button class="pick" data-do="copyBand" style="justify-content:center">Copy band link</button>
      <button class="pick" data-do="copyEdit" style="justify-content:center">Copy edit link</button>
    </div>
    <div class="row2" style="margin-top:8px">
      <button class="pick" data-do="view" style="justify-content:center">Open band view</button>
    </div>
    <button class="pick" data-do="ghconnect" style="justify-content:center;margin-top:10px">${ghToken() ? '✅ GitHub saving is on — tap to change' : '🔗 Connect GitHub saving'}</button>
    <button class="pick" data-do="ghpush" style="justify-content:center;margin-top:8px">⬆ Push this set to the band link now</button>
    <button class="pick" data-do="ghload" style="justify-content:center;margin-top:8px">⬇ Load the saved list from the band link</button>
    <button class="pick" data-do="seedpool" style="justify-content:center;margin-top:8px">＋ Add new songs to the pool</button>
    <button class="pick" data-do="restore" style="justify-content:center;margin-top:8px;color:#e0674a">⟲ Restore the starter list</button>`);
}

function copyText(txt) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(txt).then(() => flash('Copied'), () => flash('Copy failed'));
  } else {
    const el = document.createElement('textarea');
    el.value = txt; document.body.appendChild(el); el.select();
    try { document.execCommand('copy'); flash('Copied'); } catch (e) { flash('Copy failed'); }
    el.remove();
  }
}

/* ---------- events ---------- */
document.addEventListener('click', e => {
  const tabBtn = e.target.closest('[data-tab]');
  if (tabBtn) { activeTab = parseInt(tabBtn.dataset.tab, 10); render(); return; }

  const opBtn = e.target.closest('[data-act]');
  if (opBtn && !isView) { act(opBtn.dataset.act, parseInt(opBtn.dataset.i, 10), opBtn); return; }

  const noteBtn = e.target.closest('[data-note]');
  if (noteBtn) { openNotes(noteBtn.dataset.note); return; }

  const saveShowBtn = e.target.closest('[data-save-show]');
  if (saveShowBtn) { saveShow(); return; }
  const loadBtn = e.target.closest('[data-show-load]');
  if (loadBtn) { loadShow(parseInt(loadBtn.dataset.showLoad, 10)); return; }
  const delBtn = e.target.closest('[data-show-del]');
  if (delBtn) { deleteShow(parseInt(delBtn.dataset.showDel, 10)); return; }

  const acc = e.target.closest('[data-sugg-accept]');
  if (acc) { acceptSuggestion(parseInt(acc.dataset.suggAccept, 10)); return; }

  const drp = e.target.closest('[data-sugg-drop]');
  if (drp) { dismissSuggestion(parseInt(drp.dataset.suggDrop, 10)); return; }

  const pick = e.target.closest('[data-pick]');
  if (pick) { doReplace(parseInt(pick.dataset.pick, 10)); return; }

  const putSet = e.target.closest('[data-putset]');
  if (putSet) { doPutBack(parseInt(putSet.dataset.putset, 10)); return; }

  const doBtn = e.target.closest('[data-do]');
  if (doBtn) {
    const d = doBtn.dataset.do;
    const t = $('#fTitle') ? $('#fTitle').value.trim() : '';
    const n = $('#fNotes') ? $('#fNotes').value.trim() : '';
    const ar = $('#fArtist') ? $('#fArtist').value.trim() : '';
    if (d === 'saveEdit') {
      if (!t) { flash('Title required'); return; }
      snapshot();
      const song = curSet().songs[openEdit.index];
      song.title = t; song.notes = n; song.artist = ar;
      closeSheet(); save(); render(); flash('Saved');
    } else if (d === 'saveLibEdit') {
      if (!t) { flash('Title required'); return; }
      snapshot();
      const song = state.library[openLibEdit.index];
      song.title = t; song.notes = n; song.artist = ar;
      closeSheet(); save(); render(); flash('Saved');
    } else if (d === 'saveAdd') {
      if (!t) { flash('Title required'); return; }
      snapshot();
      state.sets[openAdd.setIndex].songs.push({ id: uid(), title: t, notes: n, artist: ar, skipped: false });
      closeSheet(); save(); render(); flash('Added');
    } else if (d === 'saveArtist') {
      const val = ($('#fArtistOnly') ? $('#fArtistOnly').value : '').trim();
      snapshot();
      const song = openArtist.isLib ? state.library[openArtist.index] : curSet().songs[openArtist.index];
      song.artist = val;
      closeSheet(); save(); render(); flash(val ? 'Artist saved' : 'Artist cleared');
    } else if (d === 'sendSugg') { sendSuggestion(); return; }
    else if (d === 'sendNote') {
      const song = doBtn.dataset.song;
      const text = ($('#nText') ? $('#nText').value : '').trim();
      if (!text) { flash('Write something first'); return; }
      postNote(song, text); return;
    }
    else if (d === 'copyBand') { copyText(location.origin + location.pathname + '?v=1'); }
    else if (d === 'copyEdit') { copyText(location.origin + location.pathname); }
    else if (d === 'view') { location.href = location.pathname + '?v=1'; }
    else if (d === 'ghconnect') {
      const t = prompt('Paste a GitHub fine-grained token with Contents: Read and write on ' + GH.owner + '/' + GH.repo + '\n\n(It is stored only on this phone.)');
      if (t === null) return;
      setGhToken(t.trim());
      closeSheet();
      if (t.trim()) pushGitHub(); else flash('GitHub saving off');
    }
    else if (d === 'ghpush') { closeSheet(); pushGitHub(); }
    else if (d === 'ghload') { closeSheet(); loadFromGitHub(false); }
    else if (d === 'seedpool') {
      const r = seedPoolInto(state.library || []);
      if (!r.added) { flash('Pool is already up to date'); return; }
      snapshot(); state.library = r.list;
      closeSheet(); save(); render();
      flash(r.added + ' songs added to the pool');
    }
    else if (d === 'restore') {
      if (confirm('Put back the starter set with every song? This replaces your current list.')) {
        snapshot(); state = seedState(); state.ts = Date.now();
        closeSheet(); save(); render(); flash('Starter list restored');
      }
    }
    return;
  }

  if (e.target.closest('[data-close]') || e.target.classList.contains('scrim')) { closeSheet(); return; }
});

document.addEventListener('input', e => {
  if (e.target.id === 'libSearch') { libQuery = e.target.value; const r = $('#libRows'); if (r) r.innerHTML = libRowsHtml(); }
  else if (e.target.id === 'pickSearch') { const r = $('#pickRows'); if (r) r.innerHTML = pickRowsHtml(e.target.value); }
  else if (e.target.id === 'setSearch') {
    setQuery = e.target.value;
    const box = $('#setRows');
    if (box) {
      const set = curSet(); const q = setQuery.trim().toLowerCase(); let num = 0;
      box.innerHTML = set.songs.map((song, i) => {
        if (isBreak(song)) return q ? '' : renderSong(song, i, 0);
        num++;
        if (q && !((song.title || '').toLowerCase().includes(q) || (song.artist || '').toLowerCase().includes(q) || (song.notes || '').toLowerCase().includes(q))) return '';
        return renderSong(song, i, num);
      }).join('') || '<div class="empty-note">Nothing matches.</div>';
    }
  }
});

$('#undoBtn').addEventListener('click', undo);
$('#suggBtn').addEventListener('click', openSuggList);
const fab = $('#suggFab');
if (fab) fab.addEventListener('click', openSuggest);
$('#shareBtn').addEventListener('click', openShare);
$('#addSetBtn').addEventListener('click', () => openAdd(activeTab === 4 || activeTab === 5 ? 0 : activeTab));
$('#brkBtn').addEventListener('click', () => {
  if (activeTab === 4) { flash('Switch to the set first'); return; }
  snapshot();
  curSet().songs.push({ id: uid(), kind: 'break', title: 'SET BREAK' });
  save(); render(); flash('Set break added at the bottom — move it with ↑');
});
$('#libBtn').addEventListener('click', () => { activeTab = 4; render(); });
$('#showsBtn').addEventListener('click', () => { activeTab = 5; render(); });

document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); undo(); }
  if (e.key === 'Escape') closeSheet();
});

/* ---------- boot ---------- */
(async function boot() {
  if (isView) document.body.classList.add('viewonly');

  // one-tap restore: #load=1 pulls the saved list from the band link into this device
  if (/[#&]load=1/.test(location.hash || '')) {
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { }
    setTimeout(() => { loadFromGitHub(true); }, 900);
  }

  // one-tap connect: a link ending in #t=<token> stores the credential on this device, then clears it from the URL
  try {
    const m = (location.hash || '').match(/[#&]t=([^&]+)/);
    if (m) {
      setGhToken(decodeURIComponent(m[1]));
      history.replaceState(null, '', location.pathname + location.search);
      setTimeout(() => { pushGitHub(); }, 1200);
      flash('GitHub saving connected');
    }
  } catch (e) { }
  loadLocal();
  loadSugg();
  if (songCount(state) === 0) state = seedState();

  if (!isView) {
    try {
      if (!localStorage.getItem(SEED_FLAG_V2)) {
        const labelled = labelMedleys();
        localStorage.setItem(SEED_FLAG_V2, String(Date.now()));
        if (labelled) { render(); save(); }
      }
      if (!localStorage.getItem(SEED_FLAG)) {
        const r = seedPoolInto(state.library || []);
        state.library = r.list;
        localStorage.setItem(SEED_FLAG, String(Date.now()));
        if (r.added) flash(r.added + ' songs added to the pool');
        save();
      }
    } catch (e) { }
  }
  render();

  // EDIT view is the source of truth: it never adopts a remote snapshot (a newer-timestamped
  // snapshot from another process used to overwrite his arrangement). Band view still follows live.
  if (isView) {
    const gh = await pullGitHub();
    if (gh && songCount(gh.state) > 0) { state = gh; render(); }
    else {
      const remote = await pullRemote();
      if (remote && songCount(remote.state) > 0 && (remote.ts || 0) > (state.ts || 0)) { state = remote.state; render(); }
    }
  }

  loadNotes();
  pollNotes();
  setInterval(pollNotes, 20000);

  if (isView) {
    setInterval(async () => {
      const gh = await pullGitHub();
      if (gh && songCount(gh.state) > 0) {
        if ((gh.ts || 0) !== (state.ts || 0)) { state = gh; render(); }
        return;
      }
      const r = await pullRemote();
      if (r && songCount(r.state) > 0 && (r.ts || 0) > (state.ts || 0)) { state = r.state; render(); }
    }, 30000);
  } else {
    updateUndoBtn();
    suggBadge();
    pollSuggestions();
    setInterval(pollSuggestions, 20000);
    initSaveFab();
    initDock();
    save();
  }
})();
