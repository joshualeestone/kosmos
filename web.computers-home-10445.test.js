'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)
/**
 * kosmos#10445: in the Kosmos app, a window showing another of the person's computers says which row is the computer
 * they are sitting at ("This computer"), and the board on screen says "Showing". The window's home travels in the
 * switch's fragment (#kfrom=) and is kept for the window. These run the SHIPPED functions from web/index.html against a
 * fake document, as web.computers-switcher-4648 does.
 *
 *   node --test web.computers-home-10445.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const nodePath = require('node:path');
const { makeDom } = require('./test-support/fake-dom');

const PAGE = fs.readFileSync(nodePath.join(__dirname, 'web', 'index.html'), 'utf8');
function slice(name) {
  let at = PAGE.indexOf('async function ' + name + '(');
  if (at < 0) at = PAGE.indexOf('function ' + name + '(');
  assert.ok(at >= 0, name + ' moved or renamed; re-anchor this test');
  return PAGE.slice(at, PAGE.indexOf('\n}\n', at) + 2);
}
function line(start) {
  const at = PAGE.indexOf(start);
  assert.ok(at >= 0, start + ' moved or renamed');
  return PAGE.slice(at, PAGE.indexOf('\n', at) + 1);
}
const DECLS = line('const COMPUTERS_HOME_KEY = ') + line('const COMPUTERS_HOST_SHAPE = ') + line('var COMPUTERS_THIS_ADDRESS = ') + line('var COMPUTERS_ON_FAR = ');
const HELPERS = slice('computerAddressOk') + slice('computersInApp') + slice('computersLinkTarget') + slice('computersHomeHost')
  + slice('computersServedHere') + slice('computersFromPart') + slice('computersOpens') + slice('computersHereWord') + slice('computersMacGoesHome') + slice('computersHomeReturns');
const RENDER = slice('computersRender');
// The page's load-time block that takes the ticket (and now the home) out of the address.
const STRIP = (() => {
  const at = PAGE.indexOf("try {\n  if (typeof location !== 'undefined' && /(^#|&)(kpt|kfrom)=/");
  assert.ok(at >= 0, 'the fragment-stripping block moved');
  return PAGE.slice(at, PAGE.indexOf('\n} catch {}\n', at) + 11);
})();

const APP = { webkit: { messageHandlers: { kosmosBadge: {} } } };   // the Mac app
const WINAPP = { chrome: { webview: {} } };   // the Windows app
function store(initial) {
  const m = new Map(Object.entries(initial || {}));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, m };
}
const HOME = 'kosmos-home-computer';
// The fleet Mac's board as Josh's window saw it: it is `this`, and his laptop is not connected.
const FLEET = {
  ok: true,
  domain: 'kosmosplus.com',
  computers: [
    { name: 'laptop', address: 'laptop.kosmosplus.com', this: false, online: false },
    { name: 'agent1s', address: 'agent1s.kosmosplus.com', this: true, online: true },
    { name: 'mortals', address: 'mortals.kosmosplus.com', this: false, online: true },
  ],
};
const FAR = 'agent1s.kosmosplus.com';   // the page's own host: the fleet Mac's board, seen from Josh's window
function render(data, win, ss, host = FAR, then = null) {
  const d = makeDom();
  d.add('worldsw-computers', 'div', { hidden: true });
  const list = d.add('worldsw-computers-list', 'div');
  // eslint-disable-next-line no-new-func
  const here = new Function('document', '_d', 'window', 'sessionStorage', 'location',
    `${DECLS}${HELPERS}${RENDER}\ncomputersRender(_d);\nif (_d.then) computersRender(_d.then);\nreturn computersHereWord();`)(d.document, then ? { ...data, then } : data, win, ss, { hostname: host });
  const rows = {};
  for (const r of list.children) rows[r.children[1].textContent] = r.children[2].textContent;
  return { rows, list, here };
}

test('kosmos#10445: in the app, on another computer, the home row says "This computer" and the board on screen "Showing"', () => {
  const { rows, list, here } = render(FLEET, APP, store({ [HOME]: 'laptop.kosmosplus.com' }));
  assert.deepEqual(rows, { laptop: 'This computer, not connected', agent1s: 'Showing', mortals: 'Online' });
  assert.equal(here, 'Showing', 'the top-left button says Showing too, not "This computer: agent1s"');
  const shown = list.children.find((r) => r.children[1].textContent === 'agent1s');
  assert.equal(shown.getAttribute('aria-current'), 'true', 'the board on screen keeps its tick');
});

test('kosmos#10445: with no home known (connect mode: the window started on Kosmos+), the far board still never says "This computer"', () => {
  const t = render(FLEET, APP, store());
  assert.deepEqual(t.rows, { laptop: 'Not connected', agent1s: 'Showing', mortals: 'Online' });
  assert.equal(t.here, 'Showing', 'and the top-left button says Showing');
});

test('kosmos#10445: the Windows app (no #6585) says Showing only with a known home; its own board seen through Kosmos+ reads as before', () => {
  const known = render(FLEET, WINAPP, store({ [HOME]: 'laptop.kosmosplus.com' }));
  assert.deepEqual(known.rows, { laptop: 'This computer, not connected', agent1s: 'Showing', mortals: 'Online' });
  assert.equal(known.here, 'Showing');
  const unknown = render(FLEET, WINAPP, store());
  assert.deepEqual(unknown.rows, { laptop: 'Not connected', agent1s: 'This computer', mortals: 'Online' },
    'a Windows window with no home called its own board, opened through Kosmos+, "Showing"');
  assert.equal(unknown.here, 'This computer');
});

test('kosmos#10445 CONTROL: the app on its own board (served here) reads as before, and a kept home never overrides it', () => {
  const t = render(FLEET, APP, store({ [HOME]: 'laptop.kosmosplus.com' }), '127.0.0.1');
  assert.deepEqual(t.rows, { laptop: 'Not connected', agent1s: 'This computer', mortals: 'Online' });
  assert.equal(t.here, 'This computer');
});

test('kosmos#10445: a failed read on a far window keeps "Showing" (only an answer changes the button)', () => {
  // On Windows, where only a known home says the board is another (no #6585 there), so the kept flag is what decides.
  const failed = render(FLEET, WINAPP, store({ [HOME]: 'laptop.kosmosplus.com' }), FAR, { ok: false });
  assert.equal(failed.here, 'Showing', 'a failed read turned the button back to "This computer: agent1s"');
  const answered = render(FLEET, APP, store(), '127.0.0.1', { ok: true, domain: 'kosmosplus.com', computers: [] });
  assert.equal(answered.here, 'This computer', 'CONTROL: an answer with one computer does');
});

test('kosmos#10445: in the Mac app an offline home row is still the way home (the app goes home itself, #6585); on Windows it is not', () => {
  const older = JSON.parse(JSON.stringify(FLEET));
  older.computers[0].instant = false;   // the far board also measured it as unable to take the instant switch
  const mac = render(older, APP, store({ [HOME]: 'laptop.kosmosplus.com' }));
  assert.equal(mac.rows.laptop, 'This computer, not connected');
  const row = mac.list.children.find((r) => r.children[1].textContent === 'laptop');
  assert.equal(row.href, 'https://laptop.kosmosplus.com/', 'the Mac app\'s own computer, measured offline, offered no way home');
  assert.equal(row.getAttribute('data-computer-instant'), null, 'never refused as an older Kosmos: going home is the app\'s step');
  const win = render(FLEET, WINAPP, store({ [HOME]: 'laptop.kosmosplus.com' }));
  assert.equal(win.rows.laptop, 'This computer, not connected');
  const wrow = win.list.children.find((r) => r.children[1].textContent === 'laptop');
  assert.ok(!wrow.href, 'CONTROL: on Windows an offline home stays a plain row (no step there takes it home)');
  const olderOnline = JSON.parse(JSON.stringify(older));
  olderOnline.computers[0].online = true;
  const wOld = render(olderOnline, WINAPP, store({ [HOME]: 'laptop.kosmosplus.com' }));
  const wOldRow = wOld.list.children.find((r) => r.children[1].textContent === 'laptop');
  assert.ok(wOldRow.href, 'premise: on Windows an online home row is a link');
  assert.equal(wOldRow.getAttribute('data-computer-instant'), '0', 'on Windows a click on an older home opens its sign-in page: the mark must stay');
  const mOld = render(olderOnline, APP, store({ [HOME]: 'laptop.kosmosplus.com' }));
  assert.equal(mOld.list.children.find((r) => r.children[1].textContent === 'laptop').getAttribute('data-computer-instant'), null, 'the Mac app goes home itself');
  const mortals = mac.list.children.find((r) => r.children[1].textContent === 'mortals');
  assert.equal(mortals.href, 'https://mortals.kosmosplus.com/', 'CONTROL: other rows are as before');
});

test('kosmos#10448: a Mac in connect mode is told its home by the app, and its offline home stays a plain row (no step there comes home)', () => {
  const STAYS = 'kosmos-home-stays';
  // What the app's script leaves in the window on a connect computer (native-app/main.swift homeComputerScript).
  const connect = render(FLEET, APP, store({ [HOME]: 'laptop.kosmosplus.com', [STAYS]: '1' }));
  assert.deepEqual(connect.rows, { laptop: 'This computer, not connected', agent1s: 'Showing', mortals: 'Online' },
    'the far board does not name the person\'s own computer on a connect Mac');
  assert.equal(connect.here, 'Showing');
  const row = connect.list.children.find((r) => r.children[1].textContent === 'laptop');
  assert.ok(!row.href, 'an offline home on a connect Mac is a link, which opens an error page: nothing there comes home');
  // CONTROL: the same window without the mark (run or both) keeps the way home, so the mark is what decides.
  const run = render(FLEET, APP, store({ [HOME]: 'laptop.kosmosplus.com' }));
  assert.equal(run.list.children.find((r) => r.children[1].textContent === 'laptop').href, 'https://laptop.kosmosplus.com/');
  // Any other value of the mark is not the mark.
  const other = render(FLEET, APP, store({ [HOME]: 'laptop.kosmosplus.com', [STAYS]: '0' }));
  assert.ok(other.list.children.find((r) => r.children[1].textContent === 'laptop').href, 'a mark that is not "1" took the way home away');
  // An ONLINE home on a connect Mac is a link like any online row, and keeps the older-Kosmos mark like any other.
  const online = JSON.parse(JSON.stringify(FLEET));
  online.computers[0].online = true; online.computers[0].instant = false;
  const on = render(online, APP, store({ [HOME]: 'laptop.kosmosplus.com', [STAYS]: '1' }));
  const onRow = on.list.children.find((r) => r.children[1].textContent === 'laptop');
  assert.equal(onRow.href, 'https://laptop.kosmosplus.com/');
  assert.equal(onRow.getAttribute('data-computer-instant'), '0', 'on a connect Mac the click is an ordinary switch, so the mark must stay');
  // A window whose storage cannot be read keeps the way home (the rule before this card).
  const broken = store({ [HOME]: 'laptop.kosmosplus.com' });
  const get = broken.getItem;
  broken.getItem = (k) => { if (k === STAYS) throw new Error('no storage'); return get(k); };
  assert.ok(render(FLEET, APP, broken).list.children.find((r) => r.children[1].textContent === 'laptop').href);
  // The mark means nothing on Windows (no step there comes home either way).
  const win = render(FLEET, WINAPP, store({ [HOME]: 'laptop.kosmosplus.com', [STAYS]: '1' }));
  assert.ok(!win.list.children.find((r) => r.children[1].textContent === 'laptop').href);
});

test('kosmos#10445: the top-left button says Showing on a far board before any list, and This computer on its own', () => {
  const word = (win, host) => new Function('window', 'sessionStorage', 'location', `${DECLS}${HELPERS}\nreturn computersHereWord();`)(win, store(), { hostname: host });
  assert.equal(word(APP, FAR), 'Showing');
  assert.equal(word(APP, '127.0.0.1'), 'This computer', 'CONTROL: the app on its own board');
  assert.equal(word({}, FAR), 'This computer', 'CONTROL: a browser tab, as before');
  assert.equal(word(WINAPP, FAR), 'This computer', 'the Windows app with no home known, as before');
  // Only loopback is this computer's own board: pinned, so a later change cannot silently widen it.
  for (const h of ['127.0.0.1', 'localhost', '[::1]']) assert.equal(word(APP, h), 'This computer', h);
  for (const h of ['192.168.1.5', 'agent1s.local', '127.0.0.2', 'localhost.example.com']) assert.equal(word(APP, h), 'Showing', h);
});

test('kosmos#10445: an online home row is a link back and says only "This computer"; an updating one says so', () => {
  const up = JSON.parse(JSON.stringify(FLEET));
  up.computers[0].online = true;
  const { rows, list } = render(up, APP, store({ [HOME]: 'laptop.kosmosplus.com' }));
  assert.equal(rows.laptop, 'This computer');
  const home = list.children.find((r) => r.children[1].textContent === 'laptop');
  assert.equal(home.href, 'https://laptop.kosmosplus.com/', 'the way back to the person\'s own computer');
  up.computers[0].updating = true;
  assert.equal(render(up, APP, store({ [HOME]: 'laptop.kosmosplus.com' })).rows.laptop, 'This computer, updating');
});

test('kosmos#10445: a browser tab reads as before; a home that is this board, unlisted or misshapen names no row', () => {
  const before = { laptop: 'Not connected', agent1s: 'This computer', mortals: 'Online' };
  assert.deepEqual(render(FLEET, {}, store({ [HOME]: 'laptop.kosmosplus.com' })).rows, before, 'a browser');
  const noHome = { laptop: 'Not connected', agent1s: 'Showing', mortals: 'Online' };
  assert.deepEqual(render(FLEET, APP, store({ [HOME]: 'agent1s.kosmosplus.com' })).rows, noHome, 'home is this board');
  assert.deepEqual(render(FLEET, APP, store({ [HOME]: 'gone.kosmosplus.com' })).rows, noHome, 'home not listed');
  assert.deepEqual(render(FLEET, APP, store({ [HOME]: 'Laptop.kosmosplus.com/<b>' })).rows, noHome, 'a kept value of the wrong shape');
});

function strip(hash, win) {
  const ss = store();
  const replaced = [];
  const location = { hash, pathname: '/', search: '' };
  const history = { state: null, replaceState: (s, t, u) => replaced.push(u) };
  // eslint-disable-next-line no-new-func
  new Function('location', 'history', 'window', 'sessionStorage', `${DECLS}${slice('computersInApp')}${STRIP}`)(location, history, win, ss);
  return { kept: ss.getItem(HOME), replaced };
}

test('kosmos#10445: the page keeps the window\'s home from the address (app only) and takes it out of the address', () => {
  const a = strip('#kpt=abcdefghijklmnopqrstuvwxyz&kfrom=laptop.kosmosplus.com&tab=detail', APP);
  assert.equal(a.kept, 'laptop.kosmosplus.com');
  assert.deepEqual(a.replaced, ['/#tab=detail'], 'kpt and kfrom go, the rest stays');
  const b = strip('#kfrom=laptop.kosmosplus.com', {});
  assert.equal(b.kept, null, 'a browser keeps nothing');
  assert.deepEqual(b.replaced, ['/'], 'and still takes it out of the address');
  assert.equal(strip('#kfrom=' + encodeURIComponent('evil.com/<script>'), APP).kept, null, 'a value of the wrong shape is not kept');
  assert.deepEqual(strip('#tab=detail', APP).replaced, [], 'CONTROL: an address with neither is left alone');
});

/* The switch: the shipped computersOpenWithTicket, as web.computers-switcher-4648 drives it. */
const OPEN = slice('computersGo') + slice('computersOpenWithTicket');
const OPENING = line('let computersOpening = ');
async function open({ win, ss, ticket, thisAddress, host }) {
  const went = [];
  const doc = { createElement: () => ({ setAttribute() {}, click() { went.push(this.href); }, remove() {} }), body: { appendChild() {} } };
  const answer = () => (ticket ? Promise.resolve({ ok: true, json: () => Promise.resolve({ ticket }) }) : Promise.reject(new Error('down')));
  // eslint-disable-next-line no-new-func
  new Function('window', 'document', 'fetch', 'sessionStorage', 'URL', 'AbortController', 'computersSwitchingScreen', 'msgToast', 'thisAddress', 'location',
    `${DECLS}${OPENING}${slice('computersInApp')}${slice('computersHomeHost')}${slice('computersServedHere')}${slice('computersFromPart')}${OPEN}
     COMPUTERS_THIS_ADDRESS = thisAddress;
     computersOpenWithTicket(new URL('https://mortals.kosmosplus.com/'), 'mortals', null);`)(
    Object.assign({ location: { assign() { throw new Error('script navigation'); } } }, win), doc, answer, ss, URL, AbortController, () => {}, () => {}, thisAddress || '', { hostname: host || '127.0.0.1' });
  await new Promise((r) => setTimeout(r, 20));
  return went;
}

