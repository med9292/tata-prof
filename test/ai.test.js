const test = require('node:test');
const assert = require('node:assert/strict');
const aiHandler = require('../api/ai');

const ENV_KEYS = ['SUPABASE_URL', 'SUPABASE_PUBLISHABLE_KEY', 'GROQ_API_KEY', 'GROQ_MODEL', 'GROQ_VISION_MODEL', 'GROQ_REASONING_EFFORT', 'GROQ_SEARCH_MODEL', 'GEMINI_API_KEY', 'GEMINI_MODEL'];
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
  process.env.GROQ_SEARCH_MODEL = 'openai/gpt-oss-120b';
  process.env.GEMINI_API_KEY = 'gemini-test-secret';
  process.env.GEMINI_MODEL = 'gemini-2.5-flash';
}
function appRequest(body) {
  return { method: 'POST', headers: { authorization: 'Bearer student-session' }, body };
}
async function setupSupabaseFetch(url) {
  const target = String(url);
  if (target.includes('/auth/v1/user')) return response(200, { id: 'student-1' });
  if (target.includes('/rest/v1/rpc/consume_quota')) return response(200, true);
  if (target.includes('/rest/v1/conversation_messages')) return response(200, []);
  if (target.includes('/consume_direct_question')) return response(200, { allowed: true, remaining: 4 });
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
  await aiHandler(appRequest({ action: 'topic', topic: 'la photosynthèse', level: 'Lycée', n: '5', profile: { display_name: 'Abdou', gender: 'homme', language: 'Français', country: 'Sénégal', class_name: 'Terminale', track: 'Série S' } }), res);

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
  assert.match(sentRequests[1].body.messages[1].content, /Genre de l'élève: homme/);
  assert.match(sentRequests[1].body.messages[0].content, /accorder toutes tes phrases/);
  assert.match(sentRequests[1].body.messages[1].content, /Langue préférée: Français/);
  assert.match(sentRequests[1].body.messages[1].content, /Classe: Terminale/);
  assert.match(sentRequests[1].body.messages[1].content, /Filière \/ spécialité: Série S/);
  assert.match(sentRequests[1].body.messages[1].content, /https:\/\/example\.edu\/photosynthesis/);
  assert.match(sentRequests[1].body.messages[0].content, /PERSONNALITÉ — PROFESSEUR EXPRESSIF/);
  assert.match(sentRequests[1].body.messages[0].content, /jamais insulter, humilier/);
  assert.match(sentRequests[1].body.messages[0].content, /s'entendent réellement dans la voix/);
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

test('n’use pas le quota si aucune clé fournisseur IA n’est configurée', async () => {
  setupEnv();
  delete process.env.GROQ_API_KEY;
  delete process.env.GEMINI_API_KEY;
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
  assert.deepEqual(res.body, { error: 'ai_not_configured' });
  assert.equal(quotaCalls, 0);
});

test('rebascule de Groq limité vers Gemini pour la recherche Web et le mini-cours structuré', async () => {
  setupEnv(); const geminiRequests = []; let groqCalls = 0;
  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.startsWith('https://api.groq.com/')) { groqCalls++; return response(429, {}); }
    if (target.startsWith('https://generativelanguage.googleapis.com/')) {
      const payload = JSON.parse(options.body); geminiRequests.push({ url: target, headers: options.headers, payload });
      if (payload.tools) return response(200, { candidates: [{ content: { parts: [{ text: 'La photosynthèse convertit la lumière en énergie chimique.' }] }, groundingMetadata: { groundingChunks: [{ web: { title: 'Université Exemple', uri: 'https://example.edu/photosynthesis' } }] } }] });
      const generated = { lesson: 'La photosynthèse transforme la lumière en énergie chimique.', questions: Array.from({ length: 10 }, (_, index) => ({ q: `Question ${index + 1}`, a: 'Réponse attendue', source: '' })) };
      return response(200, { candidates: [{ content: { parts: [{ text: JSON.stringify(generated) }] } }] });
    }
    return setupSupabaseFetch(url);
  };
  const res = result();
  await aiHandler(appRequest({ action: 'topic', topic: 'la photosynthèse', profile: { display_name: 'Abdou', language: 'Français', class_name: 'Terminale', track: 'Série S' } }), res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.provider, 'Gemini');
  assert.equal(res.body.searchProvider, 'Gemini');
  assert.equal(groqCalls, 1);
  assert.equal(geminiRequests.length, 2);
  assert.deepEqual(geminiRequests[0].payload.tools, [{ googleSearch: {} }]);
  assert.equal(geminiRequests[1].payload.generationConfig.responseMimeType, 'application/json');
  assert.equal(JSON.parse(res.body.text).questions.length, 10);
  assert.match(geminiRequests[1].payload.contents[0].parts[0].text, /https:\/\/example\.edu\/photosynthesis/);
  assert.equal(geminiRequests[0].headers['x-goog-api-key'], 'gemini-test-secret');
});

test('rebascule de la lecture photo Groq limitée vers la vision Gemini', async () => {
  setupEnv(); let geminiPayload;
  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.startsWith('https://api.groq.com/')) return response(429, {});
    if (target.startsWith('https://generativelanguage.googleapis.com/')) {
      geminiPayload = JSON.parse(options.body);
      return response(200, { candidates: [{ content: { parts: [{ text: '[Page 2] Équation lisible.' }] } }] });
    }
    return setupSupabaseFetch(url);
  };
  const res = result();
  await aiHandler(appRequest({ action: 'transcribe', image: 'aGVsbG8=', page: 2 }), res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.text, '[Page 2] Équation lisible.');
  assert.equal(res.body.provider, 'Gemini');
  assert.equal(geminiPayload.contents[0].parts.find(part => part.inlineData)?.inlineData.data, 'aGVsbG8=');
  assert.equal(geminiPayload.contents[0].parts.find(part => part.inlineData)?.inlineData.mimeType, 'image/jpeg');
});

