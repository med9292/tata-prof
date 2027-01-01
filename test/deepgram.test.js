const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const transcribe = require('../api/deepgram-transcribe');
const speak = require('../api/deepgram-speak');

const ENV_KEYS = ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'DEEPGRAM_API_KEY'];
const originalEnv = Object.fromEntries(ENV_KEYS.map(key => [key, process.env[key]]));
const originalFetch = global.fetch;
function response(status, value, headers = {}) {
  return { ok: status >= 200 && status < 300, status, headers: { get: key => headers[key.toLowerCase()] || null }, json: async () => value, arrayBuffer: async () => Buffer.from('mp3-data') };
}
function result() {
  return { statusCode: 200, body: undefined, headers: {}, status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; }, setHeader(key, value) { this.headers[key] = value; }, send(value) { this.body = value; return this; } };
}
function setupEnv() {
  process.env.SUPABASE_URL = 'https://supabase.test';
  process.env.SUPABASE_PUBLISHABLE_KEY = 'public-test-key';
  process.env.DEEPGRAM_API_KEY = 'deepgram-test-secret';
}
function appRequest(body = {}, headers = {}) { return { method: 'POST', headers: { authorization: 'Bearer student-session', ...headers }, body }; }
async function setupSupabase(url) {
  const target = String(url);
  if (target.includes('/auth/v1/user')) return response(200, { id: 'student-1' });
  if (target.includes('/consume_quota')) return response(200, true);
  throw new Error(`Unexpected fetch: ${target}`);
}
test.afterEach(() => {
  global.fetch = originalFetch;
  for (const key of ENV_KEYS) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

test('transcrit la dictée par Deepgram avec détection automatique de langue', async () => {
  setupEnv(); let upstreamUrl, upstreamOptions;
  global.fetch = async (url, options = {}) => {
    if (String(url).startsWith('https://api.deepgram.com/')) {
      upstreamUrl = String(url); upstreamOptions = options;
      return response(200, { results: { channels: [{ detected_language: 'fr', alternatives: [{ transcript: 'La photosynthèse transforme la lumière.' }] }] } });
    }
    return setupSupabase(url);
  };
  const req = new EventEmitter(); req.method = 'POST'; req.headers = { authorization: 'Bearer student-session', 'content-type': 'audio/webm;codecs=opus', 'content-length': '5' };
  const res = result(); const pending = transcribe(req, res);
  setImmediate(() => { req.emit('data', Buffer.from('audio')); req.emit('end'); });
  await pending;
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.text, 'La photosynthèse transforme la lumière.');
  assert.equal(res.body.detectedLanguage, 'fr');
  assert.match(upstreamUrl, /model=nova-3-general/);
  assert.match(upstreamUrl, /detect_language=true/);
  assert.equal(upstreamOptions.headers.Authorization, 'Token deepgram-test-secret');
  assert.equal(upstreamOptions.headers['Content-Type'], 'audio/webm;codecs=opus');
});

test('synthétise en français avec la voix Deepgram Flux Chloe (accent français)', async () => {
  setupEnv(); let upstreamUrl, upstreamOptions;
  global.fetch = async (url, options = {}) => {
    if (String(url).startsWith('https://api.deepgram.com/')) { upstreamUrl = String(url); upstreamOptions = options; return response(200, {}, { 'content-type': 'audio/mpeg' }); }
    return setupSupabase(url);
  };
  const res = result();
  await speak(appRequest({ text: 'Bonjour Abdou, commençons.', language: 'Français' }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.toString(), 'mp3-data');
  assert.equal(res.headers['Content-Type'], 'audio/mpeg');
  assert.match(upstreamUrl, /\/v2\/speak\?/);
  assert.match(upstreamUrl, /model=flux-chloe-fr/);
  assert.match(upstreamUrl, /expressivity=1/);
  assert.match(upstreamUrl, /speed=0\.9/);
  assert.equal(upstreamOptions.headers.Authorization, 'Token deepgram-test-secret');
  assert.deepEqual(JSON.parse(upstreamOptions.body), { text: 'Bonjour Abdou, commençons.' });
});

test('refuse une synthèse avec une langue hors des voix configurées', async () => {
  setupEnv(); global.fetch = setupSupabase;
  const res = result();
  await speak(appRequest({ text: 'مرحبا', language: 'العربية' }), res);
  assert.equal(res.statusCode, 422);
  assert.deepEqual(res.body, { error: 'voice_language_unsupported' });
});

test('chaque sentiment produit une prosodie Deepgram distincte et sûre', async () => {
  setupEnv();
  const seen = [];
  global.fetch = async (url, options = {}) => {
    if (String(url).startsWith('https://api.deepgram.com/')) { seen.push(String(url)); return response(200, {}, { 'content-type': 'audio/mpeg' }); }
    return setupSupabase(url);
  };
  for (const emotion of ['encouragement', 'fierte', 'surprise', 'colere', 'colère', 'inconnue']) {
    const res = result();
    await speak(appRequest({ text: 'Pardon ?! Qu\'est-ce que tu viens de dire ?', language: 'Français', emotion }), res);
    assert.equal(res.statusCode, 200, emotion);
  }
  const params = seen.map(u => new URLSearchParams(u.split('?')[1]));
  assert.deepEqual(params.map(p => [p.get('expressivity'), p.get('speed')]), [
    // Réglage « vidéo de référence » : explications posées (0.9), réactions
    // vives — encouragement relevé 0.95 (ton élevé validé), fierté 1.05,
    // surprise 1.1, colere (impatience comique) 1.15.
    ['2', '0.95'], ['2', '1.05'], ['2', '1.1'], ['2', '1.15'], ['1', '0.9'], ['1', '0.9']
  ]);
});

test('le texte parlé est préparé avec de vraies pauses, sans liste ni débit robotique', async () => {
  setupEnv(); const bodies = [];
  global.fetch = async (url, options = {}) => {
    if (String(url).startsWith('https://api.deepgram.com/')) { bodies.push(JSON.parse(options.body).text); return response(200, {}, { 'content-type': 'audio/mpeg' }); }
    return setupSupabase(url);
  };
  const res = result();
  await speak(appRequest({ text: '- Première étape : la plante capte la lumière\n- Ensuite, elle fabrique du sucre\n\nConclusion : la photosynthèse nourrit la plante', language: 'Français', emotion: 'encouragement' }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(bodies.length, 1);
  assert.match(bodies[0], /Première étape\. la plante capte la lumière\./);
  assert.match(bodies[0], /Ensuite, elle fabrique du sucre\./);
  assert.match(bodies[0], /Conclusion\. la photosynthèse nourrit la plante\.$/);
  assert.doesNotMatch(bodies[0], /^-/m);
});
