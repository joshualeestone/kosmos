'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#7365: a project room draws its newest page (PJ_WIN_PAGE rows) and the earlier pages the reader scrolls back
 * to, instead of fetching and rebuilding the whole room every 5 s (a 5,500-post room froze the page for about 2 s of
 * every poll). The page's own loadRoom, pjWinEarlier, pjWinRead, pjWinMerge and pjWinReset run here against a fake room
 * that pages exactly as GET /api/project/:id/room?n=&cursor= does (#7032: the last n rows before the cursor, each row
 * carrying its `key`, plus olderCount and olderCursor).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { scriptOf, liftAll, liftConst } = require('./test-support/page');

const SCRIPT = scriptOf(fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8'));
const SRC = [
  liftConst(SCRIPT, 'PJ_WIN_PAGE'),
  liftConst(SCRIPT, 'PJ_WIN_HOLD_MAX'),
  liftConst(SCRIPT, 'PJ_WIN'),
  liftConst(SCRIPT, 'THREAD_BOTTOM_SLACK'),
  liftConst(SCRIPT, 'PJ_WIN_NEAR_TOP'),
  liftConst(SCRIPT, 'PJ_WIN_SELF_READS'),
  liftAll(SCRIPT, ['threadAtBottom', 'pjWinReset', 'pjWinOlderLine', 'pjWinMerge', 'pjWinNoteReactions', 'pjWinRead', 'pjWinEarlier', 'pjWinNearTop', 'pjWinLetGoOfEarlier', 'loadRoom']),
].join('\n');

/* A room of `n` posts, one second apart (so every key is "<at>|0"), paged as the server pages it. */
function fakeRoom(n) {
  const rows = [];
  let made = 0;   // its own count: after a remove, rows.length would hand out an id and a time twice
  const add = () => { made += 1; const at = new Date(Date.UTC(2024, 0, 1) + made * 1000).toISOString(); rows.push({ kind: 'post', id: 'p' + made, text: 'post ' + made, at }); };
  for (let i = 0; i < n; i++) add();
  const calls = [];
  const fetch = async (url) => {
    calls.push(url);
    const u = new URL(url, 'http://board.invalid');
    const nq = u.searchParams.get('n');
    const keyed = rows.map((r) => ({ ...r, key: r.at + '|0' }));
    if (nq === null) return { ok: true, json: async () => ({ ok: true, rows: rows.map((r) => ({ ...r })), unanswered: {} }) };
    let pool = keyed;
    const cursor = u.searchParams.get('cursor');
    if (cursor) {
      const at = keyed.findIndex((r) => r.key === cursor);
      if (at < 0) return { ok: false, json: async () => ({ error: 'no such place' }) };
      pool = keyed.slice(0, at);
    }
    const page = pool.slice(-Number(nq));
    const olderCount = pool.length - page.length;
    return { ok: true, json: async () => ({ ok: true, rows: page, unanswered: {}, olderCount, olderCursor: olderCount > 0 ? page[0].key : null }) };
  };
  const remove = (id) => { const i = rows.findIndex((r) => r.id === id); if (i >= 0) rows.splice(i, 1); };
  return { rows, add, remove, calls, fetch };
}

function harness(room, project = 'proj', extra = {}) {
  // On the floor unless a test scrolls it up (the live position loadRoom measures before anchoring a gap).
  const box = { __lastBody: undefined, clientHeight: 500, scrollHeight: 10000, scrollTop: 9500 };
  const msg = { textContent: '' };   // #pj-room-msg
  const painted = [];
  const anchors = { taken: 0, restored: 0 };
  const ctx = {
    console, URL, Number, String, Array, Object, Set, Map, JSON, encodeURIComponent, Error,
    fetch: (u) => room.fetch(u),
    document: { getElementById: (id) => (id === 'pj-room' ? box : id === 'pj-room-msg' ? msg : null) },
    pjById: (id) => ({ id }),
    paintRoom: (body) => { painted.push(body); box.__lastBody = body; },
    threadAnchor: () => { anchors.taken += 1; return { mid: 'x' }; },
    restoreThreadAnchor: () => { anchors.restored += 1; return true; },
    convPause: () => {},
    ...extra,
  };
  vm.createContext(ctx);
  vm.runInContext('var PJ_CURRENT = ' + JSON.stringify(project) + '; var PJ_ROOM_GEN = 0; var PJ_ROOM_QUERY = "";\n' + SRC
    + '\nthis.api = { loadRoom, pjWinEarlier, pjWinMerge, pjWinReset, pjWinNoteReactions, pjWinLetGoOfEarlier, PJ_WIN, set query(q) { PJ_ROOM_QUERY = q; }, set current(p) { PJ_CURRENT = p; } };', ctx);
  return { api: ctx.api, box, painted, anchors, msg };
}
const ids = (body) => JSON.parse(JSON.stringify(body.rows.map((r) => r.id)));   // out of the vm realm
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => 'p' + (a + i));

