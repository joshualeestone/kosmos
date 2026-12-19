'use strict';

/**
 * The composer's `/giphy <words>` (kosmos#10648), the board side.
 *
 * 🔑 WHO TALKS TO WHOM, and why:
 *   - SEARCH goes to our coordinator (`POST /v1/mac/gifs/search`, signed by this computer through the tunnel's
 *     `mac-request` verb). The coordinator adds our GIPHY key, which never reaches a Mac, asks GIPHY at rating G and
 *     answers with one result. It also decides the plan rules (family off, a company's switch) and the limits, so an
 *     old or altered board cannot get around them. This file checks the same rules first only so a person gets the
 *     right sentence without a round trip.
 *   - PICTURES come from GIPHY's media hosts, fetched by THIS board through unfurl's guarded fetch (public addresses
 *     only, capped, raster only) and handed to the page from the board's own origin. The page, and so the person's
 *     browser, never contacts GIPHY.
 *   - SEND keeps a COPY: the picture is stored as an ordinary attachment, so it shows on the desktop, the web and the
 *     iPhone through the path every attached image already takes, and it survives GIPHY removing it.
 *
 * 🛑 The search words are never logged.
 */

const MAX_QUERY_CHARS = 50;   // the coordinator's own limit (kosmos-relay coordinator/src/gifs.rs)
const MAX_OFFSET = 49;        // how far Shuffle may walk
const ATTRIBUTION = 'Powered by GIPHY';
const SEARCH_PATH = '/v1/mac/gifs/search';

/* The coordinator's media rule, held here again before anything is fetched: https, one of GIPHY's media hosts, no
   user, port, query or fragment, and a plain path. The coordinator already sent only such addresses; this board
   asks for nothing that is not one, whatever it is told (a redirect from there is followed under unfurl's own
   public-address guard). */
function mediaUrlOk(raw) {
  if (typeof raw !== 'string' || raw.length > 500) return false;
  const m = /^https:\/\/([a-z0-9.]+)(\/[A-Za-z0-9/._-]{1,400})$/.exec(raw);
  if (!m) return false;
  const host = m[1];
  return host === 'i.giphy.com' || host === 'media.giphy.com' || /^media[0-4]\.giphy\.com$/.test(host);
}

/* The words as GIPHY will get them: control characters out, runs of space folded. '' when there are none. */
function foldWords(raw) {
  return String(raw == null ? '' : raw).replace(/[\u0000-\u001f\u007f]/g, ' ').split(/\s+/).filter(Boolean).join(' ');
}

/* What `/giphy ...` typed in a composer asks for: { words } (possibly ''), or null when the text is not the command.
   Only the exact command word, case-insensitive, first in the text (spaces around it ignored): "/giphys" is ordinary text. */
function parseCommand(text) {
  const m = /^\/giphy(?:\s+([\s\S]*))?$/i.exec(String(text == null ? '' : text).trim());
  return m ? { words: foldWords(m[1] || '') } : null;
}

/** Whether `/giphy` can be used on this computer: { ok: true } | { ok: false, because }. Never throws. */
function available() {
  let remote;
  try { remote = require('./remote'); } catch { return { ok: false, because: 'GIF search is not available on this computer' }; }
  try { if (!remote.enrolled()) return { ok: false, because: 'GIF search needs this computer connected to Kosmos+' }; }
  catch { return { ok: false, because: 'GIF search needs this computer connected to Kosmos+' }; }
  try { return require('./orgpolicy').gifsAllows(); }
  // A policy or enrollment record that cannot be read: closed, as contactAllows's callers treat it.
  catch { return { ok: false, because: 'GIF search is off because this computer\'s plan could not be read' }; }
}

/* A picture as the coordinator sent it, or null. */
function pictureOf(p) {
  if (!p || typeof p !== 'object' || !mediaUrlOk(p.url)) return null;
  const n = (v) => (Number.isInteger(v) && v > 0 && v <= 4096 ? v : null);
  const width = n(p.width); const height = n(p.height);
  if (!width || !height) return null;
  return { url: p.url, width, height };
}

/* kosmos#10648: the GIPHY account a GIF came from, for GIPHY's creator credit (terms section 5, "where available"), or ''.
   A username only: a letter or digit first, then letters, digits, _ and -. No "@" (it goes into a room message,
   where "@all" pages everyone), no dot (so no web address), no spaces (so no sentence), no "__" and no "-_" (the
   room renders __x__ as bold, and _x_ as italic when the first _ follows a non-word character, which inside a
   name can only be "-"). Anything else is left out
   rather than cleaned. Send carries back what the page was shown, unchecked against the search: the sender is the
   person on their own board, and this alphabet is all such a name can hold, so that is accepted (review 1). It can
   still spell an instruction (ignore_previous_instructions): the person sees it in the preview before Send. */
function userOf(v) {
  return typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,49}$/.test(v) && !/__|-_/.test(v) ? v : '';
}

/* The coordinator's refusal, as a sentence for the person. The status decides; the tunnel's own words are not shown,
   since they can name the coordinator's internals. */
function refusalSentence(r) {
  const status = r && r.refusal && r.refusal.status;
  const code = r && r.refusal && r.refusal.code;
  // A plan this board knows to refuse GIFs is refused before asking (available); a 403 here can also be a computer
  // still waiting to be allowed, so the sentence names neither.
  if (status === 403) return 'GIF search is not available for this computer right now';
  // A coordinator that does not have the search yet.
  if (status === 404) return 'GIF search is not available on Kosmos+ yet';
  // kosmos#10648: a coordinator that has the search but no GIPHY key filed answers 503 gifs_not_configured. Waiting a
  // minute will not change that, so it reads as not there yet; any other 503 is a moment and says try again.
  if (status === 503 && code === 'gifs_not_configured') return 'GIF search is not available on Kosmos+ yet';
  if (status === 429) return 'GIF search has reached its limit for now; try again later';
  if (status === 400) return 'GIF search could not use those words; try other words';
  if (r && r.notSent && r.because) return r.because;
  return 'GIF search is not answering right now; try again in a minute';
}

