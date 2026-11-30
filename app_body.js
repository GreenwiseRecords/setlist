/* Setlist — Benny Thomas Band
   Vanilla JS. No build step, no dependencies.
   State: localStorage (instant) + ntfy.sh topic (live sync to the band's read-only view). */

const TOPIC = 'btband-setlist-v2-4f8d2c';
const LS_KEY = 'btsetlist:v3';
const APP = 'btsetlist';

/* ---------- utils ---------- */
const uid = () => Math.random().toString(36).slice(2, 10);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = sel => document.querySelector(sel);
const isView = new URLSearchParams(location.search).get('v') === '1';
const songCount = st => (st && st.sets ? st.sets.reduce((n, x) => n + ((x.songs || []).length), 0) : 0);
const libCount = st => (st && st.library ? st.library.length : 0);

const ugUrl = s => 'https://www.ultimate-guitar.com/search.php?search_type=title&value=' +
  encodeURIComponent((s.title || '') + ' ' + (s.artist || '') + ' chords');
const ytUrl = s => 'https://www.youtube.com/results?search_query=' +
  encodeURIComponent(((s.artist || '') + ' ' + (s.title || '') + ' cover').trim());

function seedState() {
  return {
    ts: 0,
    sets: SEED.sets.map(set => ({
      id: uid(), name: set.name,
      songs: set.songs.map(s => ({ id: uid(), title: s.title, notes: s.notes || '', artist: s.artist || '', skipped: false })),
    })),
    library: SEED.library.map(s => ({ id: uid(), title: s.title, notes: s.notes || '', artist: s.artist || '', from: '' })),
  };
}

/* ---------- state ---------- */
let state = seedState();
let history = [];
let activeTab = 0;
let libQuery = '';

function loadLocal() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return false;
    const s = JSON.parse(raw);
    if (!s || !Array.isArray(s.sets)) return false;
    state = s;
    return true;
  } catch (e) { return false; }
}

function save() {
  try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) { /* private mode */ }
  schedulePush();
}

let pushTimer = null;
function schedulePush() {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(pushRemote, 700);
}