test('#7365: a poll reads only the newest page, and paints it', async () => {
  const room = fakeRoom(1000);
  const h = harness(room);
  await h.api.loadRoom();
  // kosmos#7365 slice 3: and of the live part only (archive=0), as every window read is.
  assert.match(room.calls[0], /\/room\?n=200&archive=0$/, 'the poll asks for the newest page of the live room, not the whole room');
  assert.deepEqual(ids(h.painted.at(-1)), range(801, 1000));
  assert.equal(h.api.PJ_WIN.olderCount, 800);
});

test('#7365: scrolling back reads each earlier page by cursor, anchors the reader, and reaches the first post with nothing twice', async () => {
  const room = fakeRoom(1000);
  const h = harness(room);
  await h.api.loadRoom();
  for (let k = 0; k < 10 && h.api.PJ_WIN.olderCount > 0; k++) await h.api.pjWinEarlier(true);
  const last = h.painted.at(-1);
  assert.deepEqual(ids(last), range(1, 1000), 'every post, in order, once');
  assert.ok(room.calls.slice(1).every((u) => /\?n=200&archive=0&cursor=/.test(u)), 'earlier pages are read by cursor');
  assert.equal(h.anchors.taken, 4, 'one anchor per earlier page');
  assert.equal(h.anchors.restored, 4);
  const before = room.calls.length;
  await h.api.pjWinEarlier(true);
  assert.equal(room.calls.length, before, 'at the first post, reaching the top asks for nothing more');
});

test('#7365: a poll after scrolling back keeps the earlier pages, and reads a gap of new rows so nothing falls between', async () => {
  const room = fakeRoom(1000);
  const h = harness(room);
  await h.api.loadRoom();
  await h.api.pjWinEarlier(true);   // posts 601 to 1000 held
  h.box.scrollTop = 1000;   // the reader is scrolled up, reading
  for (let i = 0; i < 50; i++) room.add();   // 50 new posts: the newest page now starts at 851, a gap of 801 to 850
  await h.api.loadRoom();
  assert.deepEqual(ids(h.painted.at(-1)), range(601, 1050), 'the earlier pages, the gap and the newest page, contiguous');
  assert.ok(room.calls.some((u) => /\?n=51&archive=0&cursor=/.test(u)), 'the gap is read by the newest page\'s cursor');
  assert.equal(h.anchors.restored, 2, 'the scrolled-up reader is anchored when the gap lands above them');
  // CONTROL: with no new rows, a poll reads one page and adds nothing.
  const n = room.calls.length;
  await h.api.loadRoom();
  assert.equal(room.calls.length, n + 1);
  assert.deepEqual(ids(h.painted.at(-1)), range(601, 1050));
});

test('#7365: more new rows than a page between polls drops the earlier pages rather than leave a hole', async () => {
  const room = fakeRoom(1000);
  const h = harness(room);
  await h.api.loadRoom();
  await h.api.pjWinEarlier(true);
  for (let i = 0; i < 450; i++) room.add();
  await h.api.loadRoom();
  assert.deepEqual(ids(h.painted.at(-1)), range(1251, 1450), 'only the newest page: no rows missing between pages');
  assert.equal(h.api.PJ_WIN.older.length, 0);
});

test('#7365: a search reads the whole room, so it finds every message; another project starts the window again', async () => {
  const room = fakeRoom(1000);
  const h = harness(room);
  await h.api.loadRoom();
  await h.api.pjWinEarlier(true);
  h.api.query = 'post 7';
  await h.api.loadRoom();
  assert.match(room.calls.at(-1), /\/room$/, 'a search reads the room whole');
  assert.equal(h.painted.at(-1).rows.length, 1000);
  const n = room.calls.length;
  await h.api.pjWinEarlier(true);
  assert.equal(room.calls.length, n, 'no earlier page is read while searching');
  h.api.query = '';
  h.api.current = 'other';
  await h.api.loadRoom();
  assert.equal(h.api.PJ_WIN.pid, 'other');
  assert.equal(h.api.PJ_WIN.older.length, 0, 'the last project\'s earlier pages are not carried over');
  assert.deepEqual(ids(h.painted.at(-1)), range(801, 1000));
});