test('renvoie une erreur contrôlée si Groq et Gemini échouent pendant la recherche', async () => {
  setupEnv();
  global.fetch = async url => {
    const target = String(url);
    if (target.startsWith('https://api.groq.com/')) return response(429, {});
    if (target.startsWith('https://generativelanguage.googleapis.com/')) return response(503, {});
    return setupSupabaseFetch(url);
  };
  const res = result();
  await assert.doesNotReject(aiHandler(appRequest({ action: 'topic', topic: 'algèbre' }), res));
  assert.equal(res.statusCode, 502);
  assert.deepEqual(res.body, { error: 'ai_providers_failed' });
});

test('refuse les requêtes sans session Supabase valide', async () => {
  setupEnv();
  global.fetch = async () => response(401, { message: 'no session' });
  const res = result();
  await aiHandler({ method: 'POST', headers: {}, body: { action: 'topic', topic: 'algèbre' } }, res);
  assert.equal(res.statusCode, 401);
  assert.deepEqual(res.body, { error: 'auth' });
});

test('la correction renvoie un sentiment contrôlé pour piloter la voix', async () => {
  setupEnv();
  let sentBody;
  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.startsWith('https://api.groq.com/')) {
      sentBody = JSON.parse(options.body);
      return response(200, { choices: [{ message: { content: JSON.stringify({ correct: false, message: "Pardon ?! Huit fois sept, tu me sors 54 ?! Réfléchis : sept fois huit, c'est quoi ?", emotion: 'surprise' }) } }] });
    }
    return setupSupabaseFetch(url);
  };
  const res = result();
  await aiHandler(appRequest({ action: 'grade', mode: 'topic', course: 'Huit fois sept font cinquante-six.', q: 'Combien font 8 x 7 ?', a: '56', answer: '54', profile: { display_name: 'Mohamed', gender: 'homme', language: 'Français' } }), res);
  assert.equal(res.statusCode, 200);
  const parsed = JSON.parse(res.body.text);
  assert.equal(parsed.correct, false);
  assert.equal(parsed.emotion, 'surprise');
  const schema = sentBody.response_format.json_schema.schema;
  assert.deepEqual(schema.required, ['correct', 'message', 'emotion']);
  assert.deepEqual(schema.properties.emotion.enum, ['neutre', 'encouragement', 'fierte', 'surprise', 'colere']);
  assert.match(sentBody.messages[1].content, /champ emotion/);
  assert.match(sentBody.messages[0].content, /Ne réponds jamais par le plat/);
});

