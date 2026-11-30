/* Setlist — Benny Thomas Band
   Vanilla JS, no build step, no dependencies.
   State: localStorage (instant) + ntfy.sh topic (live sync to the band's read-only view). */

const TOPIC = 'btband-setlist-7c4a91e2';
const LS_KEY = 'btsetlist:v2';
const APP = 'btsetlist';

/* ---------- seed (from Benny, 2026-11-30) ---------- */
const SEED = {
  sets: [
    ['SET 1', [
      ['Amos Moses', 'A bd EDA'],
      ['Redneck Woman', 'F#'],
      ['Small Town', 'b C G F C. CHRS FC'],
      ['Some Girls Do', 'D - AGD GAGA'],
      ['Third Rate Romance', 'A E. CHRS'],
      ["Drinkin' Problem", 'B'],
      ['Rocky Top', 'G • Bluegrass'],
      ['Brokenheartsville', 'A# capo on G'],
      ['Jackson', 'C'],
      ['Sold', 'A'],
      ['Over and Over', 'Mix V1'],
      ["Mama's Broken Heart", 'E'],
      ['Red Necks Do', 'Final mix'],
    ]],
    ['SET 2', [
      ['Everything I Love', ''],
      ['Stop This Song', ''],
      ['Big Green Tractor', 'EBC#A CHRS'],
      ["Daddy's at the Bar", ''],
      ['Copperhead Road', ''],
      ['Cherry Bomb', 'GA ebac'],
      ['Achy Breaky Heart', 'A E A'],
      ['Watermelon Crawl', 'G • NO CLICK'],
      ['Any Man of Mine', 'G DG - • Two-step'],
      ["Boys 'Round Here", 'A D'],
      ['Tennessee Whiskey', 'A'],
      ["Should've Been a Cowboy", 'GDCD'],
      ['Cowboy', ''],
    ]],
    ['SET 3', [
      ['Country Girl (Shake It for Me)', ''],
      ['I Wanna Go Fast', ''],
      ['Whole Damn Town', 'a e b. A e B c#.'],
      ['Be My Baby Tonight', ''],
      ['Boot Scootin\u2019 Boogie', 'E'],
      ['Neon Moon', 'A • Cowboy cha-cha'],
      ['Fancy Like', 'f#'],
      ['Rich', 'E'],
      ['The Joker', ''],
      ['Honky Tonk Women', 'G'],
      ['Dirt on My Boots', 'DCG • Into Sweet Home Alabama'],
      ['Sweet Home Alabama', 'D'],
      ['Save a Horse (Ride a Cowboy)', '\u201cbla\u201d (cut off in original)'],
    ]],
    ['SET 4', [
      ['Tequila Does', ''],
      ['That Summer', 'A F#D E E DA DE'],
      ['Nothing On but the Radio', 'E A'],
      ['Chicken Fried', 'G version'],
      ['The Rodeo Song', 'E A B • Dirty'],
      ['Born on the Bayou', 'CCR medley'],
      ['A Boy Named Sue', 'Live'],
      ['Before He Cheats', 'f# • Slow two-step'],
      ['Feathered Indians', 'capo a'],
      ['Good Luck With That', 'Final mix'],
      ['Country Squire', ''],
      ["Lovin' on You", 'E. A'],
      ['Chattahoochee', 'C'],
      ["D'yer Mak'er", 'B G# E F# --G# G#'],
      ['Friends in Low Places', 'Last song of set'],
      ['Wildflowers and Wild Horses', ''],
    ]],
  ],
  library: [
    ["Don't Even Know Your Name", 'E'],
    ['Surfin\u2019 U.S.A.', ''],
    ['I Saw Her Standing There', ''],
    ['Brown Eyed Girl', ''],
    ['Margaritaville', 'D'],
    ['Springsteen', ''],
    ['Every Girl', 'G'],
    ['Bottoms Up', ''],
    ['Down on the Farm', ''],
    ["Ain't Goin' Down ('Til the Sun Comes Up)", ''],
    ['Universal Sound', ''],
    ['Kiss Me in the Dark', ''],
    ['Dance Her Home', ''],
    ['American Saturday Night', ''],
    ['Small Town Saturday Night', ''],
  ],
};

/* ---------- utils ---------- */
const uid = () => Math.random().toString(36).slice(2, 10);
const songCount = st => (st && st.sets ? st.sets.reduce((n, x) => n + ((x.songs || []).length), 0) : 0);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = sel => document.querySelector(sel);
const isView = new URLSearchParams(location.search).get('v') === '1';

function seedState() {
  return {
    ts: 0,
    sets: SEED.sets.map(([name, songs]) => ({
      id: uid(), name,
      songs: songs.map(([title, notes]) => ({ id: uid(), title, notes, skipped: false })),
    })),
    library: SEED.library.map(([title, notes]) => ({ id: uid(), title, notes, from: '' })),
  };
}

