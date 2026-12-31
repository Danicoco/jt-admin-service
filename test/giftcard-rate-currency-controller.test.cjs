'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const original = Module._load;
let controller;
try {
  Module._load = function(request, parent, ...args) {
    if (parent?.filename.endsWith('/rates/ratesController.js') && ['../../../models/rates', '../../../models/platformRate', '../../../models/admin'].includes(request)) return {};
    if (parent?.filename.endsWith('/rates/ratesController.js') && request === '../../../utils/emails/adminNotification') return () => {};
    if (parent?.filename.endsWith('/rates/ratesController.js') && request === '../../../services/zeptomail') return {};
    return original.call(this, request, parent, ...args);
  };
  controller = require('../src/http/controller/rates/ratesController');
} finally { Module._load = original; }
const response = () => ({ status(code) { this.statusCode = code; return this; }, json(body) { this.body = body; return this; } });
test('currency review uses the authenticated actor and is disabled by default', async t => {
  const old = process.env.REFERRAL_CURRENCY_LABELS_ENABLED;
  t.after(() => { if (old == null) delete process.env.REFERRAL_CURRENCY_LABELS_ENABLED; else process.env.REFERRAL_CURRENCY_LABELS_ENABLED = old; });
  const req = { params: { id: 'rate' }, user: { id: 'staff' }, body: { currency: 'GBP', reviewedBy: 'forged' } };
  delete process.env.REFERRAL_CURRENCY_LABELS_ENABLED;
  let res = response(); await controller.labelGiftcardSourceCurrency(req, res); assert.equal(res.statusCode, 503);
  const path = require.resolve('../src/services/giftcardRateCurrencyRuntime'), previous = require.cache[path];
  let received;
  require.cache[path] = { id: path, filename: path, loaded: true, exports: { recordGiftcardRateCurrency: async input => { received = input; return { status: 'recorded' }; } } };
  t.after(() => { if (previous) require.cache[path] = previous; else delete require.cache[path]; });
  process.env.REFERRAL_CURRENCY_LABELS_ENABLED = 'true';
  res = response(); await controller.labelGiftcardSourceCurrency(req, res);
  assert.equal(res.statusCode, 200); assert.equal(received.reviewedBy, 'staff');
  req.body.currency = 'gbp'; res = response(); await controller.labelGiftcardSourceCurrency(req, res); assert.equal(res.statusCode, 400);
});
