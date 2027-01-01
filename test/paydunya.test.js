const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const checkout = require('../api/paydunya-checkout');
const callback = require('../api/paydunya-callback');
const { verifyIpnHash, createCheckoutInvoice } = require('../api/_paydunya');

const ENV_KEYS = ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'PAYDUNYA_MASTER_KEY', 'PAYDUNYA_PRIVATE_KEY', 'PAYDUNYA_PUBLIC_KEY', 'PAYDUNYA_TOKEN', 'PAYDUNYA_MODE'];
const originalEnv = Object.fromEntries(ENV_KEYS.map(k => [k, process.env[k]]));
const originalFetch = global.fetch;
const ORDER_ID = 'e7caa2d4-10a8-45ba-8921-32016d792f87';
const MASTER = 'master-test-key';

function response(status, value) {
  return { ok: status >= 200 && status < 300, status, json: async () => value, text: async () => JSON.stringify(value) };
}
function result() {
  return { statusCode: 200, body: undefined, headers: {}, status(code) { this.statusCode = code; return this; }, json(v) { this.body = v; return this; }, setHeader() {}, send(v) { this.body = v; return this; } };
}
function setupEnv() {
  process.env.SUPABASE_URL = 'https://supabase.test';
  process.env.SUPABASE_PUBLISHABLE_KEY = 'public-test-key';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-role-test-key';
  process.env.PAYDUNYA_MASTER_KEY = MASTER;
  process.env.PAYDUNYA_PRIVATE_KEY = 'test_private_x';
  process.env.PAYDUNYA_PUBLIC_KEY = 'test_public_x';
  process.env.PAYDUNYA_TOKEN = 'token-test';
  process.env.PAYDUNYA_MODE = 'test';
}
function sign(token) { return crypto.createHash('sha512').update(MASTER + token).digest('hex'); }

test.afterEach(() => {
  global.fetch = originalFetch;
  for (const k of ENV_KEYS) {
    if (originalEnv[k] === undefined) delete process.env[k];
    else process.env[k] = originalEnv[k];
  }
});

test('signature IPN : valide pour le bon token, rejetée sinon', () => {
  setupEnv();
  assert.equal(verifyIpnHash({ invoice_token: 'abc123', hash: sign('abc123') }), true);
  assert.equal(verifyIpnHash({ invoice_token: 'abc123', hash: sign('autre') }), false);
  assert.equal(verifyIpnHash({ invoice_token: 'abc123', hash: '' }), false);
  assert.equal(verifyIpnHash({}), false);
});

test('création de facture : montant, custom_data order_id et URLs corrects', async () => {
  setupEnv();
  let sent;
  global.fetch = async (url, options = {}) => {
    assert.match(String(url), /checkout-invoice\/create$/);
    sent = JSON.parse(options.body);
    assert.equal(options.headers['PAYDUNYA-MASTER-KEY'], MASTER);
    return response(200, { response_code: '00', token: 'tok123', response_text: 'https://app.paydunya.com/checkout/tok123' });
  };
  const out = await createCheckoutInvoice({ orderId: ORDER_ID, amountFcfa: 900, coursesCount: 3, baseUrl: 'https://tata-prof.vercel.app/' });
  assert.equal(out.token, 'tok123');
  assert.equal(sent.invoice.total_amount, 900);
  assert.equal(sent.invoice.items.item_0.quantity, 3);
  assert.equal(sent.invoice.items.item_0.unit_price, '300');
  assert.equal(sent.custom_data.order_id, ORDER_ID);
  assert.equal(sent.actions.callback_url, 'https://tata-prof.vercel.app/api/paydunya-callback');
  assert.match(sent.actions.return_url, /paiement=retour/);
  assert.match(sent.actions.cancel_url, /paiement=annule/);
});

test('checkout : élève authentifié, commande pending -> URL PayDunya renvoyée', async () => {
  setupEnv();
  const calls = [];
  global.fetch = async (url, options = {}) => {
    const u = String(url); calls.push(u);
    if (u.includes('/auth/v1/user')) return response(200, { id: 'student-1' });
    if (u.includes('/rest/v1/course_orders') && (options.method || 'GET') === 'GET') {
      return response(200, [{ id: ORDER_ID, courses_count: 2, amount_fcfa: 600, status: 'pending', payment_reference: null }]);
    }
    if (u.includes('/rest/v1/course_orders')) return response(204, {});
    if (u.includes('checkout-invoice/create')) return response(200, { response_code: '00', token: 'tok9', response_text: 'https://app.paydunya.com/checkout/tok9' });
    throw new Error(`Unexpected fetch: ${u}`);
  };
  const req = { method: 'POST', headers: { authorization: 'Bearer student-session', host: 'tata-prof.vercel.app' }, body: { order_id: ORDER_ID } };
  const res = result();
  await checkout(req, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.redirect_url, 'https://app.paydunya.com/checkout/tok9');
  assert.ok(calls.some(u => u.includes('checkout-invoice/create')));
});

