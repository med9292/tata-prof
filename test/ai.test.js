const test = require('node:test');
const assert = require('node:assert/strict');
const aiHandler = require('../api/ai');

const ENV_KEYS = ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'GROQ_API_KEY', 'GROQ_MODEL', 'GROQ_VISION_MODEL', 'GROQ_REASONING_EFFORT', 'GROQ_SEARCH_MODEL'];
const originalEnv = Object.fromEntries(ENV_KEYS.map(key => [key, process.env[key]]));
const originalFetch = global.fetch;

function response(status, value) {
  return { ok: status >= 200 && status < 300, status, json: async () => value };
}
function result() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    end() { return this; }
  };
}
function setupEnv() {
  process.env.SUPABASE_URL = 'https://supabase.test';
  process.env.SUPABASE_PUBLISHABLE_KEY = 'public-test-key';
  process.env.GROQ_API_KEY = 'groq-test-secret';
  process.env.GROQ_MODEL = 'openai/gpt-oss-120b';
  process.env.GROQ_VISION_MODEL = 'qwen/qwen3.8-27b';
  process.env.GROQ_REASONING_EFFORT = 'medium';
}
function appRequest(body) {
  return { method: 'POST', headers: { authorization: 'Bearer student-session' }, body };
}
async function setupSupabaseFetch(url) {
  const target = String(url);
  if (target.includes('/auth/v1/user')) return response(200, { id: 'student-1' });
  if (target.includes('/rest/v1/rpc/consume_quota')) return response(200, true);
  if (target.includes('/rest/v1/conversation_messages')) return response(200, []);
  throw new Error(`Unexpected fetch: ${target}`);
}

test.afterEach(() => {
  global.fetch = originalFetch;
  for (const key of ENV_KEYS) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

test('génère un mini-cours avec Groq, JSON structuré et authentification serveur', async () => {
  setupEnv();
  const sentRequests = [];
  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.startsWith('https://api.groq.com/')) {
      const sentRequest = { url: target, headers: options.headers, body: JSON.parse(options.body) };
      sentRequests.push(sentRequest);
      if (sentRequest.body.tools) return response(200, { choices: [{ message: { content: 'Faits vérifiés. Sources consultées : https://example.edu/photosynthesis et https://example.org/biology' } }] });
      const generated = {
        lesson: 'La photosynthèse transforme la lumière en énergie chimique.',
        questions: Array.from({ length: 10 }, (_, index) => ({ q: `Question ${index + 1}`, a: 'Réponse attendue', source: '' }))
      };
      return response(200, { choices: [{ message: { content: JSON.stringify(generated) } }] });
    }
    return setupSupabaseFetch(url);
  };
  const res = result();
  await aiHandler(appRequest({ action: 'topic', topic: 'la photosynthèse', level: 'Lycée', n: '5', profile: { display_name: 'Abdou', language: 'Français', country: 'Sénégal', class_name: 'Terminale', track: 'Série S' } }), res);

  assert.equal(res.statusCode, 200);
  assert.equal(JSON.parse(res.body.text).questions.length, 10);
  assert.equal(sentRequests.length, 2);
  assert.equal(sentRequests[0].body.model, 'openai/gpt-oss-120b');
  assert.deepEqual(sentRequests[0].body.tools, [{ type: 'browser_search' }]);
  assert.equal(sentRequests[0].body.tool_choice, 'required');
  assert.equal(sentRequests[1].url, 'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(sentRequests[1].body.model, 'openai/gpt-oss-120b');
  assert.equal(sentRequests[1].body.response_format.type, 'json_schema');
  assert.equal(sentRequests[1].body.reasoning_effort, 'medium');
  assert.equal(sentRequests[1].headers.Authorization, 'Bearer groq-test-secret');
  assert.doesNotMatch(sentRequests[1].body.messages[0].content, /Langue préférée/);
  assert.match(sentRequests[1].body.messages[1].content, /Prénom à employer: Abdou/);
  assert.match(sentRequests[1].body.messages[1].content, /Langue préférée: Français/);
  assert.match(sentRequests[1].body.messages[1].content, /Classe: Terminale/);
  assert.match(sentRequests[1].body.messages[1].content, /Filière \/ spécialité: Série S/);
  assert.match(sentRequests[1].body.messages[1].content, /https:\/\/example\.edu\/photosynthesis/);
});

test('envoie une image au modèle vision sans exposer la clé dans la réponse', async () => {
  setupEnv();
  let sentRequest;
  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.startsWith('https://api.groq.com/')) {
      sentRequest = { body: JSON.parse(options.body) };
      return response(200, { choices: [{ message: { content: '[Page 2] Équation lisible.' } }] });
    }
    return setupSupabaseFetch(url);
  };
  const res = result();
  await aiHandler(appRequest({ action: 'transcribe', image: 'aGVsbG8=', page: 2 }), res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.text, '[Page 2] Équation lisible.');
  assert.equal(sentRequest.body.model, 'qwen/qwen3.8-27b');
  assert.equal(sentRequest.body.messages[1].content[1].image_url.url, 'data:image/jpeg;base64,aGVsbG8=');
  assert.equal(JSON.stringify(res.body).includes('groq-test-secret'), false);
});

test('n’use pas le quota si la clé Groq n’est pas configurée', async () => {
  setupEnv();
  delete process.env.GROQ_API_KEY;
  let quotaCalls = 0;
  global.fetch = async url => {
    const target = String(url);
    if (target.includes('/auth/v1/user')) return response(200, { id: 'student-1' });
    if (target.includes('/consume_quota')) { quotaCalls++; return response(200, true); }
    throw new Error(`Unexpected fetch: ${target}`);
  };
  const res = result();
  await aiHandler(appRequest({ action: 'topic', topic: 'algèbre' }), res);
  assert.equal(res.statusCode, 503);
  assert.deepEqual(res.body, { error: 'groq_not_configured' });
  assert.equal(quotaCalls, 0);
});

test('refuse les requêtes sans session Supabase valide', async () => {
  setupEnv();
  global.fetch = async () => response(401, { message: 'no session' });
  const res = result();
  await aiHandler({ method: 'POST', headers: {}, body: { action: 'topic', topic: 'algèbre' } }, res);
  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, { error: 'auth' });
});