test('une question directe reçoit une réponse immédiate, sans mini-cours ni quiz imposé', async () => {
  setupEnv();
  let sentBody, rpcBody;
  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.includes('/consume_direct_question')) { rpcBody = JSON.parse(options.body); return response(200, { allowed: true, remaining: 3 }); }
    if (target.startsWith('https://api.groq.com/')) {
      sentBody = JSON.parse(options.body);
      return response(200, { choices: [{ message: { content: JSON.stringify({ answer: "La Première Guerre mondiale a commencé en 1914 : l'assassinat de l'archiduc François-Ferdinand a déclenché une réaction en chaîne entre les alliances européennes.", emotion: 'encouragement' }) } }] });
    }
    return setupSupabaseFetch(url);
  };
  const res = result();
  await aiHandler(appRequest({ action: 'direct', question: 'Pourquoi la Première Guerre mondiale a-t-elle commencé ?', profile: { display_name: 'Mohamed', gender: 'homme', language: 'Français' } }), res);
  assert.equal(res.statusCode, 200);
  const parsed = JSON.parse(res.body.text);
  assert.equal(parsed.kind, 'question');
  assert.equal(parsed.remaining, 3);
  assert.equal(parsed.emotion, 'encouragement');
  assert.match(parsed.answer, /1914/);
  assert.deepEqual(rpcBody, { p_clarification: false });
  const schema = sentBody.response_format.json_schema.schema;
  assert.deepEqual(schema.required, ['answer', 'emotion']);
  const prompt = sentBody.messages[1].content;
  assert.match(prompt, /MODE QUESTIONS DIRECTES/);
  assert.match(prompt, /ne transforme jamais cette question en mini-cours/);
  assert.match(prompt, /ne pose aucune question pour tester la compréhension/);
  assert.match(prompt, /COURS PARTICULIER À LA DEMANDE/);
  assert.match(prompt, /ANALYSE DE LA DEMANDE/);
  assert.match(prompt, /UNE seule question courte et précise/);
  assert.match(prompt, /EXPLICATION PROGRESSIVE, PROPORTIONNÉE À LA DEMANDE/);
  assert.match(prompt, /sans jamais lui redemander une information déjà présente dans son profil/);
  assert.match(sentBody.messages[0].content, /PERSONNALITÉ — PROFESSEUR EXPRESSIF/);
});

test('une précision sur une réponse ne consomme pas de question du pack', async () => {
  setupEnv();
  let rpcBody;
  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.includes('/consume_direct_question')) { rpcBody = JSON.parse(options.body); return response(200, { allowed: true, kind: 'clarification', remaining: 3 }); }
    if (target.startsWith('https://api.groq.com/')) {
      return response(200, { choices: [{ message: { content: JSON.stringify({ answer: 'Précisément : les alliances ont transformé un conflit local en guerre européenne.', emotion: 'neutre' }) } }] });
    }
    return setupSupabaseFetch(url);
  };
  const res = result();
  await aiHandler(appRequest({ action: 'direct', question: 'Tu peux préciser le rôle des alliances ?', clarification: true, profile: { display_name: 'Mohamed', language: 'Français' } }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(JSON.parse(res.body.text).kind, 'clarification');
  assert.deepEqual(rpcBody, { p_clarification: true });
});

