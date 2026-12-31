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

test('les textes et réglages de séance restent dans la vue authentifiée', () => {
  const start = html.indexOf('<section id="home"');
  const end = html.indexOf('</section>', start);
  assert.ok(start >= 0 && end > start, 'la section d’accueil existe');
  const home = html.slice(start, end);
  for (const text of ['Bienvenue dans ton espace', 'Prête pour ta séance de révision', 'Comment veux-tu réviser ?', 'Niveau pour cette séance', 'Nombre de questions']) {
    assert.ok(home.includes(text), `le texte « ${text} » appartient à l’accueil authentifié`);
  }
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
