'use strict';
/**
 * Kiểm thử đơn vị tuyến sự kiện nội bộ (A3) — KHÔNG cần express/deps, chỉ built-in `assert`.
 * Chạy: node server/core/internal-events.test.js
 */
const assert = require('assert');

process.env.INTERNAL_EVENT_SECRET = 'unit-secret-123';
const { createInternalEventsRoute } = require('./internal-events');

function fakeRes() {
  return {
    statusCode: 0,
    body: null,
    ended: false,
    status(c) { this.statusCode = c; return this; },
    json(o) { this.body = o; return this; },
    end() { this.ended = true; return this; },
  };
}
function fakeReq({ ip = '127.0.0.1', secret, body = {} } = {}) {
  const headers = {};
  if (secret !== undefined) headers['x-internal-event-secret'] = secret;
  return {
    socket: { remoteAddress: ip },
    body,
    get(h) { return headers[String(h).toLowerCase()]; },
  };
}

let cases = 0, pass = 0;
function check(label, cond) {
  cases++;
  if (cond) { pass++; console.log('  OK  ' + label); }
  else { console.log('  FAIL ' + label); }
  assert.ok(cond, label);
}

const emitted = [];
const ctx = { events: { emit: (n, p) => emitted.push([n, p]) } };
const handler = createInternalEventsRoute(ctx);

// a) loopback + đúng secret + {name,payload} → 204 + emit đúng
{
  const res = fakeRes();
  handler(fakeReq({ secret: 'unit-secret-123', body: { name: 'test.bridge', payload: { id: 123 } } }), res);
  check('a) dung secret + name => 204', res.statusCode === 204 && res.ended);
  check('a) ctx.events.emit duoc goi dung', emitted.length === 1 && emitted[0][0] === 'test.bridge' && emitted[0][1].id === 123);
}
// b) loopback + sai secret → 403, không emit
{
  const res = fakeRes();
  handler(fakeReq({ secret: 'wrong', body: { name: 'x' } }), res);
  check('b) sai secret => 403', res.statusCode === 403);
  check('b) khong emit khi sai secret', emitted.length === 1);
}
// c) KHÔNG loopback (IP xa) + đúng secret → 403
{
  const res = fakeRes();
  handler(fakeReq({ ip: '10.0.0.5', secret: 'unit-secret-123', body: { name: 'x' } }), res);
  check('c) IP khong loopback => 403', res.statusCode === 403);
}
// d) loopback + đúng secret + thiếu name → 400
{
  const res = fakeRes();
  handler(fakeReq({ secret: 'unit-secret-123', body: {} }), res);
  check('d) thieu name => 400', res.statusCode === 400);
}
// e) thiếu header secret → 403
{
  const res = fakeRes();
  handler(fakeReq({ body: { name: 'x' } }), res);
  check('e) thieu header secret => 403', res.statusCode === 403);
}

// f) core.settings.changed → chỉ xoá đệm cấu hình, không phát lên kênh sự kiện
{
  let cleared = 0;
  ctx.settings = { clearCache: () => { cleared++; } };
  const res = fakeRes();
  handler(fakeReq({ secret: 'unit-secret-123', body: { name: 'core.settings.changed', payload: { keys: ['org.name'] } } }), res);
  check('f) xoa dem cau hinh, khong emit', res.statusCode === 204 && cleared === 1 && emitted.length === 1);
}

console.log(`\nKet qua: ${pass}/${cases} dat`);
if (pass !== cases) process.exit(1);