test('fil verrouillé : une précision reste sur la dernière question, sans historique global', async () => {
  setupEnv();
  let sentBody;
  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.includes('/consume_direct_question')) return response(200, { allowed: true, kind: 'clarification', remaining: 3 });
    if (target.startsWith('https://api.groq.com/')) {
      sentBody = JSON.parse(options.body);
      return response(200, { choices: [{ message: { content: JSON.stringify({ answer: 'Reprenons calmement les globules rouges et les globules blancs.', emotion: 'encouragement' }) } }] });
    }
    return setupSupabaseFetch(url);
  };
  const res = result();
  await aiHandler(appRequest({
    action: 'direct',
    question: 'Je ne comprends pas.',
    clarification: true,
    last_turn: {
      question: 'Quelle est la différence entre les globules rouges et les globules blancs ?',
      answer: 'Les globules rouges transportent le dioxygène. Les globules blancs défendent le corps.'
    },
    profile: { display_name: 'Mohamed', language: 'Français' }
  }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(JSON.parse(res.body.text).kind, 'clarification');
  const prompt = sentBody.messages[1].content;
  // Le prompt verrouille le fil sur le dernier tour…
  assert.match(prompt, /FIL VERROUILLÉ/);
  assert.match(prompt, /globules rouges et les globules blancs/);
  assert.match(prompt, /INTERDIT de parler d'une autre question/);
  // …et ne contient AUCUN historique global susceptible de ramener un ancien sujet.
  assert.doesNotMatch(prompt, /HISTORIQUE PRIVÉ/);
  assert.doesNotMatch(prompt, /photosynthèse/);
});

test('fil verrouillé : une nouvelle question indépendante ne reçoit aucun ancien sujet', async () => {
  setupEnv();
  let sentBody;
  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.includes('/consume_direct_question')) return response(200, { allowed: true, remaining: 3 });
    if (target.startsWith('https://api.groq.com/')) {
      sentBody = JSON.parse(options.body);
      return response(200, { choices: [{ message: { content: JSON.stringify({ answer: 'La vitesse se calcule en divisant la distance par le temps.', emotion: 'neutre' }) } }] });
    }
    return setupSupabaseFetch(url);
  };
  const res = result();
  await aiHandler(appRequest({ action: 'direct', question: 'Quelle est la formule de la vitesse ?', clarification: false, profile: { display_name: 'Mohamed', language: 'Français' } }), res);
  assert.equal(res.statusCode, 200);
  const prompt = sentBody.messages[1].content;
  assert.doesNotMatch(prompt, /HISTORIQUE PRIVÉ/);
  assert.doesNotMatch(prompt, /FIL VERROUILLÉ/);
  assert.match(prompt, /traite uniquement cette question/);
});

test('PDF volumineux : le cours est tronqué avant Groq (plus de 413)', async () => {
  setupEnv();
  let sentBody;
  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.startsWith('https://api.groq.com/')) {
      sentBody = JSON.parse(options.body);
      const generated = { questions: Array.from({ length: 10 }, (_, i) => ({ q: `Question ${i + 1}`, a: 'Réponse attendue', source: '' })) };
      return response(200, { choices: [{ message: { content: JSON.stringify(generated) } }] });
    }
    return setupSupabaseFetch(url);
  };
  const res = result();
  const bigCourse = `DEBUT_DU_COURS ${'mot '.repeat(9000)} MILIEU_DU_COURS ${'mot '.repeat(9000)} FIN_DU_COURS`;
  await aiHandler(appRequest({ action: 'questions', course: bigCourse, level: 'Lycée', n: '5', profile: { display_name: 'Mohamed', language: 'Français' } }), res);
  assert.equal(res.statusCode, 200);
  const prompt = sentBody.messages.map(m => m.content).join('\n');
  assert.match(prompt, /DEBUT_DU_COURS/);
  assert.match(prompt, /FIN_DU_COURS/);
  assert.match(prompt, /milieu du cours tronqué/);
  for (const message of sentBody.messages) {
    if (typeof message.content === 'string') assert.ok(message.content.length <= 24500, `message trop long: ${message.content.length}`);
  }
});