async function pushRemote() {
  if (songCount(state) === 0) return;      // never broadcast an empty setlist
  try {
    state.ts = Date.now();
    const body = JSON.stringify({ app: APP, ts: state.ts, state });
    await fetch('https://ntfy.sh/' + TOPIC, { method: 'POST', headers: { 'Cache': 'yes' }, body });
    flash('Saved');
  } catch (e) {
    flash('Saved on this phone');
  }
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
      let m;
      try { m = JSON.parse(line); } catch (e) { continue; }
      if (m.event !== 'message') continue;
      // ntfy turns anything over ~4 KB into a file attachment — follow it
      let d = m.message ? parse(m.message) : null;
      if (!d && m.attachment && m.attachment.url) {
        try {
          const fr = await fetch(m.attachment.url, { cache: 'no-store' });
          if (fr.ok) d = parse(await fr.text());
        } catch (e) { /* ignore */ }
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
  state.sets = prev.sets;
  state.library = prev.library;
  updateUndoBtn();
  save(); render();
  flash('Undone');
}
function updateUndoBtn() {
  const b = $('#undoBtn');
  if (b) b.disabled = !history.length;
}

let toastTimer = null;
function flash(msg) {
  const t = $('#toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 1400);
}

/* ---------- render ---------- */
function render() {
  $('#tabs').innerHTML = state.sets.map((s, i) =>
    `<button class="tab ${activeTab === i ? 'active' : ''}" data-tab="${i}">${esc(s.name)}<small>${s.songs.filter(x => !x.skipped).length}/${s.songs.length}</small></button>`
  ).join('') + `<button class="tab ${activeTab === 4 ? 'active' : ''}" data-tab="4">All songs<small>${state.library.length}</small></button>`;

  $('#main').innerHTML = activeTab === 4 ? renderLibrary() : renderSet(state.sets[activeTab], activeTab);
  updateUndoBtn();
}

function songLinks(song) {
  return `<div class="links">
      <a class="lnk" href="${esc(ugUrl(song))}" target="_blank" rel="noopener">Chords</a>
      <a class="lnk yt" href="${esc(ytUrl(song))}" target="_blank" rel="noopener">YouTube</a>
    </div>`;
}

function renderSong(song, i, si) {
  const ops = isView ? '' : `<div class="ops">
      <button class="op ${song.skipped ? 'warn' : ''}" data-act="skip" data-i="${i}" title="Skip">${song.skipped ? '↺' : '✕'}</button>
      <button class="op" data-act="replace" data-i="${i}" title="Replace">⇄</button>
      <button class="op danger" data-act="remove" data-i="${i}" title="Remove">⌫</button>
      <button class="op" data-act="up" data-i="${i}" title="Up">↑</button>
      <button class="op" data-act="down" data-i="${i}" title="Down">↓</button>
      <button class="op" data-act="edit" data-i="${i}" title="Edit">✎</button>
    </div>`;
  return `<div class="song ${song.skipped ? 'skipped' : ''}">
      <div class="num">${i + 1}</div>
      <div class="body">
        <div class="t">${esc(song.title)}</div>
        <div class="k ${song.notes ? '' : 'empty'}">${song.notes ? esc(song.notes) : '—'}</div>
        ${songLinks(song)}
      </div>
      ${ops}
    </div>`;
}

function renderSet(set, si) {
  if (!set) return '';
  const rows = set.songs.map((s, i) => renderSong(s, i, si)).join('');
  return `<div class="setHead"><h2>${esc(set.name)}</h2><span class="n">${set.songs.length} songs · ${set.songs.filter(x => x.skipped).length} skipped</span></div>
    ${rows || '<div class="empty-note">No songs in this set. Pull some in from All songs.</div>'}
    ${isView ? '' : `<button class="addbtn" data-act="add" data-set="${si}">+ Add a song to ${esc(set.name)}</button>`}`;
}

function libRowsHtml() {
  const q = libQuery.trim().toLowerCase();
  const items = state.library.filter(s =>
    !q || (s.title || '').toLowerCase().includes(q) || (s.artist || '').toLowerCase().includes(q));
  if (!items.length) return `<div class="empty-note">${state.library.length ? 'Nothing matches “' + esc(libQuery) + '”.' : 'No songs left in the pool.'}</div>`;
  return items.map(song => {
    const realIdx = state.library.indexOf(song);
    return `<div class="song">
      <div class="body">
        <div class="t">${esc(song.title)}</div>
        <div class="k ${song.notes ? '' : 'empty'}">${song.notes ? esc(song.notes) : (song.artist ? esc(song.artist) : '—')}</div>
        ${song.notes && song.artist ? `<div class="art">${esc(song.artist)}</div>` : ''}
        ${songLinks(song)}
        ${song.from ? `<div class="art">pulled from ${esc(song.from)}</div>` : ''}
      </div>
      ${isView ? '' : `<div class="ops"><button class="op" data-act="libadd" data-i="${realIdx}" title="Put in a set">＋</button>
        <button class="op" data-act="libedit" data-i="${realIdx}" title="Edit">✎</button></div>`}
    </div>`;
  }).join('');
}

function renderLibrary() {
  return `<div class="setHead"><h2>All songs</h2><span class="n">${state.library.length} available</span></div>
    <input class="field search" id="libSearch" placeholder="Search ${state.library.length} songs…" value="${esc(libQuery)}" autocomplete="off">
    <div id="libRows">${libRowsHtml()}</div>`;
}

/* ---------- mutations ---------- */
function curSet() { return state.sets[activeTab]; }

function act(a, i, el) {
  const set = curSet();

  if (a === 'skip') {
    snapshot(); set.songs[i].skipped = !set.songs[i].skipped;
  } else if (a === 'remove') {
    snapshot();
    const [song] = set.songs.splice(i, 1);
    song.from = set.name; song.skipped = false;
    state.library.unshift(song);
    flash('Back in All songs');
  } else if (a === 'up' || a === 'down') {
    const j = a === 'up' ? i - 1 : i + 1;
    if (j < 0 || j >= set.songs.length) return;
    snapshot();
    [set.songs[i], set.songs[j]] = [set.songs[j], set.songs[i]];
  } else if (a === 'replace') { openReplace(i); return; }
  else if (a === 'edit') { openEdit(i); return; }
  else if (a === 'add') { openAdd(parseInt(el.dataset.set, 10)); return; }
  else if (a === 'libadd') { openPutBack(i); return; }
  else if (a === 'libedit') { openLibEdit(i); return; }

  save(); render();
}

/* ---------- sheets ---------- */
function openSheet(html) { $('#sheetCard').innerHTML = html; $('#sheet').classList.add('open'); }
function closeSheet() { $('#sheet').classList.remove('open'); }

function openReplace(i) {
  const set = curSet();
  const target = set.songs[i];
  const inSets = new Set(state.sets.flatMap(s => s.songs.map(x => x.title.toLowerCase())));
  const pool = state.library.filter(s => !inSets.has(s.title.toLowerCase()));
  openReplace.pool = pool;
  openReplace.index = i;
  openSheet(`<h3>Replace “${esc(target.title)}”</h3>
    <p class="sub">Lands in the same spot and brings its own key and notes. The current song drops back into All songs.</p>
    <input class="field search" id="pickSearch" placeholder="Search ${pool.length} songs…" autocomplete="off">
    <div id="pickRows">${pickRowsHtml('')}</div>`);
}

function pickRowsHtml(q) {
  const pool = openReplace.pool || [];
  const query = (q || '').trim().toLowerCase();
  const items = pool.filter(s => !query || (s.title || '').toLowerCase().includes(query) || (s.artist || '').toLowerCase().includes(query));
  if (!items.length) return '<div class="empty-note">Nothing matches.</div>';
  return items.map(s => {
    const idx = pool.indexOf(s);
    return `<button class="pick" data-pick="${idx}">
       <span><span class="t">${esc(s.title)}</span><span class="k">${s.notes ? esc(s.notes) : esc(s.artist || '—')}</span></span>
       <span class="tag">${s.from ? esc(s.from) : 'pool'}</span></button>`;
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
  closeSheet(); save(); render();
  flash('Swapped in ' + song.title);
}

function openEdit(i) {
  const song = curSet().songs[i];
  openSheet(`<h3>Edit song</h3>
    <label class="lbl">Title</label>
    <input class="field" id="fTitle" value="${esc(song.title)}" autocapitalize="words">
    <label class="lbl">Key / notes</label>
    <input class="field" id="fNotes" value="${esc(song.notes)}" placeholder="e.g. A • Bluegrass">
    <label class="lbl">Artist (for the chord / YouTube links)</label>
    <input class="field" id="fArtist" value="${esc(song.artist || '')}" placeholder="e.g. Toby Keith">
    <div class="row2"><button class="pick" data-do="saveEdit" style="justify-content:center">Save</button>
    <button class="pick" data-close style="justify-content:center">Cancel</button></div>`);
  openEdit.index = i;
}

function openLibEdit(i) {
  const song = state.library[i];
  openSheet(`<h3>Edit song</h3>
    <label class="lbl">Title</label>
    <input class="field" id="fTitle" value="${esc(song.title)}" autocapitalize="words">
    <label class="lbl">Key / notes</label>
    <input class="field" id="fNotes" value="${esc(song.notes)}" placeholder="e.g. A • Bluegrass">
    <label class="lbl">Artist (for the chord / YouTube links)</label>
    <input class="field" id="fArtist" value="${esc(song.artist || '')}" placeholder="e.g. Toby Keith">
    <div class="row2"><button class="pick" data-do="saveLibEdit" style="justify-content:center">Save</button>
    <button class="pick" data-close style="justify-content:center">Cancel</button></div>`);
  openLibEdit.index = i;
}

function openAdd(si) {
  openSheet(`<h3>Add a song</h3>
    <label class="lbl">Title</label>
    <input class="field" id="fTitle" placeholder="Song title" autocapitalize="words">
    <label class="lbl">Key / notes (optional)</label>
    <input class="field" id="fNotes" placeholder="e.g. G • NO CLICK">
    <label class="lbl">Artist (optional)</label>
    <input class="field" id="fArtist" placeholder="e.g. Alan Jackson">
    <div class="row2"><button class="pick" data-do="saveAdd" style="justify-content:center">Add to ${esc(state.sets[si].name)}</button>
    <button class="pick" data-close style="justify-content:center">Cancel</button></div>`);
  openAdd.setIndex = si;
}

function openPutBack(libIdx) {
  const song = state.library[libIdx];
  const rows = state.sets.map((s, i) => `<button class="pick" data-putset="${i}">
      <span><span class="t">${esc(s.name)}</span><span class="k">${s.songs.length} songs</span></span></button>`).join('');
  openSheet(`<h3>Add “${esc(song.title)}” to…</h3><p class="sub">Goes to the end of the set you pick.</p>${rows}`);
  openPutBack.idx = libIdx;
}

function doPutBack(setIdx) {
  const song = state.library[openPutBack.idx];
  if (!song) return;
  snapshot();
  state.library.splice(openPutBack.idx, 1);
  state.sets[setIdx].songs.push({ id: song.id, title: song.title, notes: song.notes || '', artist: song.artist || '', skipped: false });
  closeSheet(); save(); render();
  flash('Added to ' + state.sets[setIdx].name);
}

function openShare() {
  const base = location.origin + location.pathname;
  openSheet(`<h3>Share</h3>
    <p class="sub">The band link is read-only: no buttons, no editing. It follows your changes live.</p>
    <label class="lbl">Band (read-only)</label>
    <input class="field" id="fBand" value="${esc(base + '?v=1')}" readonly>
    <div class="row2">
      <button class="pick" data-do="copyBand" style="justify-content:center">Copy band link</button>
      <button class="pick" data-do="copyEdit" style="justify-content:center">Copy edit link</button>
    </div>
    <button class="pick" data-do="restore" style="justify-content:center;margin-top:10px;color:#e0674a">⟲ Restore the starter list</button>`);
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
    } else if (d === 'copyBand') { copyText(location.origin + location.pathname + '?v=1'); }
    else if (d === 'copyEdit') { copyText(location.origin + location.pathname); }
    else if (d === 'restore') {
      if (confirm('Put back the starter sets and the full song pool? This replaces your current list.')) {
        snapshot();
        state = seedState();
        state.ts = Date.now();
        closeSheet(); save(); render(); flash('Starter list restored');
      }
    }
    return;
  }

  if (e.target.closest('[data-close]') || e.target.classList.contains('scrim')) { closeSheet(); return; }
});

document.addEventListener('input', e => {
  if (e.target.id === 'libSearch') {
    libQuery = e.target.value;
    const rows = $('#libRows');
    if (rows) rows.innerHTML = libRowsHtml();
  } else if (e.target.id === 'pickSearch') {
    const rows = $('#pickRows');
    if (rows) rows.innerHTML = pickRowsHtml(e.target.value);
  }
});

$('#undoBtn').addEventListener('click', undo);
$('#shareBtn').addEventListener('click', openShare);
$('#libBtn').addEventListener('click', () => { activeTab = 4; render(); });
$('#addSetBtn').addEventListener('click', () => openAdd(activeTab === 4 ? 0 : activeTab));
$('#viewBtn').addEventListener('click', () => { location.href = location.pathname + '?v=1'; });

document.addEventListener('keydown', e => {
  if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); undo(); }
  if (e.key === 'Escape') closeSheet();
});

/* ---------- boot ---------- */
(async function boot() {
  if (isView) document.body.classList.add('viewonly');
  loadLocal();

  if (songCount(state) === 0) state = seedState();   // self-heal, never run on an empty list
  render();

  const remote = await pullRemote();
  if (remote && songCount(remote.state) > 0 && (remote.ts || 0) > (state.ts || 0)) {
    state = remote.state;
    render();
    flash('Synced');
  }

  if (isView) {
    setInterval(async () => {
      const r = await pullRemote();
      if (r && songCount(r.state) > 0 && (r.ts || 0) > (state.ts || 0)) { state = r.state; render(); }
    }, 15000);
  } else {
    updateUndoBtn();
    save();
  }
})();
