const json = (res, status, body) => res.status(status).json(body);
const bearer = req => req.headers.authorization && /^Bearer\s+\S+/i.test(req.headers.authorization) ? req.headers.authorization : '';
const MAX_AUDIO_BYTES = 3 * 1024 * 1024;

function readAudio(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_AUDIO_BYTES) { tooLarge = true; chunks.length = 0; }
      else if (!tooLarge) chunks.push(chunk);
    });
    req.on('end', () => tooLarge ? reject(new Error('audio_too_large')) : resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'method' });
  const authorization = bearer(req);
  if (!authorization || !process.env.SUPABASE_URL || !process.env.SUPABASE_PUBLISHABLE_KEY) return json(res, 401, { error: 'auth' });
  if (!process.env.DEEPGRAM_API_KEY) return json(res, 503, { error: 'deepgram_not_configured' });
  const authHeaders = { apikey: process.env.SUPABASE_PUBLISHABLE_KEY, Authorization: authorization };
  let user;
  try { user = await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`, { headers: authHeaders, signal: AbortSignal.timeout(10000) }); }
  catch { return json(res, 401, { error: 'auth' }); }
  if (!user.ok) return json(res, 401, { error: 'auth' });

  const contentType = String(req.headers['content-type'] || '').toLowerCase();
  if (!/^audio\/(webm|ogg|wav|x-wav|mpeg|mp4|aac|flac)(?:\s*;|$)/.test(contentType)) return json(res, 415, { error: 'audio' });
  if (Number(req.headers['content-length'] || 0) > MAX_AUDIO_BYTES) return json(res, 413, { error: 'audio_too_large' });
  let audio;
  try { audio = await readAudio(req); }
  catch (error) { return json(res, error.message === 'audio_too_large' ? 413 : 400, { error: 'audio' }); }
  if (!audio.length) return json(res, 400, { error: 'audio' });

  const quota = await fetch(`${process.env.SUPABASE_URL}/rest/v1/rpc/consume_quota`, {
    method: 'POST', headers: { ...authHeaders, 'Content-Type': 'application/json' }, body: '{}'
  });
  if (!quota.ok) return json(res, 401, { error: 'auth' });
  if ((await quota.json()) !== true) return json(res, 429, { error: 'quota' });

  const params = new URLSearchParams({ model: 'nova-3-general', detect_language: 'true', smart_format: 'true', punctuate: 'true' });
  let upstream;
  try {
    upstream = await fetch(`https://api.deepgram.com/v1/listen?${params}`, {
      method: 'POST',
      headers: { Authorization: `Token ${process.env.DEEPGRAM_API_KEY}`, 'Content-Type': contentType },
      body: audio,
      signal: AbortSignal.timeout(45000)
    });
  } catch (error) {
    console.error('deepgram_stt_request_failed', error.name === 'TimeoutError' ? 'timeout' : 'network');
    return json(res, 502, { error: 'deepgram_failed' });
  }
  if (!upstream.ok) {
    console.error('deepgram_stt_request_failed', upstream.status);
    if (upstream.status === 401 || upstream.status === 403) return json(res, 503, { error: 'deepgram_credentials' });
    if (upstream.status === 429) return json(res, 429, { error: 'deepgram_rate_limit' });
    return json(res, 502, { error: 'deepgram_failed' });
  }
  const result = await upstream.json().catch(() => ({}));
  const channel = result.results?.channels?.[0];
  const text = String(channel?.alternatives?.[0]?.transcript || '').trim().slice(0, 4000);
  return json(res, 200, { text, detectedLanguage: String(channel?.detected_language || '').slice(0, 16) });
};

module.exports.config = { api: { bodyParser: false } };
