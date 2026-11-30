'use strict';

/**
 * kosmos#9468 (Josh 2026-11-30): the text size of the whole app, a percent of the default, one field of settings.json.
 * The page scales its root font by it (web/index.html, --text-scale). The same steps are in the page's Text Size section,
 * and all but the default in its boot script; web.textsize-9468.test.js holds them together.
 */
const STEPS = Object.freeze([87.5, 100, 112.5, 125, 137.5]);
const DEFAULT = 100;

function valid(v) { return typeof v === 'number' && STEPS.includes(v); }

/** The stored size, or the default for none or one that is not a step (a hand-edited file never breaks the page). */
function settingFrom(settings) {
  const v = settings && settings.textSize;
  return valid(v) ? v : DEFAULT;
}

module.exports = { STEPS, DEFAULT, valid, settingFrom };
