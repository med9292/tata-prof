const test = require('node:test');
const assert = require('node:assert/strict');
const liveTokenHandler = require('../api/live-token');

const ENV_KEYS = ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'GEMINI_API_KEY'];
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

test.afterEach(() => {
  global.fetch = originalFetch;
  for (const key of ENV_KEYS) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

test('configure la voix selon le prénom, la langue, la classe et la filière du profil', async () => {
  process.env.SUPABASE_URL = 'https://supabase.test';
  process.env.SUPABASE_PUBLISHABLE_KEY = 'public-test-key';
  process.env.GEMINI_API_KEY = 'gemini-test-secret';
  let tokenRequest;
  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.includes('/auth/v1/user')) return response(200, { id: 'student-1' });
    if (target.includes('/rest/v1/rpc/consume_quota')) return response(200, true);
    if (target === 'https://generativelanguage.googleapis.com/v1beta/auth_tokens') {
      tokenRequest = JSON.parse(options.body);
      return response(200, { name: 'test-token' });
    }
    throw new Error(`Unexpected fetch: ${target}`);
  };
  const res = result();
  await liveTokenHandler({
    method: 'POST',
    headers: { authorization: 'Bearer student-session' },
    body: { profile: { display_name: 'Abdou', language: 'العربية', country: 'Sénégal', level: 'Lycée', class_name: 'Terminale', track: 'Série S' } }
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.languageCode, 'ar-EG');
  assert.match(res.body.systemInstruction, /العربية/);
  assert.match(res.body.systemInstruction, /Abdou/);
  assert.match(res.body.systemInstruction, /Terminale/);
  assert.match(res.body.systemInstruction, /Série S/);
  assert.equal(tokenRequest.config.bidiGenerateContentSetup.generationConfig.speechConfig.languageCode, 'ar-EG');
  assert.match(tokenRequest.config.bidiGenerateContentSetup.systemInstruction.parts[0].text, /Appelle systématiquement.*Abdou/);
});
