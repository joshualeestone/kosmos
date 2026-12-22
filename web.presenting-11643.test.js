'use strict';
require('./test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/**
 * kosmos#11643 (Josh 12-21): Presenting hides emails, keys, codes and money on the board while a screen is shared.
 * presentingMask is the pattern half (the blurred-places half is CSS); these pin what it hides and what it leaves.
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PAGE = fs.readFileSync(path.join(__dirname, 'web', 'index.html'), 'utf8');

function lift(name) {
  const start = PAGE.indexOf('function ' + name + '(');
  assert.ok(start > 0, name + ' is on the page');
  let depth = 0;
  for (let i = PAGE.indexOf('{', start); i < PAGE.length; i++) {
    if (PAGE[i] === '{') depth++;
    else if (PAGE[i] === '}' && --depth === 0) return PAGE.slice(start, i + 1);
  }
  throw new Error('unbalanced ' + name);
}
const ctx = {};
vm.runInNewContext(lift('presentingMask') + '\nthis.mask = presentingMask;', ctx);
const mask = ctx.mask;

test('#11643: an email address shows only its first letter', () => {
  assert.equal(mask('Runs on Work (pat.lee+k@mail.example.co.uk)'), 'Runs on Work (p***@***)');
  assert.equal(mask('a@b.io and c.d@e.org'), 'a***@*** and c***@***');
});

test('#11643: an apostrophe in the name is part of the address', () => {
  assert.equal(mask("o'brien@example.com"), 'o***@***');
});

test('#11643: a name or domain outside ASCII is masked whole, and so is a figure under a dollar', () => {
  assert.equal(mask('jürgen@example.com'), 'j***@***');
  assert.equal(mask('mail émilie@exämple.de now'), 'mail é***@*** now');
  assert.equal(mask('only $.50 left'), 'only $** left');
});

test('#11643: an address split across elements loses its @domain half, so the domain never shows', () => {
  assert.equal(mask('@example.com'), '@***');
  assert.equal(mask(' (@mail.example.co.uk)'), ' (@***)');
  assert.equal(mask('@renet said hi'), '@renet said hi');
});

test('#11643: code in a chat loses its decorator and $1 on screen (a known, accepted cost)', () => {
  assert.equal(mask('@app.route("/")'), '@***("/")');
  assert.equal(mask('echo $1'), 'echo $**');
  assert.equal(mask('@renet thanks'), '@renet thanks');
});

test('#11643: a long run of address-like text stays quick', () => {
  const big = 'a'.repeat(200000) + ' @ ' + 'b.'.repeat(50000) + ' x@' + 'c-'.repeat(50000) + ' y@d.' + 'e'.repeat(100000);
  const t = Date.now();
  mask(big);
  assert.ok(Date.now() - t < 2000, 'took ' + (Date.now() - t) + 'ms');
});

test('#11643: a dollar figure is hidden, whole or with cents', () => {
  assert.equal(mask('about $12.40 at API prices'), 'about $** at API prices');
  assert.equal(mask('$1,200 a month, then $ 0.0041'), '$** a month, then $**');
});

test('#11649, #11652: characters an address may hold and a punycode last label (either case) leave the screen', () => {
  assert.strictEqual(mask('first&last@x.com'), 'f***@***');
  assert.strictEqual(mask('mailto:a=b@c.co'), 'mailto:a***@***');
  assert.strictEqual(mask('ops!team@z.org'), 'o***@***');
  assert.strictEqual(mask('write a@b.xn--p1ai now'), 'write a***@*** now');
  assert.strictEqual(mask('see @b.xn--p1ai'), 'see @***');
  // kosmos#11652: a domain is not case-sensitive, so an upper-case punycode label is masked whole too.
  assert.strictEqual(mask('write x@y.XN--P1AI now'), 'write x***@*** now');
  assert.strictEqual(mask('see @y.XN--P1AI'), 'see @***');
  assert.strictEqual(mask('x@y.Xn--p1ai and x@y.xN--p1ai'), 'x***@*** and x***@***');
});

test('#11649, #11652: a URL user name, password and host (an IPv6 one too) leave the screen', () => {
  assert.strictEqual(mask('https://user:pass@host.com/x'), 'https://***:***@***/x');
  assert.strictEqual(mask('HTTPS://user:pass@host.com/x'), 'HTTPS://***:***@***/x');
  // An empty user (the redis form) is still the user:password@ shape, so no letter of the password shows.
  assert.strictEqual(mask('redis://:hunterpw@redis.corp.com:6379'), 'redis://***:***@***:6379');
  assert.strictEqual(mask('https://u:p@my_corp.com/x'), 'https://***:***@***/x');
  const longHost = Array.from({ length: 5 }, () => 'b'.repeat(60)).join('.') + '.corp.com';
  assert.strictEqual(mask('https://u:p@' + longHost + '/x'), 'https://***:***@***/x');
  // kosmos#11652: a bracketed IPv6 host, which used to leave user name and password showing.
  assert.strictEqual(mask('https://u:p@[::1]:80/'), 'https://***:***@***:80/');
  assert.strictEqual(mask('https://admin:hunter2@[fe80::1]/x'), 'https://***:***@***/x');
  assert.strictEqual(mask('https://u:p@[FE80::1]/x'), 'https://***:***@***/x');
  assert.strictEqual(mask('https://u:p@[deadbeef]/x'), 'https://***:***@***/x');
  // Text run straight on after the bracket is part of the host and goes with it.
  assert.strictEqual(mask('see https://u:p@[::1]evil.corp.com/x'), 'see https://***:***@***/x');
  // The shapes the comment names as not caught stay as they were (a zone id, a one-character bracket).
  assert.strictEqual(mask('https://u:p@[fe80::1%25en0]/x'), 'https://u:p@[fe80::1%25en0]/x', 'a known gap, not a regression: update this and the comment\'s list when fixed');
  assert.strictEqual(mask('https://u:p@[a]/x'), 'https://u:p@[a]/x', 'a known gap, not a regression: update this and the comment\'s list when fixed');
  // The bracket takes 2 to 45 characters: 45 is masked, 46 is the known gap the comment names.
  assert.strictEqual(mask('https://u:p@[' + ':'.repeat(45) + ']/x'), 'https://***:***@***/x');
  assert.strictEqual(mask('https://u:p@[' + ':'.repeat(46) + ']/x'), 'https://u:p@[' + ':'.repeat(46) + ']/x', 'a known gap, not a regression: update this and the comment\'s list when fixed');
  // The browser check blurs the scan preview through a probe with its class; this holds the builder to that class.
  assert.ok(PAGE.includes("'<textarea class=\"fr-scanpreview\" id=\"scanprev-'"), 'the first-run scan preview is still built with class fr-scanpreview');
});

test('#11649: a raw @ in a password hides user, password and the domain after it', () => {
  assert.strictEqual(mask('https://u:p@ss@corp.com/x'), 'https://***:***@***@***/x');
  assert.strictEqual(mask('ftp://a:b@c.io@corp.com'), 'ftp://***:***@***@***');
});

test('#11649: an address inside a URL keeps its domain hidden, a separator or a port never uncovers it', () => {
  for (const s of ['see https://example.com?email=bob@corp.com', 'https://pat@corp.com', 'https://jo@corp.com:pw@host.com', 'https://a.io/#x=bob@corp.com',
    '[http://host:8080](mailto:bob@corp.com)', 'https://a.com:443;me@corp.com', 'http://h:1,bob@corp.com', 'see (https://x:y"bob@corp.com)']) {
    const m = mask(s);
    assert.ok(!m.includes('corp.com') && !m.includes('bob') && !m.includes('pat@'), s + ' -> ' + m);
  }
});

test('#11649: nothing the earlier mask hid shows (the host beside an address, a database URL, IDN and underscore hosts)', () => {
  for (const s of ['https://jo:pw@corp.com,bob@corp.com', 'https://user:pass@corp.com bob@corp.com', 'postgres://admin:hunter2@db.corp.com/x',
    'https://u:p@ss@corp.com/x', 'ftp://a:b@c.io@corp.com', 'https://u:p@host.io/a/b@corp.com', 'https://u:p@my_corp.com/x',
    'redis://:hunterpw@redis.corp.com:6379', 'https://admin:pw@\u0939\u093f\u0928\u094d\u0926\u0940.corp.com/x', 'https://admin:hunter2@[fe80::1]/x']) {
    const m = mask(s);
    assert.ok(!m.includes('corp.com') && !m.includes('hunter') && !m.includes('admin') && !m.includes('u:p') && !m.includes('a:b'), s + ' -> ' + m);
    assert.strictEqual(mask(m), m, s);
  }
});

test('#11649, #11652: masking the new shapes twice changes nothing more', () => {
  for (const s of ['first&last@x.com', 'https://user:pass@host.com/x', 'a@b.xn--p1ai', 'x@y.XN--P1AI', 'https://user:pa/ss@host.com',
    'https://u:p@ss@host.com/x', '[http://host:8080](mailto:bob@corp.com)', 'redis://:hunterpw@redis.corp.com:6379', 'https://u:p@[::1]:80/',
    'https://admin:pw@\u0939\u093f\u0928\u094d\u0926\u0940.corp.com/x', 'HTTPS://user:pass@host.com/x', 'https://u:p@[deadbeef]/x',
    'https://u:p@[FE80::1]/x', 'see https://u:p@[::1]evil.corp.com/x']) assert.strictEqual(mask(mask(s)), mask(s), s);
});

test('#11655: an address on a bracketed IP literal shows only its first letter, and masks the same twice', () => {
  assert.strictEqual(mask('mail jo@[1.2.3.4] now'), 'mail j***@*** now');
  assert.strictEqual(mask('jo@[::1]'), 'j***@***');
  assert.strictEqual(mask('jo@[IPv6:::1]'), 'j***@***');
  assert.strictEqual(mask('JO@[FE80::1]'), 'J***@***');
  assert.strictEqual(mask('jo@[ipv6:::1]'), 'j***@***');
  assert.strictEqual(mask('jo@[IPV6:::1]'), 'j***@***');
  // Any short bracket of hex digits, colons and dots is taken, an IP or not: more is hidden, never less.
  assert.strictEqual(mask('jo@[dead]'), 'j***@***');
  // An ordinary address just before one on a bracket keeps its mask: the bracket pass runs after the address pass.
  assert.strictEqual(mask('pat@example.com/jo@[::1]'), 'p***@***/***@***');
  assert.strictEqual(mask('pat@example.com?cc=jo@[1.2.3.4]'), 'p***@***?***@***');
  assert.strictEqual(mask('pat@example.com, jo@[::1]'), 'p***@***, j***@***');
  // A URL's user:password on a bracketed host is still the URL pass's, so the scheme stays and the user goes.
  assert.strictEqual(mask('https://jo:pw@[::1]/x'), 'https://***:***@***/x');
  assert.strictEqual(mask('https://u:p@[IPv6:::1]/x'), 'https://***:***@***/x');
  assert.strictEqual(mask('jo@[1.2.3.4].corp.com'), 'j***@***');
  // Control: a bracket holding anything else is left as it was.
  assert.strictEqual(mask('jo@[fe80::1%25en0]'), 'jo@[fe80::1%25en0]', 'a known gap, in the comment\'s not-caught list');
  // A bracket with no name before its @ is the half of an address split across elements, like see @example.com.
  assert.strictEqual(mask('see @[1.2.3.4]'), 'see @***');
  assert.strictEqual(mask('@[10.0.0.5]'), '@***');
  assert.strictEqual(mask('jo@[1.2.3.4]@[::1]'), 'j***@***@***');
  assert.strictEqual(mask('a@b.com@[10.0.0.5]'), 'a***@***@***');
  for (const s of ['mail jo@[1.2.3.4] now', 'jo@[::1]', 'jo@[IPv6:::1]', 'https://jo:pw@[::1]/x', 'https://u:p@[IPv6:::1]/x', 'jo@[1.2.3.4].corp.com',
    'JO@[FE80::1]', 'jo@[ipv6:::1]', 'jo@[IPV6:::1]', 'jo@[dead]', 'pat@example.com/jo@[::1]', 'pat@example.com?cc=jo@[1.2.3.4]',
    'see @[1.2.3.4]', '@[10.0.0.5]', 'jo@[1.2.3.4]@[::1]', 'a@b.com@[10.0.0.5]']) assert.strictEqual(mask(mask(s)), mask(s), s);
});

test('#11643: text with no email and no dollar figure is left exactly as it was', () => {
  for (const s of ['Hello', '@renet said hi', 'costs 5 dollars', '$HOME/work', 'a @ b.com', '', 'x@y']) assert.equal(mask(s), s, s);
  assert.equal(mask(undefined), undefined);
});

test('#11643: masking twice changes nothing more, so the page watcher cannot loop on its own writes', () => {
  for (const s of ['pat@example.com paid $9.99', 'Total: $1,234.56 for dana@example.org', '@example.com']) {
    assert.equal(mask(mask(s)), mask(s), s);
  }
});
