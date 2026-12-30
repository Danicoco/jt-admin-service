'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const registered = [];
const router = Object.fromEntries(['get', 'post', 'patch'].map(method => [method, (path, ...handlers) => registered.push({ method, path, handlers })]));
const auth = () => {}, permission = () => {}, calls = [];
const original = Module._load;
try {
  Module._load = function(request, parent, isMain) {
    if (parent?.filename.endsWith('/routes/v1/trade.js')) {
      if (request === 'express') return { Router: () => router };
      if (request === '../../middlewares/ambassadorAuth/authMiddleware') return auth;
      if (request === '../../middlewares/requirePermission') return { requirePermission: (module, capability) => { calls.push([module, capability]); return permission; } };
      if (request === '../../http/controller/trades') return { TradeController: {} };
    }
    return original.apply(this, arguments);
  };
  require('../src/routes/v1/trade');
} finally { Module._load = original; }
test('both referral withdrawal routes require admin authentication and trade permission', () => {
  for (const path of ['/referrals/withdrawals', '/referrals/withdrawals/:id/decision']) {
    const route = registered.find(item => item.path === path);
    assert.equal(route.handlers[0], auth);
    assert.equal(route.handlers[1], permission);
  }
  assert.deepEqual(calls, [['Trade', 'canTreat'], ['Trade', 'canTreat']]);
});
