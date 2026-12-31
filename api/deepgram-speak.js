const json = (res, status, body) => res.status(status).json(body);
const bearer = req => req.headers.authorization && /^Bearer\s+\S+/i.test(req.headers.authorization) ? req.headers.authorization : '';
const MAX_TEXT_CHARS = 3000;
const VOICES = { Français: 'flux-yasmine-fr', English: 'flux-hannah-en' };
// Sentiment demandé par le client -> réglages Flux (expressivity -2..2, speed par pas de 0.05).
// Deepgram n'a pas de paramètre « colère » : on combine registre animé et débit plus rapide/posé
// pour que la réaction s'entende, sans dépasser les plages sûres (français : speed 0.85..1.15).
const EMOTIONS = {
  neutre: { expressivity: 0, speed: 0.95 },
  encouragement: { expressivity: 1, speed: 0.95 },
  fierte: { expressivity: 2, speed: 1.0 },
  surprise: { expressivity: 2, speed: 1.05 },
  colere: { expressivity: 2, speed: 1.1 }
};
const voiceSettings = emotion => EMOTIONS[String(emotion || '').trim().toLowerCase()] || EMOTIONS.neutre;

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'method' });
  const authorization = bearer(req);
  if (!authorization || !process.env.SUPABASE_URL || !process.env.SUPABASE_PUBLISHABLE_KEY) return json(res, 401, { error: 'auth' });
  if (!process.env.DEEPGRAM_API_KEY) return json(res, 503, { error: 'deepgram_not_configured' });
  let user;
  try {
    user = await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: process.env.SUPABASE_PUBLISHABLE_KEY, Authorization: authorization },
      signal: AbortSignal.timeout(10000)
    });
  } catch { return json(res, 401, { error: 'auth' }); }
  if (!user.ok) return json(res, 401, { error: 'auth' });

  const text = String(req.body?.text || '').trim();
  if (!text) return json(res, 400, { error: 'text' });
  if (text.length > MAX_TEXT_CHARS) return json(res, 413, { error: 'text_too_long' });
  const language = String(req.body?.language || 'Français').slice(0, 40);
  const model = VOICES[language];
  if (!model) return json(res, 422, { error: 'voice_language_unsupported' });
  const { expressivity, speed } = voiceSettings(req.body?.emotion);

  const params = new URLSearchParams({ model, encoding: 'mp3', speed: String(speed), expressivity: String(expressivity), mip_opt_out: 'true' });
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
    return json(res, 502, { error: 'deepgram_tts_failed' });
  }
  if (!upstream.ok) {
    console.error('deepgram_tts_request_failed', upstream.status, model);
    if (upstream.status === 401 || upstream.status === 403) return json(res, 503, { error: 'deepgram_credentials' });
    if (upstream.status === 429) return json(res, 429, { error: 'deepgram_rate_limit' });
    return json(res, 502, { error: 'deepgram_tts_failed' });
  }
  const audio = Buffer.from(await upstream.arrayBuffer());
  if (!audio.length) return json(res, 502, { error: 'deepgram_tts_empty' });
  res.setHeader('Content-Type', upstream.headers.get('content-type') || 'audio/mpeg');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(200).send(audio);
};
