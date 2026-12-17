'use strict';
/**
 * kosmos#11288 slice 6: escrowd's signature on a released restore, checked on the computer that receives it.
 *
 * Why: a wrap is not authenticated (engine/backupkeys.js), so the key that opens it must be told which member key to
 * expect, from something Kosmos+ cannot write. escrowd signs each released key (kosmos-relay releasereply.rs): which
 * request, how many keys and which epoch (inside the challenge), which sealed bytes, which member key, and when.
 *
 *   verifyKey({ id, count, epoch, sealed, memberPublic, time, signature }) -> bool
 *
 * Fails closed, and never throws. The trust anchor is ONE shipped key, as engine/devkeyhist.js's, for the same reasons
 * and at the same cost. setVerifyingKeyForTests counts only inside a node test process.
 */
const crypto = require('node:crypto');

const REPLY_TAG = Buffer.from('kosmos-escrowd-release-reply v1');
const CHALLENGE_TAG = 'kosmos-restore-release v1\n';
// Read on the production box from escrowd's two most recent start records, by two people separately, 11-15 (kosmos#8550).
const VERIFYING_KEY = '781d3693406cfbccc6eed568a9565ed2a0d2dde801ca4a91d9e97c227caac98b';
const SPKI_ED25519 = Buffer.from('302a300506032b6570032100', 'hex');
let keyForTests = null;

function trustAnchor() { return (process.env.NODE_TEST_CONTEXT ? keyForTests : null) || Buffer.from(VERIFYING_KEY, 'hex'); }
function setVerifyingKeyForTests(k) { keyForTests = Buffer.isBuffer(k) && k.length === 32 ? k : null; }

const sha256 = (b) => crypto.createHash('sha256').update(b).digest();

/* The bytes escrowd signs: each field after its length, a big-endian u32. */
function encode({ id, count, epoch, sealed, memberPublic, time }) {
  const at = Buffer.alloc(8);
  at.writeBigInt64BE(BigInt(time));
  const parts = [];
  for (const field of [REPLY_TAG, sha256(Buffer.from(`${CHALLENGE_TAG}${id}\n${count}\n${epoch}`)), sha256(sealed), memberPublic, at]) {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(field.length);
    parts.push(len, field);
  }
  return Buffer.concat(parts);
}

function verifyKey(k) {
  try {
    if (!/^[0-9a-f]{64}$/.test(k.id) || !Number.isSafeInteger(k.count) || !Number.isSafeInteger(k.epoch) || !Number.isSafeInteger(k.time)) return false;
    if (!Buffer.isBuffer(k.sealed) || !Buffer.isBuffer(k.memberPublic) || k.memberPublic.length !== 32 || !Buffer.isBuffer(k.signature) || k.signature.length !== 64) return false;
    const key = crypto.createPublicKey({ key: Buffer.concat([SPKI_ED25519, trustAnchor()]), format: 'der', type: 'spki' });
    return crypto.verify(null, encode(k), key, k.signature) === true;
  } catch { return false; }
}

module.exports = { verifyKey, encode, trustAnchor, setVerifyingKeyForTests, VERIFYING_KEY };
