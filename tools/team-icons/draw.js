'use strict';
/* One icon as an SVG: [ground top, ground bottom, drawing on a 256 square]. `id` must be unique on the page. */
exports.draw = (id, [a, b, art]) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><defs><linearGradient id="g-${id}" x1="0" y1="0" x2="0" y2="1">`
  + `<stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="256" height="256" rx="58" fill="url(#g-${id})"/>${art}</svg>`;
