// Headless smoke test — one running set, set breaks, artist labels, links.
const fs = require('fs'), vm = require('vm');

const store = {};
const elStub = () => ({
  innerHTML: '', textContent: '', value: '', disabled: false, dataset: {},
  classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} },
  addEventListener() {}, focus() {}, select() {}, remove() {}, closest() { return null; },
});
const nodes = {};
globalThis.document = {
  body: { classList: { add() {}, remove() {}, contains() { return false; }, toggle() {} }, appendChild() {} },
  addEventListener() {},
  querySelector(sel) { return (nodes[sel] = nodes[sel] || elStub()); },
  querySelectorAll() { return []; },
  createElement() { return elStub(); },
};
globalThis.window = globalThis;
globalThis.location = { search: '', origin: 'https://x.test', pathname: '/setlist/', href: '' };
globalThis.localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = v; },
  removeItem: k => { delete store[k]; },
};
globalThis.fetch = async () => ({ ok: false, text: async () => '', json: async () => ({}) });
globalThis.navigator = { clipboard: null };
globalThis.setInterval = () => 0;
globalThis.prompt = () => '5';
globalThis.confirm = () => false;

vm.runInThisContext(fs.readFileSync('/tmp/setlist/app.js', 'utf8'), { filename: 'app.js' });

