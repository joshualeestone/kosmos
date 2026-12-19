'use strict';

/* Long runs of byte numbers: text written out as its bytes, like `[104, 101, 108, 108, 111, ...]`.

   A run is whole numbers from 0 to 255 with a comma, and perhaps spaces or a line break, between them. It is long when
   it holds MIN_RUN numbers in a row of which at least half are 32 or more, as the bytes of text are. So a list of small
   counts stays readable, and so does every line whose numbers are few, larger than 255, decimal, or split by anything
   else (times, ports, sizes, versions, addresses).

   Used by the diagnostics file, the feedback report and the community post check, each on purpose. It is not part of
   secretmask or of diagredact, which also decide about a person's own files, where rows of numbers are ordinary.

   One pass over the numbers, with no repeated group in a pattern, so a very long run costs its length and no more. */

const MIN_RUN = 16;
const MAX_GAP = 64;   // characters between two numbers: the comma, and the indent of a list printed over several lines
const GAP = /^,(?:\s|\\[nrt])*$/;   // a line break can also be written out, as it is inside a JSON string
const digit = (c) => c >= '0' && c <= '9';

/* Where each long run starts and ends in `text`: [[from, to], ...]. */
function byteRuns(text) {
  const found = [];
  let from = -1, to = -1, long = false, recent = [];
  const close = () => { if (long) found.push([from, to]); from = -1; long = false; recent = []; };
  for (const m of text.matchAll(/[0-9]+/g)) {
    const start = m.index, end = start + m[0].length;
    const decimal = (text[start - 1] === '.' && digit(text[start - 2] || '')) || (text[end] === '.' && digit(text[end + 1] || ''));
    if (m[0].length > 3 || Number(m[0]) > 255 || decimal) { close(); continue; }
    if (from >= 0 && !(start - to <= MAX_GAP && GAP.test(text.slice(to, start)))) close();
    if (from < 0) from = start;
    to = end;
    recent.push(Number(m[0]) >= 32);
    if (recent.length > MIN_RUN) recent.shift();
    if (!long && recent.length === MIN_RUN) long = recent.filter(Boolean).length * 2 >= MIN_RUN;
  }
  close();
  return found;
}

/* `text` with each long run replaced by `mark`. */
function maskByteRuns(text, mark) {
  if (typeof text !== 'string' || !text) return text;
  let out = '', at = 0;
  for (const [from, to] of byteRuns(text)) { out += text.slice(at, from) + mark; at = to; }
  return at ? out + text.slice(at) : text;
}

/* The same for lines that were printed one after another, where a run can go on from one line to the next: each line
   keeps its place, with `mark` for its part of the run. `lead` matches what a line may start with before its own text
   (a log line's time), which does not end a run. */
function maskByteRunLines(lines, mark, lead) {
  /* Sticky, so it is tried at the start of a line only, never along a long line; without g, whose match has no index. */
  const once = lead && new RegExp(lead.source, lead.flags.replace(/[gy]/g, '') + 'y');
  const parts = lines.map((line) => {
    if (once) once.lastIndex = 0;
    const m = once && once.exec(line);
    return m && m.index === 0 ? [m[0], line.slice(m[0].length)] : ['', line];   // only what the line starts with
  });
  const runs = byteRuns(parts.map((p) => p[1]).join('\n'));
  if (!runs.length) return lines;
  let start = 0, r = 0;
  return parts.map(([before, text], n) => {
    const end = start + text.length;
    let out = '', at = start;
    while (r < runs.length && runs[r][0] < end) {
      const from = Math.max(runs[r][0], start), to = Math.min(runs[r][1], end);
      if (to > from) { out += text.slice(at - start, from - start) + mark; at = to; }
      if (runs[r][1] > end) break;   // it goes on in the next line
      r += 1;
    }
    const whole = at === start ? lines[n] : before + out + text.slice(at - start);
    start = end + 1;
    return whole;
  });
}

function hasByteRun(text) { return typeof text === 'string' && byteRuns(text).length > 0; }

module.exports = { maskByteRuns, maskByteRunLines, hasByteRun, MIN_RUN };
