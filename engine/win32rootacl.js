'use strict';
/**
 * kosmos#8439: on Windows, Kosmos's own data folder (store.ROOT) is made reachable only by the person, SYSTEM and
 * Administrators, so every secret the board keeps in it inherits that: the board token, sender tokens, member and
 * sealing keys, provider keys, community keys, undo copies, and whatever a later writer adds. File modes mean nothing on
 * Windows (Node's chmod only toggles read-only), so the access list is what counts.
 *
 * Measured on the Windows box: inside the person's profile (%APPDATA%\Kosmos) the folder already inherits exactly
 * those three, so nothing is changed there. A data folder moved outside the profile (AGENT_WORKFORCE_DATA under C:\tmp,
 * say) inherits BUILTIN\Users: read and Authenticated Users: create, so every secret in it was readable by every local
 * account. That folder is protected here once: its inheritance is broken and only the three are granted, for it and
 * everything in it (Windows carries a folder's new inheritable list down to what is already inside).
 *
 * The folder, not each write: the board writes secrets four ways (securewrite.writeSecret, eight hand-rolled writers,
 * appends, copyFileSync; survey on #8439), and an append or a copy takes the folder's inherited list, so a per-write
 * step could never carry them all. The connector's own files under remote\ already set their list (kosmos-relay
 * winacl.rs, #4597); this does not touch them beyond what inheritance does.
 *
 * decide(answer) is the pure rule, so the suites can check it on any computer. ensurePrivateRoot never throws and never
 * blocks the board: it reports what it found and did.
 */
const cp = require('node:child_process');
const path = require('node:path');
const recordacl = require('./win32recordacl');

const { SYSTEM_SID, ADMINISTRATORS_SID, CREATOR_OWNER_SID } = recordacl;
const FAT = /^(FAT|FAT12|FAT16|FAT32|exFAT)$/i;
/* A folder with a million files takes a while to carry a new list down to; the board does not wait for it anyway. */
const ICACLS_TIMEOUT_MS = 10 * 60 * 1000;

/**
 * What to do with one folder. `answer` is win32recordacl.readAcls's shape for a single folder:
 * { user, dirs: [{ dir, owner, format?, rules: [{ sid, name, allow }] }] }.
 * Returns 'private' (only the person, SYSTEM, Administrators, or CREATOR OWNER are allowed in), 'protect' (anyone else
 * is), 'fat' (the drive keeps no access lists), or 'unreadable'.
 */
function decide(answer) {
  if (!answer || typeof answer.user !== 'string' || !answer.user) return 'unreadable';
  let dirs = answer.dirs;
  if (dirs && !Array.isArray(dirs)) dirs = [dirs];   // ConvertTo-Json writes a one-item array as the item
  if (!Array.isArray(dirs) || dirs.length !== 1 || !dirs[0] || typeof dirs[0].dir !== 'string') return 'unreadable';
  const d = dirs[0];
  if (typeof d.format === 'string' && FAT.test(d.format)) return 'fat';
  let rules = d.rules;
  if (rules && !Array.isArray(rules)) rules = [rules];
  if (!Array.isArray(rules)) return 'unreadable';
  const own = new Set([answer.user, SYSTEM_SID, ADMINISTRATORS_SID, CREATOR_OWNER_SID]);
  for (const r of rules) {
    if (!r || typeof r.sid !== 'string') return 'unreadable';
    if (r.allow === true && !own.has(r.sid)) return 'protect';
  }
  return 'private';
}

/* icacls's arguments: inheritance off (nothing copied from the parent), and exactly the three, for this folder and,
   through (OI)(CI), every file and folder inside. *SID form, so no account name has to be spelt in any language. */
function icaclsArgs(root, userSid) {
  return [root, '/inheritance:r',
    '/grant:r', `*${userSid}:(OI)(CI)F`, `*${SYSTEM_SID}:(OI)(CI)F`, `*${ADMINISTRATORS_SID}:(OI)(CI)F`, '/Q'];
}

function runIcacls(args, { env = process.env } = {}) {
  const exe = path.win32.join(env.SystemRoot || process.env.SystemRoot || 'C:\\Windows', 'System32', 'icacls.exe');
  return new Promise((resolve, reject) => {
    cp.execFile(exe, args, { encoding: 'utf8', timeout: ICACLS_TIMEOUT_MS, windowsHide: true, maxBuffer: 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) { reject(new Error(String(stderr || stdout || err.message).trim().split(/\r?\n/)[0] || 'icacls failed')); return; }
      resolve();
    });
  });
}

/**
 * Makes `root` the person's own on Windows, if it is not already. Resolves to { outcome, detail }:
 *   'private'    nothing to do (the usual case: the folder is in the person's profile);
 *   'protected'  it was reachable by others, and now is not (read again to be sure);
 *   'fat'        the drive keeps no access lists, so nothing in it can be private (said once, here);
 *   'failed'     it could not be read, or protecting it did not take: detail says why;
 *   'skipped'    not Windows.
 * Never throws.
 */
async function ensurePrivateRoot(root, opts = {}) {
  const platform = opts.platform || process.platform;
  if (platform !== 'win32') return { outcome: 'skipped', detail: 'not Windows' };
  const read = opts.read || recordacl.readAcls;
  const icacls = opts.icacls || runIcacls;
  let answer;
  try { answer = await read([root], opts); } catch (e) { return { outcome: 'failed', detail: `could not read its access list (${(e && e.message) || e})` }; }
  const first = decide(answer);
  if (first === 'private') return { outcome: 'private', detail: null };
  if (first === 'fat') return { outcome: 'fat', detail: `${root} is on a drive that keeps no permissions, so the secrets in it cannot be kept private; keep the Kosmos data folder on an NTFS drive` };
  if (first === 'unreadable') return { outcome: 'failed', detail: 'its access list could not be read' };
  try { await icacls(icaclsArgs(root, answer.user), opts); } catch (e) { return { outcome: 'failed', detail: `could not make it private (${(e && e.message) || e})` }; }
  let after;
  try { after = await read([root], opts); } catch (e) { return { outcome: 'failed', detail: `made it private but could not read it again (${(e && e.message) || e})` }; }
  if (decide(after) !== 'private') return { outcome: 'failed', detail: 'it is still reachable by others after making it private' };
  return { outcome: 'protected', detail: null };
}

module.exports = { decide, icaclsArgs, ensurePrivateRoot };