test('kosmos#10445: a switch in the app carries the window\'s home after the ticket: its kept home, else this board', async () => {
  const T = 'abcdefghijklmnopqrstuvwxyz_-0123';
  assert.deepEqual(await open({ win: APP, ss: store(), ticket: T, thisAddress: 'laptop.kosmosplus.com' }),
    ['https://mortals.kosmosplus.com/#kpt=' + T + '&kfrom=laptop.kosmosplus.com'], 'from the home board: its own address');
  assert.deepEqual(await open({ win: APP, ss: store({ [HOME]: 'laptop.kosmosplus.com' }), ticket: T, thisAddress: 'agent1s.kosmosplus.com', host: 'agent1s.kosmosplus.com' }),
    ['https://mortals.kosmosplus.com/#kpt=' + T + '&kfrom=laptop.kosmosplus.com'], 'from a far board: the kept home, not the far board');
  assert.deepEqual(await open({ win: APP, ss: store({ [HOME]: 'mortals.kosmosplus.com' }), ticket: T, thisAddress: 'laptop.kosmosplus.com' }),
    ['https://mortals.kosmosplus.com/#kpt=' + T + '&kfrom=laptop.kosmosplus.com'], 'served here, a kept value (an unsigned link) never overrides this board');
  assert.deepEqual(await open({ win: APP, ss: store(), ticket: null, thisAddress: 'laptop.kosmosplus.com' }),
    ['https://mortals.kosmosplus.com/#kfrom=laptop.kosmosplus.com'], 'no ticket: the home still goes');
  assert.deepEqual(await open({ win: APP, ss: store(), ticket: T, thisAddress: '' }),
    ['https://mortals.kosmosplus.com/#kpt=' + T], 'CONTROL: no known address, the switch is as before');
  assert.deepEqual(await open({ win: APP, ss: store(), ticket: T, thisAddress: 'agent1s.kosmosplus.com', host: 'agent1s.kosmosplus.com' }),
    ['https://mortals.kosmosplus.com/#kpt=' + T], 'connect mode: a window that started on a far board carries nothing');
});

