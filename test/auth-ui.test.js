const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const sql = fs.readFileSync(path.join(root, 'supabase.sql'), 'utf8');

test('la page démarre sur la connexion, sans exposer l’accueil ni la navigation', () => {
  assert.match(html, /<main id="app" data-auth-state="signed-out">/);
  assert.match(html, /<section id="login" class="panel auth-panel">/);
  assert.match(html, /<section id="home" class="view" hidden>/);
  assert.match(html, /<nav id="bottomNav"[^>]*hidden>/);
  assert.doesNotMatch(html, /id="talk"/);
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
  for (const text of ['Comment veux-tu réviser ?', 'Réviser à partir d’un document', 'Photographier un cours', 'Poser une question à Tata Prof']) {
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
  assert.match(quiz, /<button id="answerVoice"[^>]*class="mic-button"[^>]*aria-label="Parler à Tata Prof/);
  assert.match(quiz, /<span id="answerVoiceLabel">Parler à Tata Prof<\/span>/);
  assert.match(quiz, /<svg viewBox="0 0 24 24"/);
  assert.doesNotMatch(html.slice(html.indexOf('<section id="home"'), html.indexOf('</section>', html.indexOf('<section id="home"'))), /answerVoice/);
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

test('historiques Profil : un seul élément visible, les autres derrière « Voir plus »', () => {
  assert.match(html, /<button id="purchaseHistoryMore"[^>]*class="history-more sec"[^>]*hidden[^>]*>Voir plus<\/button>/);
  assert.match(html, /<button id="creditHistoryMore"[^>]*class="history-more sec"[^>]*hidden[^>]*>Voir plus<\/button>/);
  assert.match(app, /if \(index > 0\) card\.hidden = true;/);
  assert.match(app, /moreButton\.hidden = false;/);
  assert.match(app, /moreButton\.textContent = expanded \? 'Voir plus' : 'Voir moins';/);
  assert.match(app, /\$\('purchaseHistoryMore'\)/);
  assert.match(app, /\$\('creditHistoryMore'\)/);
  assert.match(css, /\.history-more\{/);
});

test('carte contact Profil : e-mail et téléphone cliquables pour signaler un problème', () => {
  const start = html.indexOf('<section class="contact-card"');
  assert.ok(start >= 0, 'la carte contact existe dans la fenêtre Profil');
  const card = html.slice(start, html.indexOf('<button id="out"', start));
  assert.match(card, /Nous contacter/);
  assert.match(card, /href="mailto:wlhabib92@gmail\.com"/);
  assert.match(card, /wlhabib92@gmail\.com/);
  assert.match(card, /href="tel:\+221778762082"/);
  assert.match(card, /\+221 77 876 20 82/);
  assert.match(css, /\.contact-card\{/);
  assert.match(css, /\.contact-row\{/);
});

test('accueil : une seule salutation, accordée selon le genre du profil', () => {
  assert.doesNotMatch(html, /Bienvenue dans ton espace/);
  // Plus de titre fixe à l'accueil : seule la salutation parlée/animée
  // (« Bonjour <prénom>, prêt(e)… ») apparaît, sous l'avatar. Le mot
  // « Bonjour » reste donc absent de la section accueil — mais il est
  // autorisé dans la bienvenue visible de la carte questions
  // (#directWelcomeText, phrase validée par l'utilisateur).
  assert.doesNotMatch(html, /id="welcomeTitle"/);
  const homeStart = html.indexOf('<section id="home"');
  const homeEnd = html.indexOf('</section>', homeStart);
  assert.ok(homeStart >= 0 && homeEnd > homeStart, 'la section d’accueil existe');
  assert.doesNotMatch(html.slice(homeStart, homeEnd), /Bonjour/g);
  assert.doesNotMatch(app, /welcomeTitle/);
  assert.doesNotMatch(css, /#welcomeTitle/);
  assert.match(html, /<label for="profileGender">/);
  assert.match(html, /<select id="profileGender">[\s\S]*?<option value="homme">Un homme<\/option>[\s\S]*?<option value="femme">Une femme<\/option>/);
  assert.match(app, /function agreedWelcome\(profile = \{\}\)/);
  assert.match(app, /profile\.gender === 'femme' \? 'prête' : 'prêt'/);
  assert.match(app, /gender: \['homme', 'femme'\]\.includes\(\$\('profileGender'\)\?\.value\)/);
  assert.match(app, /select\('display_name,gender,language/);
  assert.doesNotMatch(app, /Bonjour \$\{name\} ! Prêt/);
});

test('reprise de séance : aucune salutation d\'accueil, on repart sur la question en cours', () => {
  assert.match(app, /salutation d'accueil/);
  assert.match(app, /async function restartCourse\(id\) \{[\s\S]*?voiceAgent\.clearAudio\(\)/);
  const restartStart = app.indexOf('async function restartCourse(id)');
  const restartBlock = app.slice(restartStart, restartStart + 4000);
  assert.doesNotMatch(restartBlock, /agreedWelcome|Bonjour/);
});

test('navigation : de vraies icônes SVG thématiques pour les 4 onglets', () => {
  for (const view of ['home', 'courses', 'progress', 'profile']) {
    assert.match(html, new RegExp(`data-view="${view}"[^>]*><span class="nav-icon"[^>]*><svg viewBox="0 0 24 24"`), `icône SVG pour ${view}`);
  }
  assert.doesNotMatch(html, /⌂|▤|◷/);
  assert.match(css, /\.nav-item\.active \.nav-icon\{[^}]*linear-gradient/);
  assert.match(css, /\.nav-item:hover[^}]*\.nav-icon svg\{transform:scale\(1\.12\)\}/);
});

test('survol et lueur sur les boutons et les champs de saisie', () => {
  assert.match(css, /button:hover:not\(:disabled\)\{[^}]*box-shadow:[^}]*#b9812e/);
  assert.match(css, /:focus\{border-color:var\(--gold\);box-shadow:[^}]*#b9812e/);
  assert.match(css, /\.mic-button\{[^}]*linear-gradient\(135deg,var\(--burgundy\)/);
  assert.match(css, /\.mic-button\.listening\{/);
});

test('questions directes : carte cliquable sans champ, saisie unique dans la vue questions', () => {
  assert.match(html, /<button id="openDirect"[^>]*class="mode-card topic-card"/);
  assert.match(html, /Poser ma question/);
  assert.doesNotMatch(html, /id="directQuestion"/);
  assert.doesNotMatch(html, /id="askDirect"/);
  assert.doesNotMatch(html, /id="directQuestionVoice"/);
  assert.match(html, /<small id="directQuota"[^>]*>/);
  assert.match(html, /<section id="direct" class="view panel" hidden>/);
  // Le fil écrit est masqué (hidden) : seul le texte défilant parlé et le
  // bouton PDF sont visibles sur la carte questions.
  assert.match(html, /<div id="directThread" class="direct-thread" aria-live="polite" hidden><\/div>/);
  assert.match(html, /<textarea id="directFollowup"/);
  assert.match(html, /<button id="directFollowupVoice"[^>]*class="mic-button mic-compact question-mic"/);
  assert.doesNotMatch(html, /id="topic"/);
  assert.match(app, /startListening\(target = \{ buttonId: 'answerVoice'/);
  assert.match(app, /field\.dispatchEvent\(new Event\('input'/);
  assert.match(app, /action: 'direct'/);
  assert.match(app, /clarification: true/);
  assert.match(app, /\$\('openDirect'\)\.onclick/);
  assert.match(app, /function showDirectWelcome\(\)/);
  // Bienvenue PARLÉE validée par l'utilisateur : aucun paragraphe fixe
  // dans la page. Tata Prof prononce la phrase à l'ouverture, le texte
  // défile dans #cap au rythme de la voix puis s'efface tout seul.
  assert.doesNotMatch(html, /id="directWelcomeText"|direct-welcome/);
  assert.doesNotMatch(css, /\.direct-welcome/);
  assert.doesNotMatch(html, /Une réponse claire et complète, adaptée à ton niveau/);
  assert.doesNotMatch(html, /Si ta demande est ambiguë, Tata Prof te posera une seule courte question/);
  assert.doesNotMatch(app, /Quelle question t'amène aujourd'hui/);
  assert.match(app, /if \(directTurns\.length\) return;\s*say\('Bonjour, et bienvenue ! Aujourd’hui, qu’as-tu envie de comprendre ou d’apprendre \? Pose ta question avec tes propres mots : je t’explique calmement, pas à pas, jusqu’à ce que ce soit clair pour toi\.', 'encouragement'\);/);
  // Synchro voix/texte demandée par l'utilisateur : le défilement ne
  // démarre qu'au vrai départ du son (avant, le texte arrivait ~3 s
  // après la parole), et il reste affiché 20 s après la fin de la
  // parole au lieu de s'effacer avant la fin de la dictée.
  assert.match(app, /let spokenTextTimer = null;/);
  assert.match(app, /const SPOKEN_TEXT_HOLD_MS = 20000;/);
  assert.match(app, /spokenTextTimer = setTimeout\(\(\) => clearSpokenText\(\), words\.length \* delay \+ SPOKEN_TEXT_HOLD_MS\);/);
  assert.doesNotMatch(app, /words\.length \* delay \+ 1200/);
  assert.match(app, /function showSpokenText\(text, emotion = 'neutre', \{ syncToSpeech = false \} = \{\}\)/);
  assert.match(app, /speechStartWaiters\.add\(startNow\);/);
  assert.match(app, /function notifySpeechStarted\(\)/);
  assert.match(app, /showSpokenText\(text, emotion, \{ syncToSpeech: true \}\);/);
  assert.match(app, /source\.start\(\);[^}]*notifySpeechStarted\(\);/);
  assert.match(app, /media\.onplaying = \(\) => notifySpeechStarted\(\);/);
  assert.match(app, /utterance\.onstart = \(\) => \{[^}]*notifySpeechStarted\(\); \};/);
  assert.match(app, /function clearSpokenText\(\) \{\s*if \(spokenTextTimer\) \{ clearTimeout\(spokenTextTimer\); spokenTextTimer = null; \}/);
  assert.match(app, /directQuestions|3 questions|questions libres/);
  assert.match(app, /showView\('direct'\)/);
  assert.doesNotMatch(app, /action: 'topic'/);
  assert.doesNotMatch(css, /\.question-input-row/);
  assert.match(css, /\.direct-thread\{display:grid;gap:12px;margin:0\}/);
});

test('Mes cours professionnel : recherche, filtres, détail, PDF, suppression et hors-ligne', () => {
  assert.match(html, /<input id="courseSearch"[^>]*placeholder="Rechercher un cours/);
  assert.match(html, /<select id="courseSubjectFilter"/);
  assert.match(html, /<select id="courseSort"/);
  assert.match(html, /<article id="courseDetail"/);
  assert.match(html, /id="courseSummary"/);
  assert.match(html, /id="courseBody"/);
  assert.match(html, /id="courseQuestions"/);
  assert.match(html, /id="courseDownloadPdf"/);
  assert.match(html, /id="courseListen"/);
  assert.match(html, /id="courseDelete"/);
  assert.match(html, /jspdf\.umd\.min\.js/);
  assert.match(app, /tata-prof-courses:\$\{userId\}/);
  assert.match(app, /readCachedCourses/);
  assert.match(app, /myCoursesSource = myCourses\.length \? 'cache' : 'none'/);
  assert.match(app, /filteredCourses/);
  assert.match(app, /window\.jspdf\?\.jsPDF/);
  assert.match(app, /doc\.save\(`tata-prof-/);
  assert.match(app, /\.delete\(\)\.eq\('id', id\)\.eq\('user_id', userId\)/);
  assert.match(app, /final_score = qs\.length/);
  assert.match(app, /payload\.summary = courseSummaryText\(\)/);
  assert.match(app, /Hors ligne : affichage de ta bibliothèque/);
  assert.match(app, /La réécoute vocale nécessite une connexion \(fichier audio dans Supabase\)/);
  assert.doesNotMatch(app, /start_course[\s\S]{0,120}openCourse|openCourse[\s\S]{0,120}start_course/);
});

test('réécoute Mes cours : audio stocké dans Supabase, uniquement pour les cours terminés', () => {
  assert.match(sql, /INSERT INTO storage\.buckets \(id, name, public, file_size_limit, allowed_mime_types\)[\s\S]*'course-audio', 'course-audio', false/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.course_audio/);
  assert.match(sql, /session_id uuid NOT NULL REFERENCES public\.study_sessions\(id\) ON DELETE CASCADE/);
  assert.match(sql, /CREATE UNIQUE INDEX IF NOT EXISTS course_audio_session_idx/);
  assert.match(sql, /eleve voit ses audios[\s\S]*\(SELECT auth\.uid\(\)\) = user_id/);
  assert.match(sql, /eleve voit ses fichiers audio[\s\S]*bucket_id = 'course-audio' AND \(storage\.foldername\(name\)\)\[1\] = \(SELECT auth\.uid\(\)\)::text/);
  assert.match(sql, /eleve depose ses fichiers audio/);
  assert.match(sql, /eleve supprime ses fichiers audio/);
  assert.match(app, /COURSE_AUDIO_BUCKET = 'course-audio'/);
  assert.match(app, /courseAudioPath\(userId, sessionId\)/);
  assert.ok(app.includes('${userId}/${sessionId}.mp3'), 'chemin audio par compte');
  assert.match(app, /async function ensureCourseAudio\(item, userId = signedInUser\?\.id\)/);
  assert.match(app, /fetchSpeechBuffer\(chunk, profile\.language, 'encouragement'\)/);
  assert.match(app, /storage\.from\(COURSE_AUDIO_BUCKET\)\.upload\(path, blob, \{ contentType: 'audio\/mpeg', upsert: true/);
  assert.match(app, /\.upsert\(row, \{ onConflict: 'session_id' \}\)/);
  assert.match(app, /createSignedUrl\(info\.storage_path, 3600\)/);
  assert.match(app, /playAudioBlob\(blob\)/);
  assert.match(app, /async function generateFinishedCourseAudio\(item, userId = signedInUser\?\.id\)/);
  assert.match(app, /generateFinishedCourseAudio\(finishedItem, userId\)/);
  assert.match(app, /item\.session_status !== 'completed'/);
  assert.match(app, /Audio enregistré/);
  assert.match(app, /storage\.from\(COURSE_AUDIO_BUCKET\)\.remove\(\[audioPath\]\)/);
  assert.doesNotMatch(app, /courseListen[\s\S]{0,200}id="courseListen"[^>]*onclick[^>]*speak\(courseListenText/);
});

test('règle crédit : 1 crédit = 1 cours complet document/photo + 3 questions offertes additionnables ; les questions libres ne sont jamais stockées dans Mes cours', () => {
  // Base : +3 questions à l'expérience gratuite et à chaque cours payé (start_course),
  // et +3 par crédit ACHETÉ (confirm_course_purchase), toujours additionnées au solde.
  assert.equal((sql.match(/direct_questions_remaining = direct_questions_remaining \+ 3/g) || []).length, 2, 'start_course offre +3 (gratuit et payant)');
  assert.doesNotMatch(sql, /direct_questions_remaining \+ 5/);
  assert.doesNotMatch(sql, /direct-pack-/);
  assert.doesNotMatch(sql, /direct_questions_remaining = [35], updated_at/);
  assert.match(sql, /direct_questions_remaining = direct_questions_remaining \+ \(v_order\.courses_count \* 3\)/);
  assert.match(sql, /'direct_questions_added', v_order\.courses_count \* 3/);
  assert.match(sql, /Les questions libres consomment UNIQUEMENT le compteur offert avec les credits\./);
  assert.match(sql, /direct_questions_not_stored/);
  // Interface : prix, compteurs affichés et messages alignés sur 3 par crédit.
  assert.match(html, /300 FCFA le crédit/);
  assert.match(html, /1 cours complet \(document\/photo\) <strong>plus 3 questions libres offertes<\/strong>/);
  assert.match(html, /<strong id="creditCounter">/);
  assert.match(html, /<strong id="directCounter">/);
  assert.match(html, /<p id="directBalance"/);
  assert.match(app, /direct_questions_remaining,free_experience_used/);
  assert.match(app, /Questions libres restantes :/);
  assert.match(app, /chaque crédit \(300 FCFA\) offre 1 cours complet \+ 3 questions libres, additionnées à ton solde/);
  assert.match(app, /\(3 par crédit acheté, additionnées à ton solde\)/);
  assert.match(css, /\.wallet-counters\{display:grid;grid-template-columns:1fr 1fr/);
  // Mes cours : seuls les cours PDF/photo/document sont conservés.
  assert.match(app, /function isStoredCourse\(item\)/);
  assert.match(app, /myCourses\.filter\(item => isStoredCourse\(item\)/);
  assert.doesNotMatch(app, /Un crédit = 1 cours complet ou 5 questions/);
});

test('accueil vocal : la salutation est prononcée après la connexion, une seule fois par compte', () => {
  assert.match(app, /let welcomedUserId = null;/);
  assert.match(app, /welcomedUserId !== user\.id/);
  assert.match(app, /welcomedUserId = user\.id;/);
  assert.match(app, /voiceAgent\.unlockAudio\(\);\s*say\(agreedWelcome\(currentProfile\(\)\), 'encouragement'\);/);
  assert.match(app, /openCourseId = null; welcomedUserId = null;/);
});

test('questions directes : réponse confinée à sa vue, champ large et micro en bas à droite', () => {
  assert.doesNotMatch(html, /id="directQuestion"/);
  assert.match(html, /<textarea id="directFollowup" rows="4"/);
  assert.match(html, /id="directFollowupVoice"[^>]*question-mic/);
  assert.match(css, /\.question-mic\{position:absolute;right:8px;bottom:8px/);
  assert.doesNotMatch(css, /\.question-input-row/);
  assert.match(css, /\.direct-compose-row textarea\{width:100%;min-height:104px/);
  // Le texte parlé (#cap) défile mot à mot, en couleurs bordeaux et doré,
  // au tempo de la voix — mais UNIQUEMENT dans la fenêtre active : le
  // bandeau est relogé dans la carte courante et vidé à chaque navigation,
  // donc il n'apparaît jamais sur Accueil, Mes cours, Progression ou Profil.
  // Le fil écrit (#directThread) est MASQUÉ : pendant la dictée, seul le
  // texte défilant est visible. Les questions et réponses restent en
  // mémoire (directTurns) pour le bouton PDF, sans surcharger la page.
  assert.doesNotMatch(app, /const inQuiz =/);
  assert.doesNotMatch(app, /const onHome =/);
  assert.match(app, /function showSpokenText\(text, emotion = 'neutre', \{ syncToSpeech = false \} = \{\}\)/);
  assert.match(app, /if \(cap\.parentElement !== host\) host\.prepend\(cap\);/);
  assert.match(app, /cap\.textContent = '';/);
  assert.match(app, /String\(text\)\.replace\(\/\\s\+\/g, ' '\)\.trim\(\)\.split\(' '\)/);
  assert.match(app, /element\.style\.animationDelay = `\$\{index \* delay\}ms`;/);
  assert.match(app, /400 \/ speed/);
  // Le défilement attend le vrai départ du son ; filet de sécurité à 4 s
  // si aucun son ne démarre (voix coupée ou échec réseau).
  assert.match(app, /setTimeout\(startNow, 4000\);/);
  assert.match(app, /speechView = target;\s*voiceAgent\.clearAudio\(\);\s*clearSpokenText\(\);/);
  assert.match(app, /function clearSpokenText\(\)/);
  assert.match(css, /\.view #cap\{[^}]*border-radius:16px/);
  assert.match(css, /#cap span,#cap b\{display:inline-block;margin-right:\.28em;animation:cap-word-in/);
  assert.match(css, /@keyframes cap-word-in/);
  // Couleur du texte parlé : doré uniquement, jamais le vert « happy ».
  assert.match(css, /#cap b\{color:var\(--gold\)\}/);
  assert.doesNotMatch(css, /#app\.happy #cap b\{color:var\(--success\)\}/);
  assert.doesNotMatch(css, /#cap b\{[^}]*var\(--success\)/);
  // Fil écrit masqué mais tours toujours enregistrés : le PDF contient
  // donc bien toute la série, et les précisions gardent leur contexte.
  assert.match(html, /<div id="directThread"[^>]*hidden><\/div>/);
  assert.match(app, /directTurns\.push\(turn\); renderDirectTurn\(turn\);/);
  assert.match(app, /const lastTurn = clarification && directTurns\.length \? directTurns\[directTurns\.length - 1\] : null;/);
  // Bouton PDF de la carte questions : visible dès la première réponse,
  // il télécharge toute la série questions-réponses dans le style maison.
  // C'est lui qui remplace le fil écrit masqué : tout y sera.
  assert.match(html, /<button id="directPdf"[^>]*hidden>Télécharger mes questions et réponses \(PDF\)<\/button>/);
  assert.match(app, /function downloadDirectPdf\(\)/);
  assert.match(app, /function updateDirectPdfButton\(\)/);
  assert.match(app, /\$\('directPdf'\)\.onclick = \(\) => downloadDirectPdf\(\);/);
  assert.match(app, /tata-prof-mes-questions-/);
  assert.match(app, /const turns = directTurns\.filter\(turn => turn\.question\?\.trim\(\) && turn\.answer\?\.trim\(\)\);/);
  assert.match(app, /turns\.forEach\(\(turn, index\) => \{[\s\S]*?wrap\(turn\.answer, 11\);/);
  // Mobile : la 3e carte « Poser une question » est cliquable et simple
  // (icône, titre, description, action) — plus aucun champ sur l'accueil.
  assert.doesNotMatch(css, /\.topic-card \.question-input-row/);
  assert.doesNotMatch(css, /\.topic-card \.card-action\{grid-column:1\/-1/);
});

test('voix posée : repli navigateur découpé en phrases avec pauses, débit ralenti', () => {
  assert.ok(app.includes('split(/(?<=[.!?…])'), 'découpage du texte en phrases dans speakWithBrowser');
  assert.ok(app.includes('.filter(Boolean).slice(0, 24)'), 'phrases prononcées une par une avec des pauses');
  assert.match(app, /neutre: \{ pitch: 1, rate: 0\.85 \}/);
  assert.match(app, /encouragement: \{ pitch: 1\.05, rate: 0\.85 \}/);
  // Repli aligné sur Deepgram : palier lent (surprise 0.95, colere 1.0).
  assert.match(app, /surprise: \{ pitch: 1\.25, rate: 0\.95 \}/);
  assert.match(app, /colere: \{ pitch: 0\.9, rate: 1\.0 \}/);
});

test('réponse orale garantie : la réponse directe est toujours prononcée, même si Deepgram échoue', () => {
  // Le contexte audio est attendu en état « running » (sinon, sur mobile, le son est muet).
  assert.match(app, /async ensureAudioRunning\(\)/);
  assert.match(app, /if \(this\.audio\.state !== 'running'\) await this\.audio\.resume\(\);/);
  // Si le contexte reste muet, le même audio est lu via un élément média.
  assert.match(app, /await this\.playAudioBlob\(new Blob\(\[buffer\], \{ type: 'audio\/mpeg' \}\)\);/);
  // Si Deepgram échoue, la voix du navigateur prend le relais au lieu du silence.
  assert.match(app, /deepgram_tts_failed[\s\S]{0,300}this\.speakWithBrowser\(chunks\.slice\(index\)\.join\(' '\), profile\.language, voiceEmotion\);/);
  // La question directe prononce bien sa réponse avec l'émotion renvoyée par l'IA.
  assert.match(app, /say\(result\.answer, VOICE_EMOTIONS\.includes\(result\.emotion\) \? result\.emotion : 'encouragement'\);/);
});

test('carte photo : le 1er bouton ouvre directement la caméra du téléphone, le 2e garde la galerie', () => {
  // Demande de l'utilisateur : simple et direct. Un clic sur « Ouvrir
  // l'appareil photo » doit ouvrir la caméra native du téléphone connecté
  // (pour photographier un cahier ou un document physique), sans fenêtre
  // intermédiaire dans l'application. C'est l'input #camera en capture
  // « environment » (et SANS « multiple ») qui déclenche la caméra native
  // sur mobile ; la version précédente (fenêtre getUserMedia intégrée)
  // ne s'ouvrait pas directement chez l'utilisateur, elle est retirée.
  assert.match(html, /<button id="cameraButton"[^>]*><span id="cameraLabel">Ouvrir l’appareil photo<\/span>/);
  assert.match(html, /<button id="galleryButton"[^>]*>Choisir dans la galerie/);
  assert.match(html, /<input id="camera" type="file" accept="image\/\*" capture="environment" hidden>/);
  assert.match(html, /<input id="gallery" type="file" accept="image\/\*" multiple hidden>/);
  // Aucune fenêtre caméra intégrée ne doit subsister.
  assert.doesNotMatch(html, /id="cameraView"|id="cameraVideo"|id="cameraCapture"|id="cameraDone"|id="cameraCancel"/);
  assert.doesNotMatch(app, /function closeCamera|function captureCameraPhoto|function openCamera\(\)/);
  assert.doesNotMatch(app, /getUserMedia\(\{ video:/);
  assert.doesNotMatch(css, /\.camera-view|\.camera-actions/);
  // Le 1er bouton appelle immédiatement l'input capture (caméra native),
  // sauf si la limite de pages est déjà atteinte.
  assert.match(app, /\$\('cameraButton'\)\.onclick = \(\) => openPhoneCamera\(\);/);
  assert.match(app, /function openPhoneCamera\(\) \{[\s\S]*?if \(files\.filter\(isPhoto\)\.length >= MAX_PHOTOS\) \{[\s\S]*?\$\('camera'\)\.click\(\);\s*\}/);
  assert.match(app, /\$\('camera'\)\.onchange = addPhotos;/);
  // Le 2e bouton reste le sélecteur de galerie multiple, inchangé.
  assert.match(app, /\$\('galleryButton'\)\.onclick = \(\) => \$\('gallery'\)\.click\(\);/);
  assert.match(app, /\$\('gallery'\)\.onchange = addPhotos;/);
});

test('deux langues seulement : français par défaut et arabe, voix arabe explicite', () => {
  // Le profil ne propose plus que Français et العربية (anglais/wolof supprimés).
  assert.match(html, /<select id="profileLanguage"><option value="Français" selected>Français<\/option><option value="العربية">العربية<\/option><\/select>/);
  assert.doesNotMatch(html, /value="English"|value="Wolof"/);
  assert.doesNotMatch(app, /English|Wolof|wo-SN|flux-hannah/);
  // Toute ancienne valeur retombe sur le français ; seule l'arabe est conservée.
  assert.match(app, /function profileLanguage\(value\) \{ return value === 'العربية' \|\| value === 'ar' \|\| value === 'Arabe' \? 'العربية' : 'Français'; \}/);
  assert.match(app, /\$\('profileLanguage'\)\.value = profileLanguage\(profile\.language\);/);
  // Deepgram Flux n'a pas de voix arabe : l'arabe passe par la voix arabe du navigateur.
  assert.match(app, /if \(profile\.language !== 'Français'\) return this\.speakWithBrowser\(text, profile\.language, voiceEmotion\);/);
  assert.match(app, /const arabicVoice = isArabic \? window\.speechSynthesis\.getVoices\(\)\.find\(v => \/\^ar\(\[-_\]\|\$\)\/i\.test\(v\.lang\)/);
  assert.match(app, /utterance\.lang = isArabic \? 'ar-SA' : 'fr-FR';/);
  assert.match(app, /if \(arabicVoice\) utterance\.voice = arabicVoice;/);
  assert.match(app, /Aucune voix arabe installée/);
});
