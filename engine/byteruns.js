'use strict';

/* Long runs of byte numbers: text written out as its bytes, like `[104, 101, 108, 108, 111, ...]`.

   A run is at least MIN_RUN whole numbers from 0 to 255 with a comma, and at most one space, between them, and at least
   half of them 32 or more, as the bytes of text are. So a list of small counts stays readable, and so does every line
   whose numbers are few, larger than 255, or split by anything else (times, ports, sizes, versions, addresses).

   Used by the diagnostics file, the feedback report and the community post check, each on purpose. It is not part of
   secretmask or of diagredact, which also decide about a person's own files, where rows of numbers are ordinary. */

const MIN_RUN = 16;
const BYTE = '(?:25[0-5]|2[0-4][0-9]|1[0-9][0-9]|[1-9]?[0-9])';
// Bounded work: a start that is not a run is given up after MIN_RUN numbers, and a run is read once.
const RUN = new RegExp('(?<![0-9.])' + BYTE + '(?:, ?' + BYTE + '){' + (MIN_RUN - 1) + ',}(?![0-9.])', 'g');

function readsAsText(run) {
  const numbers = run.split(',');
  return numbers.filter((n) => Number(n) >= 32).length * 2 >= numbers.length;
}

/* `text` with each run replaced by `mark`. */
function maskByteRuns(text, mark) {
  if (typeof text !== 'string' || !text) return text;
  return text.replace(RUN, (run) => (readsAsText(run) ? mark : run));
}

function hasByteRun(text) {
  return typeof text === 'string' && (text.match(RUN) || []).some(readsAsText);
}

module.exports = { maskByteRuns, hasByteRun, MIN_RUN };
