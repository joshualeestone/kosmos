// kosmos#9308 probe (never merge): ordinary saves on the folder given, as engine/securewrite.test.js's #9268 control does them.
const fs = require('node:fs'); const path = require('node:path'); const sw = require('./engine/securewrite.js');
const label = process.argv[2]; const dir = fs.mkdtempSync(path.join(process.argv[3], 'p9308-'));
const N = Number(process.argv[4] || 200); let refused = 0, other = 0, retried = 0, first = '';
const realOpen = fs.openSync; const realWarn = console.warn, realErr = console.error, realLog = console.log; let logged = 0;
const hook = (f) => (...a) => { if (/9308|refused/i.test(a.join(' '))) logged++; return f(...a); };
for (let i = 0; i < N; i++) {
  const file = path.join(dir, 'f' + (i % 5) + '.json'); let opens = 0;
  fs.openSync = (...a) => { if (a[1] === 'wx' || (typeof a[1] === 'number' && (a[1] & fs.constants.O_CREAT))) opens++; return realOpen(...a); };
  console.error = hook(realErr); console.warn = hook(realWarn); console.log = hook(realLog);
  try { sw.writeSecret(file, 'plain-' + i, 0o600, { atomicOnly: true }); if (opens > 1) retried++; if (fs.readFileSync(file, 'utf8') !== 'plain-' + i) { other++; first = first || 'wrong bytes read back'; } }
  catch (e) { if (e.code === 'ERR_KOSMOS_TEMP_SWAPPED') refused++; else other++; first = first || (e.code + ' ' + e.message).slice(0, 300); }
  fs.openSync = realOpen; console.error = realErr; console.warn = realWarn; console.log = realLog;
}
// the raw answers the rules read, and the control: a swap must be seen
const a = path.join(dir, 'a.tmp'), b = path.join(dir, 'b.tmp'); const fd = fs.openSync(a, 'wx'); const m = fs.fstatSync(fd, { bigint: true }); const n = fs.lstatSync(a, { bigint: true });
let swap = 'n/a';
try { fs.writeFileSync(b, ''); const fb = fs.lstatSync(b, { bigint: true }); try { fs.renameSync(b, a); } catch (e) { fs.renameSync(a, a + '.x'); fs.renameSync(b, a); } const n2 = fs.lstatSync(a, { bigint: true }); swap = (n2.ino !== m.ino || n2.dev !== m.dev) ? 'seen' : 'NOT SEEN (ino ' + m.ino + '=' + n2.ino + ')'; void fb; } catch (e) { swap = 'error ' + e.code; }
fs.closeSync(fd); let link = 'n/a'; try { fs.writeFileSync(path.join(dir, 'l1'), 'x'); fs.linkSync(path.join(dir, 'l1'), path.join(dir, 'l2')); link = 'nlink ' + fs.lstatSync(path.join(dir, 'l1')).nlink; } catch (e) { link = e.code; }
console.log('P9308 ' + label + ' saves=' + N + ' refused=' + refused + ' retried=' + retried + ' otherErrors=' + other + ' logLines=' + logged + ' | sameIno=' + (m.ino === n.ino) + ' sameDev=' + (m.dev === n.dev) + ' ino0=' + (m.ino === 0n) + ' nlink=' + n.nlink + ' swap=' + swap + ' hardlink=' + link + (first ? ' | first: ' + first : ''));
