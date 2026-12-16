'use strict';
/**
 * kosmos#11209 (daily feedback 12-15): `kosmos room <id> --since <date>` reads the rows from midnight of that day (this
 * computer's clock) on, oldest first, up to -n, with the same "Read by id: " head and paging command as the post-id form
 * (kosmos#8616), so an agent back after days away can catch up without a post id. A day that is not real, or anything
 * that is neither a post id nor a day, is refused; --post never takes a day.
 */
/* Review 1: a zone east of UTC, so a midnight taken in UTC instead of on this computer's clock moves every edge below and
   fails the day tests; on a runner whose clock is UTC the two midnights would agree and nothing would tell them apart. */
process.env.TZ = 'Asia/Tokyo';
require('./test-support/tmpscope');
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const path = require('node:path');
const fs = require('node:fs');

const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'aw-roomsince-11209-'));
process.env.AGENT_WORKFORCE_DATA = path.join(SANDBOX, 'data');
process.env.AGENT_WORKFORCE_WORKERS = path.join(SANDBOX, 'workers');
process.env.AGENT_WORKFORCE_LAUNCH = path.join(SANDBOX, 'launch');
process.env.AGENT_WORKFORCE_PROJECTS = path.join(SANDBOX, 'projects');
process.env.AGENT_WORKFORCE_TMUX_BIN = path.join(__dirname, 'test-support', 'fake-tmux.sh');
process.env.AGENT_WORKFORCE_FAKE_PANES = path.join(SANDBOX, 'panes.txt');
process.env.AGENT_WORKFORCE_DRY_RUN = '1';

const { start, server } = require('./server');
const fleet = require('./test-support/fleet');
const messages = require('./engine/messages');
const projects = require('./engine/projects');
const sendertoken = require('./engine/sendertoken');
const roomarchive = require('./engine/roomarchive');

let base;
let roster;
const ME = 'readerseat';
const POSTER = 'posterseat';
function newRoom(name) {
  const p = projects.create({ name });
  // Backdated, as server.roomread-byid-8616 does: a room shows no row older than itself.
  projects.writeAll(projects.readAll().map((q) => (q.id === p.id ? { ...q, createdAt: '2020-01-01T00:00:00.000Z' } : q)));
  for (const n of [ME, POSTER]) projects.addAgent(p.id, n, roster);
  return p.id;
}

test.before(async () => {
  await start(0);
  base = `http://127.0.0.1:${server.address().port}`;
  roster = fleet.install([ME, POSTER].map((n) => fleet.agent(n, { state: 'idle' }))).agents;
});
test.after(() => { try { server.close(); } catch { /* down */ } fs.rmSync(SANDBOX, { recursive: true, force: true }); });

let seq = 0;
const append = (row) => { fs.mkdirSync(path.dirname(messages.LOG), { recursive: true }); fs.appendFileSync(messages.LOG, JSON.stringify(row) + '\n'); };
/* Local midnight `daysAgo` days back, and its YYYY-MM-DD, on this computer's clock (the day the server reads). */
function midnight(daysAgo) { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - daysAgo); return d; }
const day = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
/* One post at each time given (oldest first); returns their ids. */
function postsAt(project, times) {
  return times.map((t) => {
    const id = 'm' + (112090 + (++seq));
    append({ id, kind: 'post', from: POSTER, to: [ME], project, text: 'note ' + id, at: t.toISOString(), outcomes: {} });
    return id;
  });
}
const room = async (project, query) => {
  const res = await fetch(`${base}/api/project/${encodeURIComponent(project)}/room?as=text${query || ''}`, { headers: { 'x-kosmos-agent-token': sendertoken.mint(ME).token } });
  return { status: res.status, text: await res.text() };
};
const shown = (text, id) => text.split('\n').some((l) => l.includes('[' + id + ']') && !l.startsWith('[kosmos]') && !l.startsWith('Read by id: '));
const HOUR = 3600 * 1000;

/* Four posts: an hour before midnight three days back, an hour after it, an hour after midnight two days back, and now. */
function dayRoom(name) {
  const pid = newRoom(name);
  const three = midnight(3);
  const ids = postsAt(pid, [new Date(three.getTime() - HOUR), new Date(three.getTime() + HOUR), new Date(midnight(2).getTime() + HOUR), new Date(Date.now() - 1000)]);
  return { pid, ids, three: day(three) };
}

test('kosmos#11209: --since <date> reads the rows from that day on, oldest first, and none from the day before', async () => {
  const { pid, ids, three } = dayRoom('Since11209a');
  const r = await room(pid, '&since=' + three);
  assert.equal(r.status, 200, r.text);
  assert.ok(r.text.includes('Read by id: 3 rows since ' + three + ':\n'), r.text);
  const order = ids.slice(1).map((id) => r.text.indexOf('[' + id + ']'));
  assert.ok(order.every((x, k) => x > 0 && (k === 0 || x > order[k - 1])), 'not all three, or not oldest first:\n' + r.text);
  assert.ok(!shown(r.text, ids[0]), 'a post from the day before came too:\n' + r.text);
  // CONTROL: the post an hour before midnight IS in the room, so its absence above is the day's edge, not a missing row.
  const plain = await room(pid, '');
  assert.ok(shown(plain.text, ids[0]), 'CONTROL: the plain read lacks the earlier post:\n' + plain.text);
});