test('#7365: pjWinMerge keeps a row on both reads once, from the newer read, in order', () => {
  const { api } = harness(fakeRoom(1));
  const merged = api.pjWinMerge([{ key: 'a', v: 1 }, { key: 'b', v: 1 }], [{ key: 'b', v: 2 }, { key: 'c', v: 2 }]);
  assert.deepEqual(JSON.parse(JSON.stringify(merged)), [{ key: 'a', v: 1 }, { key: 'b', v: 2 }, { key: 'c', v: 2 }]);
});

test('#7365 review 1: a poll landing while the first earlier page is in flight loses no row', async () => {
  const room = fakeRoom(1000);
  const h = harness(room);
  await h.api.loadRoom();   // newest 801 to 1000
  h.box.scrollTop = 1000;   // the reader has scrolled back (off the newest row)
  let release; const gate = new Promise((r) => { release = r; });
  const real = room.fetch;
  room.fetch = async (u) => { if (/cursor=/.test(u)) { const resp = await real(u); await gate; return resp; } return real(u); };
  const earlier = h.api.pjWinEarlier(true);   // asks for 601 to 800, held back
  for (let i = 0; i < 30; i++) room.add();   // 30 new posts: the newest page is now 831 to 1030
  await h.api.loadRoom();   // the poll answers first
  release(); await earlier;
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));   // the read pjWinEarlier starts when the page moved
  assert.deepEqual(ids(h.painted.at(-1)), range(601, 1030), 'every row from the first earlier page to the newest, none lost');
});

test('#7365 review 1: a failed earlier read is said once and not asked again until Try again', async () => {
  const room = fakeRoom(1000);
  const h = harness(room);
  await h.api.loadRoom();
  const real = room.fetch;
  room.fetch = async (u) => (/cursor=/.test(u) ? { ok: false, json: async () => ({ error: 'down' }) } : real(u));
  await h.api.pjWinEarlier(true);
  assert.equal(h.api.PJ_WIN.because, 'We could not read the earlier messages.');
  const n = room.calls.length;
  for (let i = 0; i < 5; i++) await h.api.pjWinEarlier(true);   // the reader keeps scrolling at the top
  assert.equal(room.calls.length, n, 'no request until the person asks again');
  room.fetch = real;
  h.api.PJ_WIN.because = null;   // what Try again does
  await h.api.pjWinEarlier(true);
  assert.deepEqual(ids(h.painted.at(-1)), range(601, 1000), 'Try again reads the page');
});

test('#7365 review 1: a reader on the floor NOW is not anchored when a gap lands (the paint keeps them on the newest row)', async () => {
  const room = fakeRoom(1000);
  const h = harness(room);
  await h.api.loadRoom();
  await h.api.pjWinEarlier(true);
  const restoredBefore = h.anchors.restored;
  for (let i = 0; i < 50; i++) room.add();
  await h.api.loadRoom();   // the box is on the floor (its default)
  assert.equal(h.anchors.restored, restoredBefore, 'no anchor pulls a floor reader off the newest row');
  // Review 5: a reader on the newest row lets the earlier pages go on the poll itself, so only the newest page shows.
  assert.deepEqual(ids(h.painted.at(-1)), range(851, 1050));
});

test('#7365 review 1: a reaction made here on an earlier page\'s post is kept in the held row', async () => {
  const room = fakeRoom(1000);
  const h = harness(room);
  await h.api.loadRoom();
  await h.api.pjWinEarlier(true);   // 601 to 800 held
  h.box.scrollTop = 1000;   // still reading back there
  h.api.pjWinNoteReactions('proj', 'p700', [{ emoji: '👍', count: 1, who: ['you'], mine: true }], null);
  await h.api.loadRoom();   // the next poll rebuilds from the held rows
  const row = h.painted.at(-1).rows.find((r) => r.id === 'p700');
  assert.equal(row.reactions[0].emoji, '👍');
  h.api.pjWinNoteReactions('other-project', 'p701', [{ emoji: '🔥', count: 1, who: ['you'], mine: true }], null);
  assert.equal('reactions' in h.api.PJ_WIN.older.find((r) => r.id === 'p701'), false, 'another project\'s answer touches nothing');
});