/**
 * One result for `words` at `offset`: { ok: true, gif: { id, title, preview, send } | null, attribution } or
 * { ok: false, because }. `gif: null` means nothing (more) was found.
 */
async function search(words, offset) {
  const q = typeof words === 'string' ? foldWords(words) : '';
  if (!q) return { ok: false, because: 'type some words after /giphy, like /giphy high five' };
  if (q.length > MAX_QUERY_CHARS) return { ok: false, because: `keep the words to ${MAX_QUERY_CHARS} characters or fewer` };
  // No offset is the first result; anything else must be a whole number (a "3" is refused, never read as 0).
  if (offset !== undefined && offset !== null && !Number.isInteger(offset)) return { ok: false, because: 'that is not a place in the results' };
  const at = offset == null ? 0 : offset;
  if (at < 0 || at > MAX_OFFSET) return { ok: false, because: 'there are no more GIFs to shuffle through for those words' };
  const can = available();
  if (!can.ok) return { ok: false, because: can.because };
  let r;
  try { r = await require('./remote').macRequest('POST', SEARCH_PATH, { q, offset: at }); }
  catch { r = { ok: false }; }
  if (!r || !r.ok) {
    // The status and code only: the words are never logged.
    const f = r && r.refusal;
    console.warn('[gifs] search refused: ' + (f ? f.status + (f.code ? ' ' + f.code : '') : 'no answer from the coordinator'));
    return { ok: false, because: refusalSentence(r) };
  }
  const d = r.data;
  if (!d || typeof d !== 'object') return { ok: false, because: 'GIF search answered in a way we could not read' };
  if (d.gif === null) return { ok: true, gif: null, attribution: ATTRIBUTION };
  const g = d.gif;
  const id = g && typeof g.id === 'string' && /^[A-Za-z0-9]{1,64}$/.test(g.id) ? g.id : null;
  const preview = g && pictureOf(g.preview);
  const send = g && pictureOf(g.send);
  if (!id || !preview || !send) return { ok: true, gif: null, attribution: ATTRIBUTION };
  const title = typeof g.title === 'string' ? g.title.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 120) : '';
  return { ok: true, gif: { id, title, user: userOf(g.user), preview, send }, attribution: ATTRIBUTION };
}

/** The bytes of a GIPHY picture: { ok: true, type, bytes } | { ok: false, because }. GIFs only. */
async function picture(url) {
  if (!mediaUrlOk(url)) return { ok: false, because: 'that is not a GIPHY picture' };
  let got;
  try { got = await require('./unfurl').image(url); } catch { got = null; }
  if (!got || !got.ok) console.warn('[gifs] picture not fetched: ' + ((got && got.because) || 'no answer'));
  if (!got || !got.ok) return { ok: false, because: (got && got.because) || 'we could not fetch that GIF' };
  // The label and the bytes both: a GIF starts with GIF87a or GIF89a.
  const head = got.bytes && Buffer.from(got.bytes.subarray(0, 6)).toString('latin1');
  if (got.type !== 'image/gif' || (head !== 'GIF87a' && head !== 'GIF89a')) return { ok: false, because: 'that GIF came back as something else' };
  return got;
}

/* The text a sent GIF carries: what agents read (they see no picture), and GIPHY's attribution in the message itself. */
function messageText(words, user) {
  // No "@": the words go into an ordinary message, and "/giphy @all party" must not page everyone in the room.
  const w = foldWords(words).replace(/@+/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY_CHARS);
  const by = userOf(user);
  return `GIF: ${w || 'GIF'} (${by ? `by ${by}, ` : ''}${ATTRIBUTION})`;
}

/* A file name for the copy: the words, letters and digits only, so the attachment reads well in Files. */
function fileName(words) {
  const slug = foldWords(words).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return `giphy-${slug || 'gif'}.gif`;
}

/**
 * Copy the GIF at `url` into `scope`/`owner`'s attachments, ready to send: { ok: true, attachment, text } or
 * { ok: false, because }. `attachment` is the row field the composer sends (attachments.rowField).
 */
async function attach(scope, owner, { url, words, user }) {
  const can = available();
  if (!can.ok) return { ok: false, because: can.because };
  const got = await picture(url);
  // unfurl's own words for its size cap say "show"; here the person is sending.
  if (!got.ok && /too large/.test(got.because || '')) return { ok: false, because: 'that GIF is too large to send; Shuffle for another' };
  if (!got.ok) return got;
  const attachments = require('./attachments');
  let rec;
  try { rec = attachments.save(scope, owner, { name: fileName(words), type: 'image/gif', bytes: got.bytes }); }
  catch (err) { return { ok: false, because: (err && !err.code && err.message) ? String(err.message) : 'we could not keep that GIF' }; }
  return { ok: true, attachment: attachments.rowField(rec), text: messageText(words, user) };
}

module.exports = {
  parseCommand, foldWords, mediaUrlOk, userOf, available, search, picture, attach, messageText, fileName,
  ATTRIBUTION, MAX_QUERY_CHARS, MAX_OFFSET, SEARCH_PATH,
};
