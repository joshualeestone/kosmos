'use strict';
/**
 * kosmos#11171: every `kosmos post` that went ends by naming its own id and how to correct it. Tests that pin the words
 * about the delivery read the output through this, which takes that line off only when it is the LAST one, so a hint
 * printed anywhere else still fails them. The line itself is pinned in cli.post-corrects-11171.test.js.
 */
const LINE = /^ *Its id is m\d+: kosmos post --corrects m\d+ \S+ <new words> replaces it\.$/;
function withoutPostId(said) {
  if (Array.isArray(said)) return said.length && LINE.test(said[said.length - 1]) ? said.slice(0, -1) : said;
  const lines = String(said).split('\n');
  const end = lines[lines.length - 1] === '' ? lines.length - 2 : lines.length - 1;
  if (end >= 0 && LINE.test(lines[end])) lines.splice(end, 1);
  return lines.join('\n');
}
module.exports = { withoutPostId };