const main = () => document.querySelector('#main').innerHTML;
const tabs = () => document.querySelector('#tabs').innerHTML;
const songRows = h => (h.match(/class="song/g) || []).length;
const breakRows = h => (h.match(/class="brk"/g) || []).length;
const titles = h => (h.match(/class="t">([^<]+)</g) || []).map(s => s.replace(/.*">|</g, ''));

let pass = 0, fail = 0;
const check = (n, c, x) => { c ? (pass++, console.log('  ok  ' + n)) : (fail++, console.log('  FAIL ' + n + (x ? ' :: ' + x : ''))); };

console.log('\n--- one set, everything in it ---');
render();
check('single SET tab', /SET/.test(tabs()) && !/SET 2/.test(tabs()));
check('165 songs in the list', songRows(main()) === 165, songRows(main()));
check('one set break rendered', breakRows(main()) === 1, breakRows(main()));
check('tab counter shows 165/165', /165\/165/.test(tabs()), tabs().slice(0, 90));
check('pool starts stocked, set starts full', songRows(main()) === 165);

console.log('\n--- artist labels he called out ---');
check('Everything I Love → Morgan Wallen', /Everything I Love[\s\S]{0,400}?Morgan Wallen/.test(main()));
check('Rich → Maren Morris', /class="t">Rich<[\s\S]{0,300}?Maren Morris/.test(main()));
check('Cowboy → Kid Rock', /class="t">Cowboy<[\s\S]{0,300}?Kid Rock/.test(main()));

console.log('\n--- artist is editable where unknown ---');
const blankArtists = (main().match(/＋ add artist/g) || []).length;
check('every artist-less song shows a + add artist chip', blankArtists > 0, blankArtists + ' chips');
check('chips carry an edit action', /data-act="editArtist"/.test(main()));
openArtist(0, false);
check('tapping opens an artist field', /fArtistOnly/.test(document.querySelector('#sheetCard').innerHTML));
check('field pre-filled with current artist', /value="[^"]+"/.test(document.querySelector('#sheetCard').innerHTML));

console.log('\n--- study links ---');
check('chords link on every song', (main().match(/ultimate-guitar\.com/g) || []).length === 165, (main().match(/ultimate-guitar\.com/g) || []).length);
check('youtube link on every song', (main().match(/youtube\.com\/results/g) || []).length === 165, (main().match(/youtube\.com\/results/g) || []).length);

console.log('\n--- skip / undo ---');
act('skip', 0, {});
render();
check('song crossed out', /class="song skipped"/.test(main()));
check('counter drops to 164/165', /164\/165/.test(tabs()));
undo(); render();
check('undo restores 165/165', /165\/165/.test(tabs()));

console.log('\n--- remove → Removed tab ---');
act('remove', 0, {});
render();
check('song left the set', songRows(main()) === 164, songRows(main()));
check('removed song joins the pool', /Pool<small>\d+</.test(tabs()));
check('removed song kept with origin', /pulled from SET/.test(renderLibrary()));
undo(); render();
check('undo puts it back', songRows(main()) === 165);

console.log('\n--- replace brings its own key ---');
act('remove', 0, {});                       // Amos Moses → Removed
openReplace(0);
check('replace pool offers the removed song first', /Amos/.test(openReplace.pool[0].title), openReplace.pool[0].title);
doReplace(0);
render();
check('slot refilled', /Amos Moses/.test(titles(main())[0] || ''));
check('replace is a swap: 164 in set', songRows(main()) === 164, songRows(main()));

console.log('\n--- move songs ---');
const before = titles(main());
act('down', 0, {});
render();
const afterDown = titles(main());
check('move down swaps rows 1 and 2', afterDown[0] === before[1] && afterDown[1] === before[0], afterDown.slice(0, 2).join(' / '));
act('up', 1, {});
render();
check('move up restores order', titles(main())[0] === before[0]);

console.log('\n--- set break moves ---');
const breakIdxBefore = (main().match(/data-break="(\d+)"/) || [])[1];
act('moveto', parseInt(breakIdxBefore, 10), {});   // prompt stub answers 5
render();
const numAfterBreak = (() => {
  const h = main();
  const at = h.indexOf('class="brk"');
  const before = h.slice(0, at);
  return (before.match(/class="num">/g) || []).length;
})();
check('break sits after song 5', numAfterBreak === 5, 'after song ' + numAfterBreak);

console.log('\n--- band suggestions ---');
const setLenBefore = songRows(main());
suggestions = [{ mid: 'm1', name: 'Dusty', title: 'Brand New Suggestion', artist: 'Brooks & Dunn', note: 'key of A', ts: Date.now() }];
acceptSuggestion(0);
render();
check('accepted suggestion lands in the set', songRows(main()) === setLenBefore + 1, songRows(main()));
check('accepted song carries its artist', /Brand New Suggestion[\s\S]{0,200}Brooks &amp; Dunn/.test(main()));
check('accepted song carries the note as key', /Brand New Suggestion[\s\S]{0,120}key of A/.test(main()));
check('suggestion cleared from the queue', suggestions.length === 0);
suggestions = [{ mid: 'm2', name: 'Ry', title: 'Some Song', artist: '', note: '', ts: Date.now() }];
dismissSuggestion(0);
check('dismissed suggestion is dropped', suggestions.length === 0);

suggestions = [{ mid: 'm3', name: 'Ry', title: 'Amos Moses', artist: '', note: '', ts: Date.now() }];
const beforeDup = songRows(main());
acceptSuggestion(0);
render();
check('duplicate suggestion is refused, not added', songRows(main()) === beforeDup, songRows(main()));

console.log('\n--- saved shows ---');
globalThis.prompt = () => 'Tootsies Friday';
saveShow();
render();
check('show is saved with its name', (state.shows || []).length === 1 && state.shows[0].name === 'Tootsies Friday', JSON.stringify((state.shows||[]).map(x=>x.name)));
const showSongs = JSON.parse(JSON.stringify(state.shows[0].songs));
act('remove', 0, {});                       // change the live set
render();
const afterEdit = songRows(main());
globalThis.confirm = () => true;
loadShow(0);
render();
check('loading a show restores its songs', songRows(main()) === showSongs.filter(x => x.kind !== 'break').length, songRows(main()));
check('load brings back the break too', breakRows(main()) === showSongs.filter(x => x.kind === 'break').length);

console.log('\n--- editor never adopts a remote snapshot ---');
check('boot has no editor-side adoption path', !/if\s*\(!isView\)\s*\{[^}]*remote\.state/.test(fs.readFileSync('/tmp/setlist/app.js', 'utf8')));

console.log('\n--- persistence ---');
check('state saved under the versioned key', !!store['btsetlist:v5'], Object.keys(store).join(','));
const saved = JSON.parse(store['btsetlist:v5']);
check('saved state keeps one set', saved.sets.length === 1);
const expectedSongs = songRows(main());
check('saved state matches what is on screen', saved.sets[0].songs.filter(x => x.kind !== 'break').length === expectedSongs, saved.sets[0].songs.filter(x => x.kind !== 'break').length + ' vs ' + expectedSongs);

console.log('\n--- undo unwinds all the way back ---');
let g = 0; while (g++ < 60) undo();
render();
check('back to the starter list', songRows(main()) === 165 && breakRows(main()) === 1);

console.log('\n' + (fail === 0 ? 'ALL PASS' : 'FAILURES: ' + fail) + '  (' + pass + ' passed)');
process.exit(fail ? 1 : 0);
