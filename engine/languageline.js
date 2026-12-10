'use strict';
/**
 * kosmos#5080 item 4: the one copy of the words `kosmos language` prints, used by both CLIs (install/kosmos
 * cmd_language and tools/windows/kosmos-cli.js verbLanguage), so the two cannot drift. It reads GET /api/agent-language
 * (server.js agentLanguageBody): the person's choice, and what Automatic reads on this computer and from where
 * (engine/personlanguage.js read(), its `via`). Board text never prints as an extra line: control characters are replaced.
 */

const clean = (v) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ');
const str = (v) => (typeof v === 'string' && v.trim() ? clean(v).trim() : '');

/* Where Automatic's language was read, by personlanguage.read()'s `via`. A value not listed here prints as unknown. */
const SOURCES = {
  'mac-languages': "this computer's language list (macOS)",
  'windows-languages': "this computer's language list (Windows)",
  override: 'the AGENT_WORKFORCE_PERSON_LOCALE setting',
  fallback: "this computer's region or locale setting, a fallback",
};

/* Where Automatic read its language: "this computer's language list (Windows)". */
function sourceWords(a) {
  return (a && SOURCES[a.via]) || 'a source Kosmos did not name';
}

/** `{ lines }` to print, or `{ fail }`: the board's answer to GET /api/agent-language, as the CLIs say it. */
function answer(status, json) {
  const err = json && typeof json.error === 'string' ? clean(json.error).replace(/[.\s]+$/, '') : '';
  if (status >= 500 || (status >= 400 && !err)) return { fail: 'Kosmos could not read the agents\' language just now' + (err ? ': ' + err : '') + '. Try again in a minute.' };
  if (status >= 400) return { fail: 'Kosmos refused that request: ' + err + '.' };
  if (!json || typeof json !== 'object' || typeof json.ok !== 'boolean') return { fail: 'Kosmos gave an answer we could not read about the agents\' language.' };
  const a = json.automatic && typeof json.automatic === 'object' ? json.automatic : null;
  const sure = !!(a && a.sure === true && str(a.name));
  // personlanguage.read: the AGENT_WORKFORCE_PERSON_LOCALE override comes before the choice in Settings (and before a
  // choice that cannot be read), so it is the language every agent's block is written in, whatever the choice says.
  if (sure && a.via === 'override') {
    return { lines: ['Agents write to you in ' + str(a.name) + ', set by the AGENT_WORKFORCE_PERSON_LOCALE environment variable on this board, which comes before the choice in Settings.'] };
  }
  if (!json.ok) {
    return { lines: ['The language choice saved in Settings could not be read, so nothing changes: each agent keeps the language it has, and a new agent writes in English.'] };
  }
  // personlanguage.tellAgent: a read that is not sure changes nothing, except that with Automatic SAVED (`saved`) it takes
  // out a language an earlier choice in Settings wrote.
  const found = '(' + (a && str(a.name) ? 'it found ' + str(a.name) + ' in ' + sourceWords(a) : 'it found nothing it could read') + ')';
  const notSure = 'Automatic could not be sure of this computer\'s language ' + found + (json.saved === true
    ? ', so it changes nothing, except that a language an earlier choice in Settings gave an agent is taken out, and that agent writes in English.'
    : ', so nothing changes: each agent keeps the language it has, and a new agent writes in English.');
  if (json.choice === 'auto') {
    // personlanguage.syncEveryone runs when the board starts and when Settings changes, so a sure read made later (after a
    // failed one at start) reaches running agents only then; a new agent gets it at once (create.js).
    return { lines: [sure ? 'Settings has Automatic, which reads ' + str(a.name) + ' from ' + sourceWords(a) + '. A new agent writes to you in it at once; running agents are told it when Kosmos starts.' : notSure] };
  }
  const options = Array.isArray(json.options) ? json.options : [];
  const picked = options.find((o) => o && o.tag === json.choice);
  const name = (picked && str(picked.name)) || str(json.choice) || 'a language Kosmos did not name';
  return { lines: ['Agents write to you in ' + name + ', chosen in Settings.',
    sure ? 'Automatic would be ' + str(a.name) + ', from ' + sourceWords(a) + '.'
      : 'Automatic could not be sure of this computer\'s language' + (a && str(a.name) ? ' (it found ' + str(a.name) + ' in ' + sourceWords(a) + ').' : '.')] };
}

module.exports = { answer, sourceWords, SOURCES, clean };