test('kosmos#11209: a date read pages like the post-id form, and the command it names continues by post id', async () => {
  const { pid, ids, three } = dayRoom('Since11209b');
  const page = await room(pid, '&since=' + three + '&n=2');
  assert.ok(page.text.includes('Read by id: 3 rows since ' + three + '; the oldest 2 are below, then 1 more (read them with kosmos room ' + pid + ' --since ' + ids[2] + ' -n 2):\n'), page.text);
  assert.ok(shown(page.text, ids[1]) && shown(page.text, ids[2]) && !shown(page.text, ids[3]), 'n=2 is not the OLDEST two from the day:\n' + page.text);
  const rest = await room(pid, '&since=' + ids[2] + '&n=2');
  assert.ok(shown(rest.text, ids[3]) && !shown(rest.text, ids[2]), 'the named command does not continue where the page ended:\n' + rest.text);
});

test('kosmos#11209: a day after every row says nothing since it; a day before every row reads them all', async () => {
  const { pid, ids } = dayRoom('Since11209c');
  const tomorrow = new Date(midnight(0).getTime() + 36 * HOUR);
  const none = await room(pid, '&since=' + day(tomorrow));
  assert.equal(none.status, 200, none.text);
  assert.ok(none.text.includes('Read by id: nothing since ' + day(tomorrow) + ' yet.\n'), none.text);
  assert.ok(!ids.some((id) => shown(none.text, id)), 'a later day still showed posts:\n' + none.text);
  const early = await room(pid, '&since=' + day(midnight(30)));
  assert.ok(early.text.includes('Read by id: 4 rows since ' + day(midnight(30)) + ':\n'), early.text);
});

test('kosmos#11209: a day that is not real, or a word that is neither a post id nor a day, is refused; --post never takes a day', async () => {
  const { pid, three } = dayRoom('Since11209d');
  for (const bad of ['2026-02-30', '2026-13-01', '12/10/2026', 'yesterday', '2026-12-1']) {
    const r = await room(pid, '&since=' + encodeURIComponent(bad));
    assert.equal(r.status, 400, bad + ': ' + r.text);
    assert.equal(r.text, '--since takes a post id, like m42 (the id in brackets before each post in kosmos room), or a date, like 2026-12-10.\n', bad);
  }
  const post = await room(pid, '&post=' + three);
  assert.equal(post.status, 400, post.text);
  assert.match(post.text, /^That is not a post id\./, post.text);
  // CONTROL: the same day as --since is read, so the refusals above are about the value, not the route.
  assert.equal((await room(pid, '&since=' + three)).status, 200);
});

test('kosmos#11209 review 1: the clock is the zone this test set (the control that makes the day edges above mean local time)', () => {
  assert.equal(new Date(2026, 0, 1).getTimezoneOffset(), -540, 'TZ did not take: the day tests above cannot tell local midnight from UTC');
});

test('kosmos#11209 review 1: a date read past the archive says how many of the day\'s rows it holds, and shows only live rows', async () => {
  const { pid, ids, three } = dayRoom('Since11209e');
  // Archive everything before yesterday's midnight: the three older posts (all over a day old), not the one from now.
  assert.equal(roomarchive.setMarker(pid, midnight(1).toISOString()).ok, true);
  const r = await room(pid, '&since=' + three);
  assert.equal(r.status, 200, r.text);
  assert.ok(r.text.includes('Read by id: 1 row since ' + three + ':\n'), r.text);
  assert.ok(r.text.includes('[kosmos] 2 rows from ' + three + ' on are in this room\'s archive and not shown here.\n'), r.text);
  assert.ok(shown(r.text, ids[3]) && !shown(r.text, ids[1]) && !shown(r.text, ids[2]), r.text);
});

test('kosmos#11209 review 1: a row whose time cannot be read does not start the day', async () => {
  const pid = newRoom('Since11209f');
  const two = midnight(2);
  const before = postsAt(pid, [new Date(two.getTime() - HOUR)])[0];
  const badEarly = 'm' + (112090 + (++seq));
  append({ id: badEarly, kind: 'post', from: POSTER, to: [ME], project: pid, text: 'note ' + badEarly, at: 'not a time', outcomes: {} });
  const onDay = postsAt(pid, [new Date(two.getTime() + HOUR)])[0];
  const r = await room(pid, '&since=' + day(two));
  assert.equal(r.status, 200, r.text);
  assert.ok(shown(r.text, onDay), 'the day\'s post is missing:\n' + r.text);
  assert.ok(!shown(r.text, badEarly) && !shown(r.text, before), 'a row before the day\'s first readable time came too:\n' + r.text);
});
