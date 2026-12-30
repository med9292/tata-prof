const bearer = req => req.headers.authorization && /^Bearer\s+\S+/i.test(req.headers.authorization) ? req.headers.authorization : '';
const json = (res, status, body) => res.status(status).json(body);
module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  if (process.env.VERCEL_ENV === 'preview') return json(res, 503, { error: 'gemini_paused' });
  if (!process.env.GEMINI_API_KEY || !process.env.SUPABASE_URL || !process.env.SUPABASE_PUBLISHABLE_KEY || !bearer(req)) return json(res, 401, { error: 'auth' });
  const authHeaders = { apikey: process.env.SUPABASE_PUBLISHABLE_KEY, Authorization: bearer(req) };
  const who = await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`, { headers: authHeaders });
  if (!who.ok) return json(res, 401, { error: 'auth' });
  const quota = await fetch(`${process.env.SUPABASE_URL}/rest/v1/rpc/consume_quota`, { method: 'POST', headers: { ...authHeaders, 'Content-Type': 'application/json' }, body: '{}' });
  if (!quota.ok) return json(res, 401, { error: 'auth' });
  if ((await quota.json()) !== true) return json(res, 429, { error: 'quota' });

  const now = Date.now();
  const liveSetup = {
    model: 'models/gemini-live-1',
    generationConfig: {
      responseModalities: ['AUDIO'],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Aoede' } }, languageCode: 'fr-FR' }
    },
    outputAudioTranscription: {},
    inputAudioTranscription: {},
    realtimeInputConfig: { automaticActivityDetection: { disabled: true } },
    systemInstruction: { parts: [{ text: 'Tu es Tata Prof, une professeure chaleureuse et vivante. Parle un français naturel et expressif, avec des intonations variées, des pauses courtes et une énergie encourageante, sans ton robotique ni exagération. Réponds uniquement en français, avec un humour bienveillant et des réponses courtes adaptées à un élève sénégalais.' }] },
    contextWindowCompression: { triggerTokens: '20000', slidingWindow: { targetTokens: '6000' } }
  };
  const tokenRequest = {
    uses: 1,
    expireTime: new Date(now + 30 * 60 * 1000).toISOString(),
    newSessionExpireTime: new Date(now + 60 * 1000).toISOString(),
    config: { bidiGenerateContentSetup: liveSetup }
  };
  const r = await fetch('https://generativelanguage.googleapis.com/v1beta/auth_tokens', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': process.env.GEMINI_API_KEY },
    body: JSON.stringify(tokenRequest)
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok || !body.name) {
    const detail = String(body.error?.message || '')
      .replace(/\b(?:AIza|AQ\.)[A-Za-z0-9._-]+\b/g, '[redacted]')
      .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[redacted]')
      .slice(0, 180);
    console.error('gemini_token_failed', r.status, body.error?.status || 'unknown', detail || 'no_details');
    return json(res, 502, { error: 'live_token' });
  }
  return json(res, 200, { token: body.name, expiresAt: tokenRequest.expireTime });
};