test('Gemini : modèle retiré (404) → repli automatique sur gemini-3.5-flash-lite', async () => {
  setupEnv();
  process.env.GEMINI_MODEL = 'gemini-2.5-flash';
  const geminiUrls = [];
  global.fetch = async (url, options = {}) => {
    const target = String(url);
    if (target.startsWith('https://api.groq.com/')) return response(413, {});
    if (target.startsWith('https://generativelanguage.googleapis.com/')) {
      geminiUrls.push(target);
      if (target.includes('gemini-2.5-flash')) return response(404, {});
      return response(200, { candidates: [{ content: { parts: [{ text: JSON.stringify({ answer: 'Le ciel est bleu à cause de la diffusion de Rayleigh.', emotion: 'neutre' }) }] } }] });
    }
    if (target.includes('/consume_direct_question')) return response(200, { allowed: true, remaining: 4 });
    return setupSupabaseFetch(url);
  };
  const res = result();
  await aiHandler(appRequest({ action: 'direct', question: 'Pourquoi le ciel est-il bleu ?', profile: { display_name: 'Mohamed', language: 'Français' } }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(JSON.parse(res.body.text).answer, 'Le ciel est bleu à cause de la diffusion de Rayleigh.');
  assert.equal(geminiUrls.length, 2);
  assert.match(geminiUrls[0], /gemini-2\.5-flash/);
  assert.match(geminiUrls[1], /gemini-3\.5-flash-lite/);
});

async function detectLessons(course, lessons) {
  setupEnv(); let prompt = '';
  global.fetch = async (url, options = {}) => {
    if (String(url).startsWith('https://api.groq.com/')) {
      prompt = JSON.parse(options.body).messages[1].content;
      const found = lessons.map(([title, marker]) => ({ title, start_block: Number(prompt.match(new RegExp(`\\[B(\\d+)\\] ${marker}`))?.[1]) }));
      return response(200, { choices: [{ message: { content: JSON.stringify({ lessons: found }) } }] });
    }
    return setupSupabaseFetch(url);
  };
  const res = result();
  await aiHandler(appRequest({ action: 'lessons', course }), res);
  return { res, prompt };
}

test('leçons : deux leçons sur la même page sont séparées sans mélanger leur texte', async () => {
  const course = '[Page 1]\nLeçon 1 : La photosynthèse\nLa plante utilise la lumière.\nLeçon 2 : La colonisation\nLes empires européens.\n\n';
  const { res } = await detectLessons(course, [['La photosynthèse', '\\[Page 1\\]'], ['La colonisation', 'Leçon 2']]);
  assert.equal(res.statusCode, 200);
  const { lessons } = JSON.parse(res.body.text);
  assert.equal(lessons.length, 2);
  assert.doesNotMatch(course.slice(lessons[0].start, lessons[0].end), /colonisation/);
  assert.doesNotMatch(course.slice(lessons[1].start, lessons[1].end), /photosynthèse/);
  assert.equal(lessons[1].end, course.length);
});

test('leçons : une leçon unique couvre toutes ses pages', async () => {
  const course = Array.from({ length: 6 }, (_, page) => `[Page ${page + 1}]\nSuite de la leçon sur les fractions.\n\n`).join('');
  const { res } = await detectLessons(course, [['Les fractions', '\\[Page 1\\]']]);
  assert.deepEqual(JSON.parse(res.body.text).lessons, [{ title: 'Les fractions', start: 0, end: course.length }]);
});

test('leçons : dans un long document, un titre au milieu reste visible et la demande tient dans la limite Groq', async () => {
  const filler = 'Texte de cours assez long pour remplir une ligne entière du document.\n'.repeat(1500);
  const course = `[Page 1]\n${filler}Chapitre 2 : Les volcans\n${filler}`;
  const { res, prompt } = await detectLessons(course, [['Un', '\\[Page 1\\]'], ['Les volcans', 'Chapitre 2']]);
  assert.ok(prompt.length < 24000);
  const { lessons } = JSON.parse(res.body.text);
  assert.ok(course.slice(lessons[1].start).startsWith('Chapitre 2'));
});

test('leçons : une réponse inexploitable donne une erreur, jamais une séance', async () => {
  const { res } = await detectLessons('[Page 1]\nCours.', [['Fantôme', 'absent']]);
  assert.equal(res.statusCode, 502);
});

async function callLesson(body, answer) {
  setupEnv(); let prompt = '';
  global.fetch = async (url, options = {}) => {
    if (String(url).startsWith('https://api.groq.com/')) {
      prompt = JSON.parse(options.body).messages[1].content;
      return response(200, { choices: [{ message: { content: JSON.stringify(answer) } }] });
    }
    if (String(url).includes('generativelanguage')) return response(503, {});
    return setupSupabaseFetch(url);
  };
  const res = result();
  await aiHandler(appRequest(body), res);
  return { res, prompt, data: res.statusCode === 200 ? JSON.parse(res.body.text) : null };
}

test('plan : les parties couvrent tout le cours et une partie trop longue est scindée sans perte', async () => {
  const course = `[Page 1]\nIntroduction courte.\n[Page 2]\n${'Une ligne du cours sur les forces et les masses.\n'.repeat(700)}`;
  const { data } = await callLesson({ action: 'plan', course, title: 'Forces' }, { overview: 'Bienvenue.', unreadable: ['Page 2 : figure floue'], parts: [{ title: 'Intro', start_block: 1, notions: ['force'] }, { title: 'Masse', start_block: 2, notions: ['masse'] }] });
  assert.equal(data.parts.map(part => course.slice(part.start, part.end)).join(''), course);
  assert.ok(data.parts.length > 2);
  assert.ok(data.parts.every(part => part.end - part.start <= 15000));
  assert.deepEqual(data.parts.flatMap(part => part.notions), ['force', 'masse']);
  assert.deepEqual(data.unreadable, ['Page 2 : figure floue']);
});

test('explication : une question posée pendant l’évaluation protège la réponse attendue', async () => {
  const { prompt, data } = await callLesson({ action: 'explain', request: 'question', question: 'C’est quoi une force ?', pending_question: 'Donne l’unité de la force', part_text: 'La force est en newtons.' }, { answer: 'Une poussée.', emotion: 'neutre' });
  assert.equal(data.answer, 'Une poussée.');
  assert.match(prompt, /Donne l’unité de la force/);
  assert.match(prompt, /Ne donne ni sa réponse/);
});

test('évaluation : l’IA choisit la suite selon les réponses et peut arrêter librement', async () => {
  const body = { action: 'next_question', notions: ['force', 'masse'], parts: [{ title: 'P', explanation: 'E', text: 'T' }], asked: [{ q: 'Q1', correct: true, tries: 0, notions: ['force'] }] };
  const next = await callLesson(body, { done: false, notions: [2], q: 'Q2', a: 'R2', source: '[Page 1]' });
  assert.match(next.prompt, /\[N1\] force — maîtrisée/);
  assert.match(next.prompt, /\[N2\] masse — pas encore évaluée/);
  assert.deepEqual(next.data.notions, ['masse']);
  const end = await callLesson(body, { done: true, notions: [], q: '', a: '', source: '' });
  assert.deepEqual(end.data, { done: true });
});

test('évaluation : impossible de terminer sans aucune question', async () => {
  const { res } = await callLesson({ action: 'next_question', notions: ['force'], parts: [], asked: [] }, { done: true, notions: [], q: '', a: '', source: '' });
  assert.equal(res.statusCode, 502);
});

test('IA saturée : le délai de reprise est transmis, sauf pour une limite longue', async () => {
  const ask = async wait => {
    setupEnv();
    global.fetch = async url => {
      if (String(url).startsWith('https://api.groq.com/')) return { ...response(429, {}), headers: { get: () => String(wait) } };
      if (String(url).includes('generativelanguage')) return response(403, {});
      return setupSupabaseFetch(url);
    };
    const res = result();
    await aiHandler(appRequest({ action: 'transcribe', image: 'abc' }), res);
    assert.equal(res.statusCode, 502);
    return res.body.retry_after;
  };
  assert.equal(await ask(12), 12);
  assert.equal(await ask(3600), undefined);
});

test('correction : au premier essai raté, la valeur attendue n’est jamais affichée', async () => {
  const body = { action: 'grade', course: 'U = R × I', q: 'U = 12 V et R = 6 Ω. Calcule I.', a: 'I = 12 / 6 = 2 A', answer: '72 A' };
  const reply = { correct: false, message: 'Pardon ?! Tu as multiplié. Divise 12 V par 6 Ω, tu obtiendras 2 A. Réessaie !', emotion: 'surprise' };
  const first = await callLesson(body, reply);
  assert.equal(first.data.message, 'Pardon ?! Tu as multiplié. Réessaie !');
  const last = await callLesson({ ...body, last: true }, reply);
  assert.match(last.data.message, /2 A/);
});

test('leçons : les sections d’un même chapitre sont réunies, les autres restent séparées', async () => {
  const course = '[Page 1]\nLa loi d’Ohm.\n[Page 2]\nPuissance électrique.\n[Page 3]\nLa Révolution française.\n';
  const { data } = await callLesson({ action: 'lessons', course }, { lessons: [
    { chapter: 'Électricité', title: 'Loi d’Ohm', start_block: 1 }, { chapter: 'électricité ', title: 'Puissance', start_block: 2 }, { chapter: 'Révolution française', title: '1789', start_block: 3 }
  ] });
  assert.deepEqual(data.lessons.map(lesson => lesson.title), ['Électricité', '1789']);
  assert.match(course.slice(data.lessons[0].start, data.lessons[0].end), /Puissance électrique/);
});
