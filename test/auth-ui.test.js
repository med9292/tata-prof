const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');

test('la page démarre sur la connexion, sans exposer l’accueil ni la navigation', () => {
  assert.match(html, /<main id="app" data-auth-state="signed-out">/);
  assert.match(html, /<section id="login" class="panel auth-panel">/);
  assert.match(html, /<section id="home" class="view" hidden>/);
  assert.match(html, /<nav id="bottomNav"[^>]*hidden>/);
  assert.doesNotMatch(html, /Parler à Tata Prof|id="talk"/);
  const profileStart = html.indexOf('<section id="profile"');
  const profileEnd = html.indexOf('</section>', profileStart);
  const profile = html.slice(profileStart, html.indexOf('<section id="quiz"', profileStart));
  assert.ok(profileEnd > profileStart && profile.includes('id="out"'), 'la déconnexion appartient à la vue Profil');
  assert.equal((html.match(/id="out"/g) || []).length, 1);
  assert.match(css, /#app\[data-auth-state="signed-out"\] \.ring/);
  assert.match(css, /#app\[data-auth-state="signed-out"\] #cap/);
});

test('l’accueil conserve ses choix de révision et seulement le bouton de lancement', () => {
  const start = html.indexOf('<section id="home"');
  const end = html.indexOf('</section>', start);
  assert.ok(start >= 0 && end > start, 'la section d’accueil existe');
  const home = html.slice(start, end);
  for (const text of ['Bienvenue dans ton espace', 'Comment veux-tu réviser ?', 'Importer un cours PDF', 'Photographier un cours', 'Réviser un thème']) {
    assert.ok(home.includes(text), `le texte « ${text} » appartient à l’accueil authentifié`);
  }
  assert.match(home, /<button id="go" disabled>Commencer la révision<\/button>/);
  assert.doesNotMatch(home, /Niveau pour cette séance|Nombre de questions|id="level"|id="n"/);
});

test('le démarrage requiert prénom, niveau, classe et filière enregistrés dans Supabase', () => {
  for (const id of ['profileName', 'profileLevel', 'profileClass', 'profileTrack']) {
    assert.match(html, new RegExp(`<(?:input|select) id="${id}"[^>]*required`));
  }
  assert.match(app, /async function saveRequiredProfile\(userId\)/);
  assert.match(app, /from\('profiles'\)\.upsert\(\{ user_id: userId, \.\.\.profile/);
  assert.match(app, /const savedProfile = await saveRequiredProfile\(userId\);\s*if \(!savedProfile \|\| signedInUser\?\.id !== userId\) return;/);
  assert.match(app, /level = savedProfile\.level/);
  assert.doesNotMatch(app, /\$\('level'\)/);
});

test('la dictée élève est dans le quiz et la sortie vocale utilise Deepgram, pas Gemini Live', () => {
  const quizStart = html.indexOf('<section id="quiz"');
  const quizEnd = html.indexOf('</section>', quizStart);
  const quiz = html.slice(quizStart, quizEnd);
  assert.match(quiz, /<button id="answerVoice"[^>]*>Dicter ma réponse<\/button>/);
  assert.doesNotMatch(html.slice(html.indexOf('<section id="home"'), html.indexOf('</section>', html.indexOf('<section id="home"'))), /answerVoice|Parler à Tata Prof/);
  assert.match(app, /class DeepgramVoice/);
  assert.match(app, /\/api\/deepgram-speak/);
  assert.match(app, /\/api\/deepgram-transcribe/);
  assert.doesNotMatch(app, /GeminiVoice|\/api\/live-token|generativelanguage\.googleapis/);
});

test('profil, cours et progression sont chargés ou écrits avec l’identifiant du compte', () => {
  assert.match(app, /tata-prof-profile:\$\{userId\}/);
  assert.match(app, /const QUESTION_COUNT = 10/);
  assert.doesNotMatch(app, /\$\('n'\)/);
  assert.match(app, /from\('study_sessions'\)[\s\S]*?\.eq\('user_id', userId\)/);
  assert.match(app, /from\('results'\)[\s\S]*?\.eq\('user_id', userId\)/);
  assert.match(app, /user_id: userId, title/);
  assert.match(app, /user_id: userId, score: percent/);
  assert.match(app, /if \(!signedInUser\) \{[\s\S]*?return false;/);
});
