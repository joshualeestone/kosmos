'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#10448: the Mac app tells another computer's page which computer the person is sitting at.
 *
 * The page (web/index.html computersHomeHost) reads the window's home from sessionStorage. Until now only a switch
 * from this computer's own board filled it in. A window in connect mode starts on Kosmos+, never passes its own
 * board, and so the far board could not name the person's own computer. The app knows its own address, so it says it
 * when another computer's page commits (homeComputerScript), and on a connect computer it also says that a click on
 * that row does not come home.
 *
 * WHAT IS READ HERE. The Swift cannot run in the node suite: the rule's rows run in --kosmos-app-mode-selftest at the
 * bundle build. This file pins the wiring, and that the two names the app writes are the two the page reads.
 *
 *   node --test native-app.ownhome-10448.test.js
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(__dirname, 'native-app', 'main.swift'), 'utf8');
const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');
function topLevel(sig) {
  const at = SRC.indexOf(sig);
  assert.notEqual(at, -1, sig + ' is gone from main.swift');
  return SRC.slice(at, SRC.indexOf('\n}\n', at) + 3);
}

test('kosmos#10448: the instrument is reading the app and the page', () => {
  assert.ok(SRC.length > 40000 && PAGE.length > 1000000, 'read back ' + SRC.length + ' and ' + PAGE.length + ' bytes');
});

test('kosmos#10448: only another computer\'s page is told, and only an address that cannot end the quotes', () => {
  const fn = topLevel('func homeComputerScript(page: URL?, board: (host: String, port: Int)?, ownPlusHost: String?, connect: Bool) -> String? {');
  const guard = fn.slice(fn.indexOf('guard let own'), fn.indexOf('else { return nil }'));
  assert.ok(guard.length > 0, 'the rule has no guard');
  assert.match(guard, /isKosmosPlusURL\(ownURL\)/, 'the address is put in a script without its shape being checked');
  assert.match(guard, /ownURL\.host == own/, 'an address with a path, a port or a user could pass as its host alone');
  assert.match(guard, /showsAnotherComputer\(page, board: board, ownPlusHost: own\)/, 'a page that is not another computer\'s can be told this computer\'s address');
  // The address reaches the script in one place, inside single quotes, after the guard.
  assert.equal((fn.match(/\\\(own\)/g) || []).length, 2, 'the address is put into text somewhere other than the URL it is checked as and the one script');
  assert.match(fn, /return "try\{sessionStorage\.setItem\('kosmos-home-computer','\\\(own\)'\);\\\(stays\)\}catch\(e\)\{\}"/, 'the script is no longer one guarded write');
});

test('kosmos#10448: connect says the row does not come home; run and both take that mark away', () => {
  const fn = topLevel('func homeComputerScript(page: URL?, board: (host: String, port: Int)?, ownPlusHost: String?, connect: Bool) -> String? {');
  assert.match(fn, /let stays = connect \? "sessionStorage\.setItem\('kosmos-home-stays','1'\)" : "sessionStorage\.removeItem\('kosmos-home-stays'\)"/,
    'the mark no longer follows the mode in both directions, so a window that left connect mode would keep it');
});

test('kosmos#10448: it is said at every commit, from the live address and the live mode', () => {
  const at = SRC.indexOf('func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {');
  assert.notEqual(at, -1, 'the commit handler is gone');
  const body = SRC.slice(at, SRC.indexOf('\n    }\n', at));
  const set = body.indexOf('committedPageURL = webView.backForwardList.currentItem?.url');
  const tell = body.indexOf('if let tell = homeComputerScript(page: committedPageURL, board: badgeOrigin, ownPlusHost: ownKosmosPlusHost(), connect: computerMode == .connect) {');
  assert.ok(set > 0 && tell > set, 'the page is told before the app knows which page committed, or not at all');
  assert.match(body.slice(tell), /webView\.evaluateJavaScript\(tell, completionHandler: nil\)/, 'the script is built and never run');
  // Control that can fail: it is run from exactly one place.
  assert.equal((SRC.match(/homeComputerScript\(page: committedPageURL/g) || []).length, 1, 'the page is told from more than one place');
});

test('kosmos#10448: the two names the app writes are the two the page reads', () => {
  assert.match(PAGE, /const COMPUTERS_HOME_KEY = 'kosmos-home-computer';/, 'the page keeps the window\'s home under another name than the app writes');
  const at = PAGE.indexOf('function computersHomeReturns() {');
  assert.notEqual(at, -1, 'computersHomeReturns is gone from the page');
  const fn = PAGE.slice(at, PAGE.indexOf('\n}\n', at));
  assert.match(fn, /sessionStorage\.getItem\('kosmos-home-stays'\) !== '1'/, 'the page reads the does-not-come-home mark under another name or value than the app writes');
  // The page's own shape check accepts what the app sends (a lowercase Kosmos+ host).
  const shape = /const COMPUTERS_HOST_SHAPE = (\/.*\/);/.exec(PAGE);
  assert.ok(shape, 'the page\'s shape check moved');
  // eslint-disable-next-line no-new-func
  const re = new Function('return ' + shape[1])();
  assert.ok(re.test('home.kosmosplus.com'), 'the page refuses the address the app tells it');
  assert.ok(!re.test("home.kosmosplus.com');alert(1);('"), 'CONTROL: the page\'s shape check accepts anything');
});

test('kosmos#10448: the rule\'s rows are in the self-test the bundle build runs, with both refusals and both modes', () => {
  const st = SRC.slice(SRC.indexOf('if CommandLine.arguments.contains("--kosmos-app-mode-selftest") {'));
  for (const row of [
    'ANOTHER COMPUTER\'S PAGE IS TOLD the person\'s own address',
    'CONNECT: told too, and that its own row does not come home',
    'KOSMOS+ SIGN-IN IS NOT TOLD this computer\'s address',
    'A FOREIGN SITE IS NOT TOLD this computer\'s address',
    'AN ADDRESS THAT COULD END THE QUOTES is never put in a script',
    'no address of its own: nothing to tell',
  ]) assert.ok(st.includes(row), 'the self-test lost the row: ' + row);
});
