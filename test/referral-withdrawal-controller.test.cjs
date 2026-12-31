'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const original = Module._load;
let controller;
try {
  Module._load = function(request, parent, isMain) {
    if (parent?.filename.endsWith('/trades/tradeController.js') && request === '../../../services/userService') return {};
    if (parent?.filename.endsWith('/trades/tradeController.js') && request === '../../../services/shippingService') return {};
    return original.apply(this, arguments);
  };
  controller = require('../src/http/controller/trades/tradeController');
} finally { Module._load = original; }
const response = () => ({ status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
test('approval remains blocked and rejection uses the authenticated reviewer', async t => {
  const oldFlag = process.env.NEW_REFERRAL_V2_ENABLED;
  const oldVerifier = process.env.REFERRAL_PROVISIONAL_VERIFIER_ENABLED;
  t.after(() => { if (oldFlag == null) delete process.env.NEW_REFERRAL_V2_ENABLED; else process.env.NEW_REFERRAL_V2_ENABLED = oldFlag; });
  t.after(() => { if (oldVerifier == null) delete process.env.REFERRAL_PROVISIONAL_VERIFIER_ENABLED; else process.env.REFERRAL_PROVISIONAL_VERIFIER_ENABLED = oldVerifier; });
  const req = { params: { id: 'a'.repeat(64) }, user: { id: 'real-admin' }, body: { decision: 'approved', reviewedBy: 'forged' } };
  delete process.env.NEW_REFERRAL_V2_ENABLED;
  let res = response(); await controller.decideReferralWithdrawal(req, res);
  assert.equal(res.statusCode, 503);
  const path = require.resolve('../src/services/referralWithdrawalsRuntime'), previous = require.cache[path];
  let received, decisionStatus = 'rejected';
  require.cache[path] = { id: path, filename: path, loaded: true, exports: { referralWithdrawalsRuntime: () => ({ withdrawals: { decide: async input => { received = input; return { status: decisionStatus }; } } }) } };
  t.after(() => { if (previous) require.cache[path] = previous; else delete require.cache[path]; });
  process.env.NEW_REFERRAL_V2_ENABLED = 'true';
  res = response(); await controller.decideReferralWithdrawal(req, res);
  assert.equal(res.statusCode, 409);
  assert.equal(received, undefined);
  process.env.REFERRAL_PROVISIONAL_VERIFIER_ENABLED = 'true';
  res = response(); await controller.decideReferralWithdrawal(req, res);
  assert.equal(res.statusCode, 409);
  req.body.reviewedEvidence = true;
  decisionStatus = 'approved'; res = response(); await controller.decideReferralWithdrawal(req, res);
  assert.equal(res.statusCode, 200);
  assert.equal(received.reviewedBy, 'real-admin');
  req.body.decision = 'rejected';
  decisionStatus = 'rejected';
  res = response(); await controller.decideReferralWithdrawal(req, res);
  assert.equal(res.statusCode, 200);
  assert.equal(received.reviewedBy, 'real-admin');
  decisionStatus = 'approved'; res = response(); await controller.decideReferralWithdrawal(req, res);
  assert.equal(res.statusCode, 409);
});