test('checkout : sans session élève -> 401, aucune facture créée', async () => {
  setupEnv();
  let paydunyaCalled = false;
  global.fetch = async () => { paydunyaCalled = true; return response(200, {}); };
  const res = result();
  await checkout({ method: 'POST', headers: {}, body: { order_id: ORDER_ID } }, res);
  assert.equal(res.statusCode, 401);
  assert.equal(paydunyaCalled, false);
});

test('callback IPN : signature valide + statut completed -> crédits crédités via RPC', async () => {
  setupEnv();
  let rpcBody = null;
  global.fetch = async (url, options = {}) => {
    const u = String(url);
    if (u.includes('checkout-invoice/confirm/')) {
      return response(200, { status: 'completed', invoice: { total_amount: 600 }, custom_data: { order_id: ORDER_ID } });
    }
    if (u.includes('/rest/v1/course_orders')) {
      return response(200, [{ id: ORDER_ID, status: 'pending', amount_fcfa: 600, payment_reference: 'tok9' }]);
    }
    if (u.includes('/rpc/confirm_course_purchase')) {
      rpcBody = JSON.parse(options.body);
      assert.equal(options.headers.Authorization, 'Bearer service-role-test-key');
      return response(200, { paid: true, already_confirmed: false, credits_added: 2, credits_remaining: 5 });
    }
    throw new Error(`Unexpected fetch: ${u}`);
  };
  const token = 'tok9';
  const req = { method: 'POST', headers: {}, body: { invoice_token: token, hash: sign(token) } };
  const res = result();
  await callback(req, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.paid, true);
  assert.equal(res.body.credits_added, 2);
  assert.equal(rpcBody.p_order_id, ORDER_ID);
  assert.equal(rpcBody.p_payment_provider, 'paydunya');
  assert.equal(rpcBody.p_payment_reference, 'tok9');
});

test('callback IPN : mauvaise signature -> 401, aucun crédit', async () => {
  setupEnv();
  let rpcCalled = false;
  global.fetch = async (url) => {
    if (String(url).includes('/rpc/')) rpcCalled = true;
    return response(200, { status: 'completed', custom_data: { order_id: ORDER_ID } });
  };
  const res = result();
  await callback({ method: 'POST', headers: {}, body: { invoice_token: 'tok9', hash: 'deadbeef' } }, res);
  assert.equal(res.statusCode, 401);
  assert.equal(rpcCalled, false);
});

test('callback IPN : statut non completed -> ignoré sans crédit', async () => {
  setupEnv();
  let rpcCalled = false;
  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/rpc/')) rpcCalled = true;
    if (u.includes('checkout-invoice/confirm/')) return response(200, { status: 'pending', custom_data: { order_id: ORDER_ID } });
    return response(200, []);
  };
  const token = 'tok9';
  const res = result();
  await callback({ method: 'POST', headers: {}, body: { invoice_token: token, hash: sign(token) } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ignored, 'pending');
  assert.equal(rpcCalled, false);
});

test('callback IPN : montant confirmé différent de la commande -> 409, aucun crédit', async () => {
  setupEnv();
  let rpcCalled = false;
  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes('/rpc/')) rpcCalled = true;
    if (u.includes('checkout-invoice/confirm/')) return response(200, { status: 'completed', invoice: { total_amount: 9999 }, custom_data: { order_id: ORDER_ID } });
    if (u.includes('/rest/v1/course_orders')) return response(200, [{ id: ORDER_ID, status: 'pending', amount_fcfa: 600, payment_reference: 'tok9' }]);
    return response(200, []);
  };
  const token = 'tok9';
  const res = result();
  await callback({ method: 'POST', headers: {}, body: { invoice_token: token, hash: sign(token) } }, res);
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.error, 'amount_mismatch');
  assert.equal(rpcCalled, false);
});
