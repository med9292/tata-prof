const json = (res, status, body) => res.status(status).json(body);
const bearer = req => req.headers.authorization && /^Bearer\s+\S+/i.test(req.headers.authorization) ? req.headers.authorization : '';
const MAX_TEXT_CHARS = 2000;

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'method' });
  if (process.env.VERCEL_ENV === 'production') return res.status(404).end();

  const authorization = bearer(req);
  if (!authorization || !process.env.SUPABASE_URL || !process.env.SUPABASE_PUBLISHABLE_KEY) return json(res, 401, { error: 'auth' });
  const authHeaders = { apikey: process.env.SUPABASE_PUBLISHABLE_KEY, Authorization: authorization };
  let who;
  try {
    who = await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`, { headers: authHeaders, signal: AbortSignal.timeout(10000) });
  } catch {
    return json(res, 401, { error: 'auth' });
  }
  if (!who.ok) return json(res, 401, { error: 'auth' });
  if (!process.env.DEEPGRAM_API_KEY) return json(res, 503, { error: 'config' });

  const text = String(req.body?.text || '').trim();
  if (!text) return json(res, 400, { error: 'text' });
  if (text.length > MAX_TEXT_CHARS) return json(res, 413, { error: 'text_too_long' });

  const configuredModel = process.env.DEEPGRAM_TTS_MODEL;
  const model = configuredModel && configuredModel.startsWith('flux-') ? configuredModel : 'flux-yasmine-fr';
  const params = new URLSearchParams({
    model,
    encoding: 'mp3',
    speed: '0.95',
    expressivity: '1',
    mip_opt_out: 'true'
  });
  let upstream;
  try {
    upstream = await fetch(`https://api.deepgram.com/v2/speak?${params}`, {
      method: 'POST',
      headers: { Authorization: `Token ${process.env.DEEPGRAM_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(30000)
    });
  } catch (error) {
    console.error('deepgram_tts_request_failed', error.name === 'TimeoutError' ? 'timeout' : 'network');
    return json(res, 502, { error: 'deepgram_tts' });
  }
  if (!upstream.ok) {
    console.error('deepgram_tts_request_failed', upstream.status);
    if (upstream.status === 401 || upstream.status === 403) return json(res, 503, { error: 'deepgram_tts_access' });
    if (upstream.status === 429) return json(res, 503, { error: 'deepgram_tts_limit' });
    if (upstream.status === 400) return json(res, 503, { error: 'deepgram_tts_model' });
    return json(res, 502, { error: 'deepgram_tts' });
  }

  const audio = Buffer.from(await upstream.arrayBuffer());
  if (!audio.length) return json(res, 502, { error: 'deepgram_tts_empty' });
  res.setHeader('Content-Type', upstream.headers.get('content-type') || 'audio/mpeg');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(200).send(audio);
};