test('#7365 review 2: loadRoom answers true only when it painted (a search\'s no-match reads it), and a reaction updates the newest page too', async () => {
  const room = fakeRoom(500);
  const h = harness(room);
  assert.equal(await h.api.loadRoom(), true, 'a read that painted says so');
  const real = room.fetch;
  room.fetch = async () => ({ ok: false, json: async () => ({ error: 'down' }) });
  assert.notEqual(await h.api.loadRoom(), true, 'a failed read did not paint, and must not say it did');
  room.fetch = real;
  await h.api.loadRoom();
  h.api.pjWinNoteReactions('proj', 'p450', [{ emoji: '🎉', count: 1, who: ['you'], mine: true }], null);
  assert.equal(h.api.PJ_WIN.newest.find((r) => r.id === 'p450').reactions[0].emoji, '🎉');
});

test('#7365 review 3: a room too short to scroll reads its earlier pages itself, all of them', async () => {
  const room = fakeRoom(600);
  const h = harness(room);
  Object.assign(h.box, { clientHeight: 500, scrollHeight: 500, scrollTop: 0 });   // a folded band: nothing to scroll
  await h.api.loadRoom();
  for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r));
  assert.deepEqual(ids(h.painted.at(-1)), range(1, 600), 'every page read without a scroll event');
  // CONTROL: a hidden box (no height) asks for nothing beyond the newest page.
  const room2 = fakeRoom(600);
  const h2 = harness(room2);
  Object.assign(h2.box, { clientHeight: 0, scrollHeight: 0, scrollTop: 0 });
  await h2.api.loadRoom();
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  assert.equal(room2.calls.length, 1);
});

test('#7365 review 3: back on the newest message, the earlier pages are let go, and scrolling back reads them again', async () => {
  const room = fakeRoom(1000);
  const h = harness(room);
  await h.api.loadRoom();
  await h.api.pjWinEarlier(true);
  await h.api.pjWinEarlier(true);   // 401 to 1000 held, scrolled back to by the reader
  h.api.pjWinLetGoOfEarlier();
  // Scrolled straight back up, before any poll: the read must start from the newest page, not the old held cursor.
  await h.api.pjWinEarlier(true);
  assert.deepEqual(ids(h.painted.at(-1)), range(601, 1000), 'the page before the newest, read from the newest page\'s own cursor');
  h.api.pjWinLetGoOfEarlier();
  assert.deepEqual(ids(h.painted.at(-1)), range(801, 1000), 'letting go draws the newest page at once');
  await h.api.loadRoom();
  assert.deepEqual(ids(h.painted.at(-1)), range(801, 1000), 'only the newest page after letting go');
  await h.api.pjWinEarlier(true);
  assert.deepEqual(ids(h.painted.at(-1)), range(601, 1000), 'the page before reads again from the newest page\'s own cursor');
});

test('#7365 review 4: pages a short room read for itself are not let go (the two rules would undo each other every poll)', async () => {
  const room = fakeRoom(600);
  const h = harness(room);
  Object.assign(h.box, { clientHeight: 500, scrollHeight: 500, scrollTop: 0 });
  await h.api.loadRoom();
  for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r));
  const n = room.calls.length;
  h.api.pjWinLetGoOfEarlier();   // the scroll event a paint causes on a short room
  assert.equal(h.api.PJ_WIN.older.length, 400, 'the pages read without the reader are kept');
  await h.api.loadRoom();
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
  assert.equal(room.calls.length, n + 1, 'a poll reads one page and nothing more: no loop');
  assert.deepEqual(ids(h.painted.at(-1)), range(1, 600));
});

test('#7365 review 5: a reader scrolled up inside the newest page keeps their rows as new posts push them out, then lets go at the newest', async () => {
  const room = fakeRoom(1000);
  const h = harness(room);
  await h.api.loadRoom();
  h.box.scrollTop = 1000;   // reading mid-window
  for (let i = 0; i < 20; i++) room.add();
  await h.api.loadRoom();
  assert.deepEqual(ids(h.painted.at(-1)), range(801, 1020), 'the 20 rows pushed out of the newest page stay on screen');
  assert.ok(h.anchors.restored >= 1, 'the reader is anchored on a paint while off the newest row');
  assert.equal(h.api.PJ_WIN.byReader, true);
  h.box.scrollTop = 9500;   // back on the newest row
  await h.api.loadRoom();
  assert.deepEqual(ids(h.painted.at(-1)), range(821, 1020), 'reaching the newest row lets them go, on a poll');
  // CONTROL: a reader on the newest row the whole time follows the newest page with nothing kept.
  for (let i = 0; i < 20; i++) room.add();
  await h.api.loadRoom();
  assert.deepEqual(ids(h.painted.at(-1)), range(841, 1040));
});