/* The launch reopen (#8118), Josh's path: the app loads its own board, then reopens the far one. It can run before the
   menu's first list, so it must take this board's address from its own list. */
async function reopen(answer) {
  const opened = [];
  const document = { activeElement: null, addEventListener() {}, removeEventListener() {} };
  const fetch = async () => ({ ok: true, json: async () => answer });
  // eslint-disable-next-line no-new-func
  const run = new Function('fetch', 'msgToast', 'document', 'window', 'sessionStorage', 'location', 'onOpen',
    `${DECLS}${OPENING}${line('const COMPUTERS_REOPEN_MAX_MS = ')}${HELPERS}${slice('computersOlderSaid')}${slice('computersReopen')}
     function computersOpenWithTicket(url) { onOpen(url.href, computersFromPart()); }
     return computersReopen;`)(fetch, () => {}, document, APP, store(), { hostname: '127.0.0.1' }, (href, from) => opened.push([href, from]));
  return { outcome: await run('agent1s.kosmosplus.com'), opened };
}

test('kosmos#10445: the launch reopen carries this board as the home, with no menu list read before it', async () => {
  const LAPTOP = { ok: true, domain: 'kosmosplus.com', computers: [
    { name: 'laptop', address: 'laptop.kosmosplus.com', this: true, online: true },
    { name: 'agent1s', address: 'agent1s.kosmosplus.com', this: false, online: true },
  ] };
  const r = await reopen(LAPTOP);
  assert.equal(r.outcome, 'opening');
  assert.deepEqual(r.opened, [['https://agent1s.kosmosplus.com/', 'kfrom=laptop.kosmosplus.com']]);
});

test('kosmos#10445: the page\'s words carry no em dash', () => {
  for (const s of [HELPERS, RENDER, STRIP]) assert.doesNotMatch(s, /\u2014|&mdash;|&#0*8212;|&#x0*2014;|\\u\{?2014/i);
});