/* ---------- state ---------- */
let state = seedState();
let history = [];          // undo snapshots
let activeTab = 0;         // 0..3 = sets, 4 = library
let dirty = false;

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
  if (songCount(state) === 0) return;   // never broadcast an empty setlist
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
  try {
    const r = await fetch('https://ntfy.sh/' + TOPIC + '/json?poll=1&since=all', { cache: 'no-store' });
    if (!r.ok) return null;
    const txt = await r.text();
    let best = null;
    txt.split('\n').forEach(line => {
      if (!line.trim()) return;
      try {
        const m = JSON.parse(line);
        if (m.event !== 'message' || !m.message) return;
        const d = JSON.parse(m.message);
        if (d && d.app === APP && d.state && d.state.sets) {
          if (!best || (d.ts || 0) > (best.ts || 0)) best = d;
        }
      } catch (e) { /* ignore foreign messages */ }
    });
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

/* ---------- toast ---------- */
let toastTimer = null;
function flash(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 1400);
}

/* ---------- render ---------- */
function render() {
  const tabs = $('#tabs');
  tabs.innerHTML = state.sets.map((s, i) =>
    `<button class="tab ${activeTab === i ? 'active' : ''}" data-tab="${i}">${esc(s.name)}<small>${s.songs.filter(x => !x.skipped).length}/${s.songs.length}</small></button>`
  ).join('') + `<button class="tab ${activeTab === 4 ? 'active' : ''}" data-tab="4">Library<small>${state.library.length}</small></button>`;

  const main = $('#main');
  main.innerHTML = activeTab === 4 ? renderLibrary() : renderSet(state.sets[activeTab], activeTab);
  updateUndoBtn();
}

function renderSet(set, si) {
  if (!set) return '';
  const rows = set.songs.map((song, i) => {
    const ops = isView ? '' : `
      <div class="ops">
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
      </div>
      ${ops}
    </div>`;
  }).join('');

  return `<div class="setHead"><h2>${esc(set.name)}</h2><span class="n">${set.songs.length} songs</span></div>
    ${rows || '<div class="empty-note">No songs in this set.</div>'}
    ${isView ? '' : `<button class="addbtn" data-act="add" data-set="${si}">+ Add song to ${esc(set.name)}</button>`}`;
}

function renderLibrary() {
  const rows = state.library.map((song, i) => `
    <div class="song">
      <div class="body">
        <div class="t">${esc(song.title)}</div>
        <div class="k ${song.notes ? '' : 'empty'}">${song.notes ? esc(song.notes) : '—'}</div>
        ${song.from ? `<span class="libtag">out of ${esc(song.from)}</span>` : '<span class="libtag">replacement</span>'}
      </div>
      ${isView ? '' : `<div class="ops"><button class="op" data-act="libadd" data-i="${i}" title="Put back">＋</button></div>`}
    </div>`).join('');
  return `<div class="setHead"><h2>Song library</h2><span class="n">${state.library.length} available</span></div>
    <div class="empty-note" style="padding:0 6px 10px">Everything you removed or swapped out lives here. Tap ＋ to put one back.</div>
    ${rows || '<div class="empty-note">Library is empty.</div>'}`;
}

/* ---------- mutations ---------- */
function curSet() { return state.sets[activeTab]; }

function act(a, i, el) {
  const set = curSet();

  if (a === 'skip') {
    snapshot();
    set.songs[i].skipped = !set.songs[i].skipped;
  } else if (a === 'remove') {
    snapshot();
    const [song] = set.songs.splice(i, 1);
    song.from = set.name;
    state.library.unshift(song);
    flash('Moved to library');
  } else if (a === 'up' || a === 'down') {
    const j = a === 'up' ? i - 1 : i + 1;
    if (j < 0 || j >= set.songs.length) return;
    snapshot();
    [set.songs[i], set.songs[j]] = [set.songs[j], set.songs[i]];
  } else if (a === 'replace') {
    openReplace(i);
    return;
  } else if (a === 'edit') {
    openEdit(i);
    return;
  } else if (a === 'add') {
    openAdd(parseInt(el.dataset.set, 10));
    return;
  } else if (a === 'libadd') {
    openPutBack(i);
    return;
  }
  save(); render();
}

/* ---------- sheets ---------- */
function openSheet(html) {
  $('#sheetCard').innerHTML = html;
  $('#sheet').classList.add('open');
}
function closeSheet() { $('#sheet').classList.remove('open'); }

function openReplace(i) {
  const set = curSet();
  const target = set.songs[i];
  const inSets = new Set(state.sets.flatMap(s => s.songs.map(x => x.title.toLowerCase())));
  const pool = state.library.filter(s => !inSets.has(s.title.toLowerCase()));
  const rows = pool.map((s, idx) =>
    `<button class="pick" data-pick="${idx}">
       <span><span class="t">${esc(s.title)}</span><span class="k">${s.notes ? esc(s.notes) : '—'}</span></span>
       <span class="tag">${s.from ? esc(s.from) : 'replacement'}</span>
     </button>`).join('');
  openSheet(`<h3>Replace “${esc(target.title)}”</h3>
    <p class="sub">Picks go in the same spot and bring their own key/notes. The current song drops into the library.</p>
    ${rows || '<div class="empty-note">Nothing available — everything is already in a set.</div>'}`);
  openReplace.pool = pool;
  openReplace.index = i;
}

