'use strict';
/* kosmos#11111: the marketplace is on unless it is set off, and New Agent then opens on it. A check about the plain
 * choice of three calls this on its page or context before the first goto, so that page reads the setting as off.
 * The marketplace itself is render-marketplace-10403.js. */
const marketplaceOff = (pageOrContext) => pageOrContext.route('**/api/marketplace-setting', (r) => r.fulfill({
  status: 200, contentType: 'application/json', body: '{"on":false,"ok":true}',
}));
module.exports = { marketplaceOff };
