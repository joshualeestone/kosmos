'use strict';
/* kosmos#11111: the marketplace is on unless it is set off, and New Agent then opens on it. A check about the plain
 * choice of three calls this on its page or context before the first goto, so that page reads the setting as off.
 * The marketplace itself is render-marketplace-10403.js. */
const marketplaceOff = (pageOrContext) => pageOrContext.route('**/api/marketplace-setting', (r) => r.fulfill({
  status: 200, contentType: 'application/json', body: '{"on":false,"ok":true}',
}));

/*
 * kosmos#11116: a check about the plain Team step needs the marketplace OFF on the board it drives, not only in its
 * page. Since kosmos#11111 a board with no saved setting reads ON, and then its team list (/api/teams/seeded) carries
 * the catalogue's workflow teams while a page-only stub says off.
 *
 * marketplaceOffForThisRun(name) saves the switch off in the board's own data root (AGENT_WORKFORCE_DATA, which
 * tools/browser-checks.sh hands the check: the same root the board was booted with), and puts back exactly what was
 * there when this process exits or gets SIGINT, SIGTERM or SIGHUP, so the shared board's later checks see what they saw
 * before. A SIGKILL cannot be caught.
 * The data root must be a sandbox (requireSandbox), since this writes a person's setting.
 *
 * It returns nothing to check: the caller asks the board (GET /api/marketplace-setting) and fails if it does not read
 * off, which is what proves the board and this process named the same root.
 */

const fs = require('node:fs');
const { requireSandbox } = require('./lib-sandbox-guard.js');

const BROWSER_CLOSE_MS = 3000;

function marketplaceOffForThisRun(name) {
  requireSandbox(name);
  const sw = require('../../engine/marketplaceswitch');
  let before = null;
  try { before = fs.readFileSync(sw.FILE, 'utf8'); } catch (e) { if (!e || e.code !== 'ENOENT') throw e; }
  let restored = false;
  const restore = () => {
    if (restored) return;
    restored = true;
    try {
      if (before === null) fs.rmSync(sw.FILE, { force: true });
      else fs.writeFileSync(sw.FILE, before);
    } catch (e) {
      process.stderr.write(`${name}: could not put the marketplace setting back (${e && e.code})\n`);
      process.exitCode = 1;   // deliberate: a failed restore fails the run, even after the check's own exit(0)
    }
  };
  process.on('exit', restore);
  /* A signal skips 'exit'. Put the setting back at once, then end with the usual 128+n code: at once when nothing
     else listens for that signal, or after BROWSER_CLOSE_MS when something does (Playwright's handlers close the
     browser; for SIGTERM and SIGHUP they do not exit). */
  for (const [sig, n] of [['SIGHUP', 1], ['SIGINT', 2], ['SIGTERM', 15]]) {
    process.once(sig, () => {
      restore();
      if (process.listenerCount(sig) === 0) process.exit(128 + n);
      else setTimeout(() => process.exit(128 + n), BROWSER_CLOSE_MS);
    });
  }
  const saved = sw.setOn(false);
  if (!saved.ok) throw new Error(`${name}: could not turn the marketplace off in the sandbox (${saved.because})`);
}

module.exports = { marketplaceOff, marketplaceOffForThisRun };