test('#7365 review 5: letting go while a gap read is in flight leaves nothing held', async () => {
  const room = fakeRoom(1000);
  const h = harness(room);
  await h.api.loadRoom();
  await h.api.pjWinEarlier(true);
  h.box.scrollTop = 1000;
  for (let i = 0; i < 30; i++) room.add();
  let release; const gate = new Promise((r) => { release = r; });
  const real = room.fetch;
  room.fetch = async (u) => { if (/n=31&cursor=/.test(u)) { const resp = await real(u); await gate; return resp; } return real(u); };
  const poll = h.api.loadRoom();   // the gap read is held back
  await new Promise((r) => setImmediate(r));
  h.api.pjWinLetGoOfEarlier();   // the reader reached the newest row meanwhile
  release(); await poll;
  room.fetch = real;
  assert.equal(h.api.PJ_WIN.older.length, 0, 'the gap rows had nothing to join and were not kept');
});

test('#7365 review 6: an earlier page whose cursor moved while it was read is dropped, never joined with a hole', async () => {
  const room = fakeRoom(1000);
  const h = harness(room);
  await h.api.loadRoom();
  h.box.scrollTop = 1000;
  await h.api.pjWinEarlier(false);   // a self-read page: 601 to 800
  let release; const gate = new Promise((r) => { release = r; });
  const real = room.fetch;
  room.fetch = async (u) => { if (/n=200&archive=0&cursor=/.test(u)) { const resp = await real(u); await gate; return resp; } return real(u); };
  const second = h.api.pjWinEarlier(false);   // 401 to 600, held back
  for (let i = 0; i < 10; i++) room.add();
  await h.api.loadRoom();   // the gap trims the self-read front and moves the cursor
  release(); await second;
  room.fetch = real;
  const got = ids(h.painted.at(-1));
  const first = Number(got[0].slice(1));
  assert.deepEqual(got, range(first, 1010), 'contiguous from the first row painted to the newest: no hole');
});

test('#7365 review 6: a reader parked off the newest row does not hold more than PJ_WIN_HOLD_MAX rows as posts arrive', async () => {
  const room = fakeRoom(1000);
  const h = harness(room);
  await h.api.loadRoom();
  h.box.scrollTop = 1000;   // parked a little up, never coming back
  for (let k = 0; k < 70; k++) { for (let i = 0; i < 20; i++) room.add(); await h.api.loadRoom(); }
  assert.ok(h.api.PJ_WIN.older.length <= 1000, 'held rows stay capped: ' + h.api.PJ_WIN.older.length);
  assert.ok(h.painted.at(-1).rows.length <= 1200);
});

test('#7365 review 7: pages the reader scrolled back to are never capped, and a quiet poll does not repaint them', async () => {
  const room = fakeRoom(3000);
  const h = harness(room);
  await h.api.loadRoom();
  h.box.scrollTop = 1000;
  for (let k = 0; k < 7; k++) await h.api.pjWinEarlier(true);   // 1,400 rows back, past PJ_WIN_HOLD_MAX
  await h.api.loadRoom();   // the first poll after scrolling back paints once (the held set changed since the last)
  const painted = h.painted.length;
  await h.api.loadRoom();   // a quiet poll
  assert.equal(h.api.PJ_WIN.older.length, 1400, 'all 7 pages kept');
  assert.equal(h.painted.length, painted, 'nothing changed: no repaint of 1,600 rows');
  for (let i = 0; i < 5; i++) room.add();
  await h.api.loadRoom();
  assert.equal(h.painted.at(-1).rows.length, 1605, 'a real change paints, keeping every page');
});

