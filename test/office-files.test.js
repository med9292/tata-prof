// Première carte : PDF, Word (.docx) et PowerPoint (.pptx) entrent dans le même
// pipeline que le PDF. L'extraction se fait dans le navigateur via JSZip (CDN cdnjs,
// même source que pdf.js) ; ici on charge les fonctions réelles d'app.js et de vrais
// fichiers générés (test/fixtures) pour prouver que le texte sort dans l'ordre.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const jszipSource = fs.readFileSync('/tmp/jszip.min.js', 'utf8');

function loadOfficeHelpers() {
  const start = app.indexOf('const DOCX_TYPE');
  const fnEnd = app.indexOf('async function countDocumentSections');
  assert.ok(start >= 0 && fnEnd > start, 'les helpers Word/PowerPoint existent dans app.js');
  const sandbox = { console, setImmediate, setTimeout, clearTimeout };
  vm.createContext(sandbox);
  vm.runInContext(jszipSource, sandbox);
  sandbox.Uint8Array = vm.runInContext('Uint8Array', sandbox);
  // Les const d'app.js restent dans le scope lexical du script vm : on les exporte
  // dans le même passage pour pouvoir les appeler depuis le test.
  const source = `${app.slice(start, fnEnd)}\n;globalThis.__exp = { isPdf, isDocx, isPptx, isPhoto, isDocumentFile, readOfficeSections };`;
  vm.runInContext(source, sandbox);
  assert.ok(sandbox.__exp, 'helpers exportés depuis app.js');
  return sandbox;
}

function fakeFile(sandbox, name, type) {
  const buffer = fs.readFileSync(path.join(__dirname, 'fixtures', name));
  // JSZip chargé dans le contexte vm attend un ArrayBuffer de son propre realm.
  const bytes = new sandbox.Uint8Array(buffer);
  return {
    name, type, size: buffer.length,
    arrayBuffer: async () => bytes.buffer
  };
}

test('la 1re carte accepte PDF, Word et PowerPoint (accept + JSZip en CDN)', () => {
  assert.match(html, /Réviser à partir d’un document/);
  assert.match(html, /PDF, Word ou PowerPoint/);
  assert.match(html, /<input id="file"[^>]*accept="[^"]*\.docx[^"]*\.pptx[^"]*"/);
  assert.match(html, /<input id="file"[^>]*accept="[^"]*application\/pdf[^"]*"/);
  assert.match(html, /cdnjs\.cloudflare\.com\/ajax\/libs\/jszip\/3\.10\.1\/jszip\.min\.js/);
  // JSZip doit être chargé AVANT app.js pour être disponible à la lecture.
  assert.ok(html.indexOf('jszip.min.js') < html.indexOf('src="app.js"'), 'JSZip chargé avant app.js');
});

test('détection des formats par type MIME et par extension (les téléphones varient)', () => {
  const { isPdf, isDocx, isPptx, isPhoto, isDocumentFile } = loadOfficeHelpers().__exp;
  const docxMime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const pptxMime = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
  assert.equal(isDocx({ name: 'cours', type: docxMime }), true);
  assert.equal(isDocx({ name: 'cours.DOCX', type: '' }), true);
  assert.equal(isPptx({ name: 'expo', type: pptxMime }), true);
  assert.equal(isPptx({ name: 'expo.PPTX', type: 'application/octet-stream' }), true);
  assert.equal(isPdf({ name: 'lecon.pdf', type: '' }), true);
  assert.equal(isPhoto({ name: 'page.jpg', type: 'image/jpeg' }), true, 'une vraie photo reste une photo');
  assert.equal(isDocumentFile({ name: 'page.jpg', type: 'image/jpeg' }), false);
  assert.equal(isPhoto({ name: 'cours.docx', type: docxMime }), false, 'un Word n’est jamais traité comme une photo');
});

test('extraction Word (.docx) : paragraphes dans l’ordre, section Partie 1', async () => {
  const sandbox = loadOfficeHelpers();
  const sections = await sandbox.__exp.readOfficeSections(fakeFile(sandbox, 'cours-fractions.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'));
  assert.equal(sections.length, 1);
  assert.equal(sections[0].label, 'Partie 1');
  assert.match(sections[0].text, /Chapitre 1 : Les fractions/);
  assert.match(sections[0].text, /Une fraction représente une partie d’un tout\./);
  assert.match(sections[0].text, /Exemple : 1\/2 \+ 1\/4 = 3\/4\./);
  assert.ok(sections[0].text.indexOf('Chapitre 1') < sections[0].text.indexOf('Exemple'), 'l’ordre du document est conservé');
});

test('extraction PowerPoint (.pptx) : une section par diapositive, dans l’ordre', async () => {
  const sandbox = loadOfficeHelpers();
  const sections = await sandbox.__exp.readOfficeSections(fakeFile(sandbox, 'cours-volcans.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'));
  assert.equal(sections.length, 2);
  assert.equal(sections[0].label, 'Diapositive 1');
  assert.equal(sections[1].label, 'Diapositive 2');
  assert.match(sections[0].text, /Les volcans/);
  assert.match(sections[0].text, /Un volcan a un cratère\./);
  assert.match(sections[1].text, /Une éruption effusive coule lentement\./);
});

test('readCourse branche Word/PowerPoint dans le même pipeline que le PDF, sans doublon', () => {
  assert.match(app, /if \(!isPdf\(file\)\) \{[\s\S]{0,400}readOfficeSections\(file\)/);
  assert.match(app, /pages\.push\(\{ label: section\.label, page: '', text: section\.text \}\)/);
  assert.match(app, /files\.filter\(file => !isPhoto\(file\)\)\.forEach\(countDocumentSections\)/);
  assert.match(app, /const sourceKind = mode === 'photo' \? 'photo' : \(files\.some\(f => f\.type === 'application\/pdf'\) \? 'pdf' : \(mode === 'topic' \? 'theme' : 'document'\)\);/);
  // Les références de sections sont relues au même endroit que [Page N] (leçon en cours + bilan).
  assert.match(app, /Page\|Partie\|Diapositive/);
  assert.doesNotMatch(app, /countPdfPages/);
});

test('les anciens formats binaires .doc/.ppt ne sont pas acceptés par la carte', () => {
  const accept = (html.match(/<input id="file"[^>]*accept="([^"]*)"/) || [])[1] || '';
  const extensions = accept.split(',').map(token => token.trim()).filter(token => token.startsWith('.'));
  assert.ok(extensions.includes('.docx') && extensions.includes('.pptx'), 'les formats modernes sont acceptés');
  assert.ok(!extensions.includes('.doc') && !extensions.includes('.ppt'), 'les anciens formats binaires ne sont pas acceptés');
});
