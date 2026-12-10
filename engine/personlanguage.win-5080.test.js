'use strict';
require('../test-support/tmpscope'); // this file's temp dirs, removed when it exits (#9104)

/* kosmos#5080 item 2: on Windows the person's language is the first entry of their language list, read from
   HKCU\Control Panel\International\User Profile (value Languages) with reg.exe. Measured on GitHub's Windows runner
   (run 47463747569): that list followed Set-WinUserLanguageList at once and ignored the region; Node's Intl followed
   the region. */

const test = require('node:test');
const assert = require('node:assert/strict');
const pl = require('./personlanguage');

const REG = (value) => '\r\nHKEY_CURRENT_USER\\Control Panel\\International\\User Profile\r\n    Languages    REG_MULTI_SZ    ' + value + '\r\n\r\n';
const AUTO = { ok: true, choice: pl.AUTO };

test('#5080: the first entry of the Windows language list, and only the first', () => {
  assert.equal(pl.winPreferred(() => REG('es-MX\\0en-US')), 'es-MX');
  assert.equal(pl.winPreferred(() => REG('pt-BR')), 'pt-BR', 'a list of one');
  assert.equal(pl.winPreferred(() => REG('es-ES_tradnl\\0en-US')), 'es-ES-tradnl', 'a sort order spelled with an underscore');
  assert.equal(pl.winPreferred(() => REG('zh-Hans-CN\\0en-US')), 'zh-Hans-CN', 'a script subtag');
  assert.equal(pl.winPreferred(() => REG('english\\0es-MX')), null, 'a first entry that is not a tag is not sure, never the second one');
  assert.equal(pl.winPreferred(() => REG('')), null);
  assert.equal(pl.winPreferred(() => REG('qps-ploc\\0en-US')), null, 'a pseudo-locale is not a language a person reads');
  assert.equal(pl.winPreferred(() => REG('qaa\\0en-US')), null, 'nor is any private-use language');
  assert.equal(pl.winPreferred(() => REG('qps_ploc\\0en-US')), null, 'nor its underscore spelling');
  for (const special of ['und', 'zxx', 'mul', 'mis']) assert.equal(pl.winPreferred(() => REG(special + '\\0en-US')), null, special);
  assert.equal(pl.winPreferred(() => REG('quz-PE\\0en-US')), 'qu-PE', 'CONTROL: Quechua (quz, canonical qu) is a real language, outside the private-use range');
  assert.equal(pl.winPreferred(() => REG('') + 'es-MX\r\n'), null, 'an empty value never takes the next line');
  assert.equal(pl.winPreferred(() => 'ERROR: The system was unable to find the specified registry key or value.'), null);
  assert.equal(pl.winPreferred(() => { throw new Error('timed out'); }), null);
});

test('#5080: reg.exe is asked by its absolute path, for the one value', () => {
  let asked;
  pl.winPreferred((cmd, args) => { asked = { cmd, args }; return REG('es-MX'); }, { SystemRoot: 'D:\\Win\\' });
  assert.equal(asked.cmd, 'D:\\Win\\System32\\reg.exe');
  assert.deepEqual(asked.args, ['query', 'HKCU\\Control Panel\\International\\User Profile', '/v', 'Languages']);
  pl.winPreferred((cmd) => { asked = { cmd }; return ''; }, {});
  assert.equal(asked.cmd, 'C:\\Windows\\System32\\reg.exe', 'no SystemRoot: the default folder, never PATH');
});

test('#5080: on Windows the list is a sure read and comes before Node\'s locale (the region)', () => {
  const got = pl.read({ env: {}, platform: 'win32', choice: AUTO, run: () => REG('es-MX\\0en-US'), intl: 'fr-FR' });
  assert.deepEqual([got.tag, got.sure, got.from, got.via], ['es-MX', true, 'computer', 'windows-languages']);
  const failed = pl.read({ env: {}, platform: 'win32', choice: AUTO, run: () => { throw new Error('x'); }, intl: 'fr-FR' });
  assert.deepEqual([failed.tag, failed.sure, failed.via], ['fr-FR', false, 'fallback'], 'CONTROL: a failed read falls back to the region, not sure');
  const asked = [];
  assert.equal(pl.read({ env: {}, platform: 'linux', choice: AUTO, run: (cmd) => { asked.push(cmd); return REG('es-MX'); }, intl: 'fr-FR' }).sure, false);
  assert.equal(asked.some((c) => /reg\.exe$/i.test(c)), false, 'reg is never asked off Windows');
  assert.equal(pl.read({ env: {}, platform: 'win32', choice: { ok: true, choice: 'en' }, run: () => REG('es-MX') }).tag, 'en', 'the Settings choice still comes first');
});

test('#5080: on Windows, real reg.exe output of a two-entry list parses to its first entry (a scratch key, removed after)', { skip: process.platform !== 'win32' && 'Windows only' }, () => {
  const { execFileSync } = require('node:child_process');
  const reg = (process.env.SystemRoot || 'C:\\Windows') + '\\System32\\reg.exe';
  const key = 'HKCU\\Software\\KosmosTest5080-' + process.pid;
  execFileSync(reg, ['add', key, '/v', 'Languages', '/t', 'REG_MULTI_SZ', '/d', 'es-MX\\0en-US', '/f'], { stdio: 'ignore', windowsHide: true });
  try {
    assert.equal(pl.winPreferred(undefined, undefined, key), 'es-MX', 'the separator and the line shape are what reg.exe prints');
  } finally { execFileSync(reg, ['delete', key, '/f'], { stdio: 'ignore', windowsHide: true }); }
});

test('#5080: on a real Windows computer the person\'s own list answers with a well-formed tag', { skip: process.platform !== 'win32' && 'Windows only' }, (t) => {
  const tag = pl.winPreferred();
  console.log('MEASURED: #5080 this Windows computer\'s language list starts with ' + tag);
  // No value at all is a computer (or runner image) with no language list, not a defect of this code: said, not red.
  // The arm above is the one that can fail on a parse; this one records what the runner holds.
  if (tag === null) { t.skip('no Languages value on this computer'); return; }
  assert.ok(tag && /^[a-z]{2,3}(-|$)/i.test(tag), 'reg.exe read the language list: ' + tag
    + ' (if this is null on CI, the runner image has no Languages value: an image change, not this PR)');
});