function doReplace(pickIdx) {
  const pool = openReplace.pool;
  const i = openReplace.index;
  const song = pool[pickIdx];
  if (!song) return;
  snapshot();
  const set = curSet();
  const old = set.songs[i];
  old.from = set.name;
  state.library = state.library.filter(x => x.id !== song.id);
  state.library.unshift(old);
  set.songs[i] = { id: song.id, title: song.title, notes: song.notes, skipped: false };
  closeSheet(); save(); render();
  flash(`Swapped in ${song.title}`);
}

function openEdit(i) {
  const song = curSet().songs[i];
  openSheet(`<h3>Edit song</h3>
    <label class="lbl">Title</label>
    <input class="field" id="fTitle" value="${esc(song.title)}" autocapitalize="words">
    <label class="lbl">Key / notes</label>
    <input class="field" id="fNotes" value="${esc(song.notes)}" placeholder="e.g. A • Bluegrass">
    <div class="row2"><button class="pick" data-do="saveEdit" style="justify-content:center">Save</button>
    <button class="pick" data-close style="justify-content:center">Cancel</button></div>`);
  setTimeout(() => $('#fTitle') && $('#fTitle').focus(), 60);
  openEdit.index = i;
}

function openAdd(si) {
  openSheet(`<h3>Add a song</h3>
    <label class="lbl">Title</label>
    <input class="field" id="fTitle" placeholder="Song title" autocapitalize="words">
    <label class="lbl">Key / notes (optional)</label>
    <input class="field" id="fNotes" placeholder="e.g. G • NO CLICK">
    <div class="row2"><button class="pick" data-do="saveAdd" style="justify-content:center">Add to ${esc(state.sets[si].name)}</button>
    <button class="pick" data-close style="justify-content:center">Cancel</button></div>`);
  setTimeout(() => $('#fTitle') && $('#fTitle').focus(), 60);
  openAdd.setIndex = si;
}

function openPutBack(libIdx) {
  const song = state.library[libIdx];
  const rows = state.sets.map((s, i) => `<button class="pick" data-putset="${i}">
      <span><span class="t">${esc(s.name)}</span><span class="k">${s.songs.length} songs</span></span></button>`).join('');
  openSheet(`<h3>Put “${esc(song.title)}” back</h3><p class="sub">It gets added to the end of the set you pick.</p>${rows}`);
  openPutBack.idx = libIdx;
}

function doPutBack(setIdx) {
  const idx = openPutBack.idx;
  const song = state.library[idx];
  if (!song) return;
  snapshot();
  state.library.splice(idx, 1);
  state.sets[setIdx].songs.push({ id: song.id, title: song.title, notes: song.notes, skipped: false });
  closeSheet(); save(); render();
  flash(`Back in ${state.sets[setIdx].name}`);
}

function openShare() {
  const base = location.origin + location.pathname;
  const band = base + '?v=1';
  openSheet(`<h3>Share</h3>
    <p class="sub">Band link is read-only — no buttons, no editing. It updates live whenever you change the list here.</p>
    <label class="lbl">Band (read-only)</label>
    <input class="field" id="fBand" value="${esc(band)}" readonly>
    <div class="row2">
      <button class="pick" data-do="copyBand" style="justify-content:center">Copy band link</button>
      <button class="pick" data-do="copyEdit" style="justify-content:center">Copy edit link</button>
    </div>
    <button class="pick" data-do="restore" style="justify-content:center;margin-top:10px;color:#e0674a">⟲ Restore the original setlist</button>`);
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
    if (d === 'saveEdit') {
      const t = $('#fTitle').value.trim();
      const n = $('#fNotes').value.trim();
      if (!t) { flash('Title required'); return; }
      snapshot();
      const song = curSet().songs[openEdit.index];
      song.title = t; song.notes = n;
      closeSheet(); save(); render(); flash('Saved');
    } else if (d === 'saveAdd') {
      const t = $('#fTitle').value.trim();
      const n = $('#fNotes').value.trim();
      if (!t) { flash('Title required'); return; }
      snapshot();
      state.sets[openAdd.setIndex].songs.push({ id: uid(), title: t, notes: n, skipped: false });
      closeSheet(); save(); render(); flash('Added');
    } else if (d === 'copyBand') { copyText(location.origin + location.pathname + '?v=1'); }
    else if (d === 'copyEdit') { copyText(location.origin + location.pathname); }
    else if (d === 'restore') {
      if (confirm('Put back the original four sets and replacement list? Your current list will be replaced.')) {
        snapshot();
        state = seedState();
        state.ts = Date.now();
        closeSheet(); save(); render(); flash('Original setlist restored');
      }
    }
    return;
  }

  if (e.target.closest('[data-close]') || e.target.classList.contains('scrim')) { closeSheet(); return; }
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

  // self-heal: an empty local state is never legitimate — put the seed back
  if (songCount(state) === 0) state = seedState();
  render();

  const remote = await pullRemote();
  // only ever adopt a remote list that actually has songs in it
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
    save();   // persist whatever we ended up with (seed or synced) and publish it
  }
})();
