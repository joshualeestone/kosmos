'use strict';
/**
 * kosmos#7404 (backupscreens-7404): whether this board offers personal backup on its Settings page, and at what price.
 *
 *   shown: KOSMOS_PERSONAL_BACKUP=1 in the board's environment, the same word that turns it on at the coordinator, so
 *          one switch names both. Off by default: no panel and no routes (server.js answers them 404).
 *   price: KOSMOS_PERSONAL_BACKUP_PRICE when it is in the shape Stripe prices come in ("$5/month", engine/remote.js
 *          PRICE_SHAPE); anything else, or unset, is null. Never a made-up figure.
 *   complimentary: KOSMOS_PERSONAL_BACKUP_COMPLIMENTARY=1 with NO price set (kosmos#7404, Josh first): this board offers
 *          personal backup at no charge, for an account Kosmos+ names on its trial list. Bound like the price: Kosmos+'s
 *          preview must say complimentary too (personalbackup.js), or nothing goes past the preview. Never with a price.
 *
 * The price is Josh's decision (#7404). This is the figure the screen SHOWS; it is bound to what Kosmos+ bills by
 * personalbackup.js (#7681 item 1): Kosmos+'s preview answer must carry the same price, or nothing goes past the
 * preview. Kosmos+ bills no personal backup yet and sends no price, so a price set here turns nothing on until it does.
 */
const { PRICE_SHAPE } = require('./remote');

function offer(env = process.env) {
  const shown = String((env && env.KOSMOS_PERSONAL_BACKUP) || '').trim() === '1';
  const said = String((env && env.KOSMOS_PERSONAL_BACKUP_PRICE) || '').trim();
  const price = shown && PRICE_SHAPE.test(said) ? said : null;
  const complimentary = shown && !price && String((env && env.KOSMOS_PERSONAL_BACKUP_COMPLIMENTARY) || '').trim() === '1';
  return { shown, price, complimentary };
}

module.exports = { offer };