test('#7365 review 7: a row removed before the newest page starts the window again instead of leaving a hole', async () => {
  const room = fakeRoom(1000);
  const h = harness(room);
  await h.api.loadRoom();
  h.box.scrollTop = 1000;
  await h.api.pjWinEarlier(true);   // 601 to 1000 held
  room.remove('p701');
  for (let i = 0; i < 50; i++) room.add();
  await h.api.loadRoom();
  const got = ids(h.painted.at(-1));
  const first = Number(got[0].slice(1));
  const want = range(first, 1050).filter((x) => x !== 'p701');
  assert.deepEqual(got.filter((x) => x !== 'p701'), want, 'contiguous apart from the removed row: nothing between is lost');
});

test('#7365 review 7: past PJ_WIN_HOLD_MAX arrived rows a reader off the newest row is not moved; reaching it reads the room', async () => {
  const room = fakeRoom(1000);
  const h = harness(room);
  await h.api.loadRoom();
  h.box.scrollTop = 1000;
  for (let k = 0; k < 8; k++) { for (let i = 0; i < 150; i++) room.add(); await h.api.loadRoom(); }
  const held = h.api.PJ_WIN.older.length;
  const painted = h.painted.length;
  for (let i = 0; i < 100; i++) room.add();
  await h.api.loadRoom();
  assert.ok(h.api.PJ_WIN.arrived >= 1000, 'the cap is reached: ' + h.api.PJ_WIN.arrived);
  assert.equal(h.painted.length, painted, 'past the cap the poll paints nothing under the reader');
  assert.equal(h.api.PJ_WIN.older.length, held, 'and folds nothing more in');
  h.box.scrollTop = 9500;
  h.api.pjWinLetGoOfEarlier();
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
  assert.deepEqual(ids(h.painted.at(-1)), range(2101, 2300), 'back on the newest row: the newest page, read at once');   // 1,000 + 8 x 150 + 100
});

test('#7365 review 8: a "could not read" line goes as soon as a read works, even when nothing is repainted', async () => {
  const room = fakeRoom(3000);
  const h = harness(room);
  await h.api.loadRoom();
  h.box.scrollTop = 1000;
  await h.api.pjWinEarlier(true);
  await h.api.pjWinEarlier(true);
  await h.api.loadRoom();   // the stamp is set: the next unchanged poll paints nothing
  const real = room.fetch;
  room.fetch = async () => ({ ok: false, json: async () => ({ error: 'down' }) });
  await h.api.loadRoom();
  assert.match(h.msg.textContent, /cannot read this room/);
  room.fetch = real;
  const painted = h.painted.length;
  await h.api.loadRoom();
  assert.equal(h.painted.length, painted, 'nothing changed, so nothing is repainted');
  assert.equal(h.msg.textContent, '', 'but the failure line is gone');
});

test('#7365 review 8: a hidden room box neither keeps rows nor lets go of held pages', async () => {
  const room = fakeRoom(1000);
  const h = harness(room);
  await h.api.loadRoom();
  h.box.scrollTop = 1000;
  await h.api.pjWinEarlier(true);
  Object.assign(h.box, { clientHeight: 0, scrollHeight: 0, scrollTop: 0 });   // the room is hidden
  await h.api.loadRoom();
  assert.equal(h.api.PJ_WIN.older.length, 200, 'held pages stay while the room is not shown');
  const h2 = harness(fakeRoom(1000));
  await h2.api.loadRoom();
  Object.assign(h2.box, { clientHeight: 0, scrollHeight: 0, scrollTop: 0 });
  await h2.api.loadRoom();
  assert.equal(h2.api.PJ_WIN.older.length, 0, 'a hidden room keeps no rows pushed out of the newest page');
});

test('#7365 3b browser run 2: with the archive open, a poll keeps the rows of the reader\'s place in the room, wherever the archive is scrolled', async () => {
  for (const open of [true, false]) {
    const room = fakeRoom(1000);
    const h = harness(room, 'proj', open ? { PJ_ARCH: { readAs: null }, pjArchShowing: () => true } : {});
    await h.api.loadRoom();
    h.box.scrollTop = 9500;   // the box is at its bottom: where the archive opens, or a reader on the newest row
    for (let i = 0; i < 20; i++) room.add();
    await h.api.loadRoom();
    if (open) assert.deepEqual(ids(h.painted.at(-1)), range(801, 1020), 'with the archive open, the rows pushed out are kept for Back');
    else assert.deepEqual(ids(h.painted.at(-1)), range(821, 1020), 'CONTROL: a reader really on the newest row follows it');
  }
});
