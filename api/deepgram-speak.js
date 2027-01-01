const json = (res, status, body) => res.status(status).json(body);
const bearer = req => req.headers.authorization && /^Bearer\s+\S+/i.test(req.headers.authorization) ? req.headers.authorization : '';
const MAX_TEXT_CHARS = 3000;
// Deux langues dans le profil : français (par défaut) et arabe.
// Deepgram Flux n'a pas de voix arabe : seul le français est synthétisé ici ;
// l'arabe est prononcé côté client par la voix arabe du navigateur.
// Voix française : Chloe (accent français de France, catalogue Flux TTS).
// L'ancienne voix Yasmine avait un accent algérien selon le catalogue
// officiel Deepgram — remplacée le 2027-01-01 à la demande de l'utilisateur.
// Voix française : Brigitte (adulte, chaleureuse, accent canadien au
// catalogue) — test du 2027-01-01 à la demande de l'utilisateur : Chloe
// était jugée trop rapide et trop piquante à l'écoute réelle.
const VOICES = { Français: 'flux-brigitte-fr' };
// Sentiment demandé par le client -> réglages Flux (expressivity -2..2, speed par pas de 0.05).
// Deepgram n'a pas de paramètre « colère » : on combine registre animé et débit plus rapide/posé
// pour que la réaction s'entende, sans dépasser les plages sûres (français : speed 0.85..1.15,
// pas de 0.05 ; expressivity entière -2..2).
// Réglage « vidéo de référence » (tata Prof impatiente mais bienveillante) :
// les explications restent POSÉES (neutre/encouragement à 0.9, pauses portées
// par la ponctuation — voir prepareSpeechText), mais les RÉACTIONS sont plus
// vives : fierté à 1.05, surprise (« Oh mon Dieu… ») à 1.1, et colere —
// l'impatience comique (« Mais qu'est-ce que tu révises au juste ? ») — à 1.1,
// à 1.15, le maximum de la plage sûre. Renforcement du 2027-01-01 : les
// écarts précédents (0.95 -> 1.05/1.1) étaient inaudibles à l'oreille.
// Ton élevé validé le 2027-01-01 après écoute d'extraits par l'utilisateur :
// même timbre, mais intonation HAUTE et piquante dès la réaction — le
// mécontentement (« Oh mon Dieu… », sermonnade) doit marquer l'esprit de
// l'élève AVANT l'explication posée. Concrètement : encouragement passe de
// 0.9 à 0.95 (ton relevé, jamais mièvre), surprise et colere restent au
// maximum sûr (1.1 / 1.15) avec expressivité 2. Le neutre reste posé (0.9)
// pour les explications et les salutations.
// Correctif du 2027-01-01 après test réel : Chloe restait rapide et
// piquante malgré ces réglages, et les réactions ne se distinguaient pas
// comme prévu. Nouveau palier nettement plus lent, dans la plage sûre
// française (0.85..1.15) : neutre/encouragement 0.85, fierté 0.9, surprise
// 0.95, colere 1.0 — l'écart entre explication et réaction reste audible,
// sans jamais accélérer comme avant.
const EMOTIONS = {
  neutre: { expressivity: 1, speed: 0.85 },
  encouragement: { expressivity: 2, speed: 0.85 },
  fierte: { expressivity: 2, speed: 0.9 },
  surprise: { expressivity: 2, speed: 0.95 },
  colere: { expressivity: 2, speed: 1.0 }
};
const voiceSettings = emotion => EMOTIONS[String(emotion || '').trim().toLowerCase()] || EMOTIONS.neutre;

// Prépare le texte pour une parole humaine : la voix ne doit jamais « lire »
// une liste ou un bloc sans respiration. On retire les artefacts de mise en
// page (markdown, listes, tirets de dialogue), on uniformise les fins de
// phrase pour garantir une pause nette, et on marque les virgules et les
// deux-points par une vraie ponctuation prononçable.
function prepareSpeechText(raw) {
  let text = String(raw || '')
    .replace(/[*_`#>|]+/g, ' ')
    .replace(/\u2022/g, ' ')
    .replace(/\r\n?/g, '\n');
  text = text.split('\n').map(line => {
    let l = line.trim()
      .replace(/^[-–—*•]+\s*/, '')
      .replace(/^(?:\d+\s*[.)])\s*/, '')
      .replace(/^[-–—]\s+/, '');
    return l;
  }).filter(Boolean).join('. ');
  text = text
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.!?;:…])/g, '$1')
    .replace(/([,.!?;:])(?=\S)/g, '$1 ')
    .replace(/:\s+(?=[a-zàâäéèêëîïôöùûüç])/g, '. ')
    .replace(/…+/g, '...')
    .replace(/\.{3,}/g, '...')
    .replace(/\.{2}(?!\.)/g, '.')
    .replace(/([!?])\1+/g, '$1')
    .replace(/\s*\.\s*\./g, '. ')
    .replace(/([a-zàâäéèêëîïôöùûüç0-9])\s*([.!?])(?=[A-ZÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ])/g, '$1$2 ')
    .replace(/\s+/g, ' ')
    .trim();
  if (text && !/[.!?…]$/.test(text)) text += '.';
  return text;
}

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

  const text = prepareSpeechText(req.body?.text);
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
