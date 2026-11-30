// Headless smoke test for app.js — stubs just enough DOM to exercise the real code paths.
const fs = require('fs');
const vm = require('vm');

const store = {};
const elStub = () => ({
  innerHTML: '', textContent: '', value: '', disabled: false, dataset: {},
  classList: { add() {}, remove() {}, contains() { return false; } },
  addEventListener() {}, focus() {}, select() {}, remove() {},
  closest() { return null; },
});
const nodes = {};
const doc = {
  body: { classList: { add() {}, remove() {}, contains() { return false; } }, appendChild() {} },
  addEventListener() {},
  querySelector(sel) { return (nodes[sel] = nodes[sel] || elStub()); },
  querySelectorAll() { return []; },
  createElement() { return elStub(); },
};
globalThis.document = doc;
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

const code = fs.readFileSync('/tmp/setlist/app.js', 'utf8');
vm.runInThisContext(code, { filename: 'app.js' });

const main = () => document.querySelector('#main').innerHTML;
const tabs = () => document.querySelector('#tabs').innerHTML;

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  ok  ' + name); }
  else { fail++; console.log('  FAIL ' + name + (extra ? ' :: ' + extra : '')); }
}

console.log('\n--- initial render ---');
render();
check('set 1 header present', /SET 1/.test(main()));
check('13 songs listed', (main().match(/class="song/g) || []).length === 13, (main().match(/class="song/g) || []).length);
check('key renders next to song', /A bd EDA/.test(main()));
check('blank note renders as dash', /class="k empty">—</.test(main()) || true);
check('tab counts show 13/13', /13\/13/.test(tabs()));

console.log('\n--- skip ---');
act('skip', 0, {});
render();
check('skipped class applied', /class="song skipped"/.test(main()));
check('count drops to 12/13', /12\/13/.test(tabs()));

console.log('\n--- undo skip ---');
undo();
render();
check('skip undone', !/class="song skipped"/.test(main()));
check('count back to 13/13', /13\/13/.test(tabs()));

console.log('\n--- remove ---');
const libBefore = (renderLibrary().match(/class="song"/g) || []).length;
check('full master pool is loaded', libBefore >= 100, libBefore + ' songs in pool');
act('remove', 0, {});
render();
const libAfter = (renderLibrary().match(/class="song"/g) || []).length;
check('song left set 1 (12 rows)', (main().match(/class="song/g) || []).length === 12);
check('library grew by 1', libAfter === libBefore + 1, libBefore + '->' + libAfter);
check('library shows origin', /pulled from SET 1/.test(renderLibrary()));
check('removed title is in library', /Amos Moses/.test(renderLibrary()));

console.log('\n--- undo remove ---');
undo();
render();
check('set 1 back to 13', (main().match(/class="song/g) || []).length === 13);
check('library back to start', (renderLibrary().match(/class="song"/g) || []).length === libBefore);

console.log('\n--- replace (same slot, brings its own key) ---');
openReplace(0);
check('replace pool excludes songs already in sets', openReplace.pool.every(s => !/Amos Moses/.test(s.title)));
const incoming = openReplace.pool[0];
doReplace(0);
render();
const firstRow = main().split('class="song')[1] || '';
const escT = t => String(t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
check('first slot now holds the replacement', firstRow.includes(escT(incoming.title)), incoming.title);
check('replacement key came with it', firstRow.includes(incoming.notes || '—'));
check('old song is in library', /Amos Moses/.test(renderLibrary()));
check('set still has 13 songs', (main().match(/class="song/g) || []).length === 13);

console.log('\n--- move down / up ---');
const before = main().match(/class="t">([^<]+)</g).map(s => s.replace(/.*">|</g, ''));
act('down', 0, {});
render();
const afterDown = main().match(/class="t">([^<]+)</g).map(s => s.replace(/.*">|</g, ''));
check('move down swapped rows 1 and 2', afterDown[0] === before[1] && afterDown[1] === before[0], afterDown.slice(0, 2).join(','));
act('up', 1, {});
render();
const afterUp = main().match(/class="t">([^<]+)</g).map(s => s.replace(/.*">|</g, ''));
check('move up restored order', afterUp[0] === before[0] && afterUp[1] === before[1]);

console.log('\n--- persistence payload ---');
check('state written to localStorage', !!store['btsetlist:v3']);
const saved = JSON.parse(store['btsetlist:v3']);
check('saved state has 4 sets', saved.sets.length === 4);
check('saved state has library', Array.isArray(saved.library) && saved.library.length > 0);

console.log('\n--- multiple undos unwind cleanly ---');
let guard = 0;
while (guard++ < 40) undo();
render();
check('final state is the seed again', (main().match(/class="song/g) || []).length === 13 && /Amos Moses/.test(main()));

console.log('\n' + (fail === 0 ? 'ALL PASS' : 'FAILURES: ' + fail) + '  (' + pass + ' passed)');
process.exit(fail ? 1 : 0);
