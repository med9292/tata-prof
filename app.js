const $ = id => document.getElementById(id);
const QUESTION_COUNT = 10;
let files = [], course = '', qs = [], i = 0, tries = 0, points = 0, weak = [], voice = true, level = '', sessionId = null, signedInUser = null, sessionMode = 'topic';
const PAGE_VIEWS = ['home', 'courses', 'progress', 'profile'];
const ALL_PAGES = [...PAGE_VIEWS, 'lesson', 'quiz', 'end', 'direct'];
const courseCache = new Map();
let lesson = null, tutorBusy = false;
let accountWallet = null, pendingStart = null, pendingOrderKey = null, sessionProfileSnapshot = {};
let directTurns = [], directRemaining = null;
let welcomedUserId = null;

function mood(value) { $('app').className = value; }
const VOICE_EMOTIONS = ['neutre', 'encouragement', 'fierte', 'surprise', 'colere'];
function validEmotion(value) { return VOICE_EMOTIONS.includes(value) ? value : 'neutre'; }
function expressionToEmotion(expression) {
  if (VOICE_EMOTIONS.includes(expression)) return expression;
  if (expression === 'happy') return 'fierte';
  if (expression === 'angry') return 'colere';
  return 'neutre';
}
function emotionMood(emotion) {
  return { fierte: 'happy', encouragement: 'happy', surprise: 'surprised', colere: 'angry' }[emotion] || '';
}
function setVoiceStatus(text, state = 'disconnected') {
  $('voiceStatus').textContent = text;
  $('voiceDot').className = `voice-indicator ${state}`;
}
// Fenêtre où Tata Prof parle en ce moment : accueil, leçon, quiz, fin de
// séance ou questions directes. Le texte défilant n'est écrit QUE dans le
// bandeau de cette fenêtre : il ne peut donc jamais apparaître sur les
// autres cartes (Accueil, Mes cours, Progression, Profil…).
function activeSpeechView() {
  for (const view of ['direct', 'lesson', 'quiz', 'end', 'home']) if (!$(view).hidden) return view;
  return 'home';
}
let speechView = 'home';
let spokenTextTimer = null;
// Tempo du défilement aligné sur la voix : Deepgram parle à 0,85-1,0 selon
// l'émotion (voir api/deepgram-speak.js) et le repli navigateur suit les
// mêmes débits. À ~150 mots/min à vitesse 1, il faut donc ~470 ms/mot à
// 0,85 : l'ancien 90 ms/mot finissait bien avant la fin de la dictée.
function speechWordDelay(emotion) {
  const speed = { neutre: 0.85, encouragement: 0.85, fierte: 0.9, surprise: 0.95, colere: 1 }[validEmotion(emotion)] || 0.85;
  return Math.round(400 / speed);
}
// Écrit le texte parlé dans le bandeau `#cap` de la fenêtre active, mot à
// mot, en couleurs bordeaux et doré (un mot doré sur quatre). Le bandeau
// est relogé dans la fenêtre active : chaque carte garde son propre texte.
// Le défilement ne démarre que lorsque la VOIX démarre réellement
// (callback onSpeechStart de DeepgramVoice) : avant, la génération du
// son prend quelques secondes sur le réseau, et le texte lancé tout de
// suite arrivait ~3 s après la parole. Après la fin de la parole, le
// texte reste affiché 20 secondes pour être relu, puis s'efface tout
// seul. Un nouveau message annule le minuteur précédent.
const SPOKEN_TEXT_HOLD_MS = 20000;
function showSpokenText(text, emotion = 'neutre', { syncToSpeech = false } = {}) {
  const cap = $('cap');
  const host = $(speechView);
  if (!cap || !host) return;
  if (cap.parentElement !== host) host.prepend(cap);
  cap.hidden = false;
  cap.textContent = '';
  const words = String(text).replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const delay = speechWordDelay(emotion);
  const renderWords = () => {
    cap.textContent = '';
    words.forEach((word, index) => {
      const element = document.createElement(index % 4 === 1 ? 'b' : 'span');
      element.textContent = `${word} `;
      element.style.animationDelay = `${index * delay}ms`;
      cap.append(element);
    });
  };
  const armClearTimer = () => {
    if (spokenTextTimer) { clearTimeout(spokenTextTimer); spokenTextTimer = null; }
    if (words.length) spokenTextTimer = setTimeout(() => clearSpokenText(), words.length * delay + SPOKEN_TEXT_HOLD_MS);
  };
  if (spokenTextTimer) { clearTimeout(spokenTextTimer); spokenTextTimer = null; }
  if (!syncToSpeech) { renderWords(); armClearTimer(); return; }
  // Mode synchronisé : les mots n'apparaissent qu'au premier son réel.
  // Filet de sécurité : si aucun son ne démarre (voix coupée, échec
  // réseau), le texte s'affiche quand même après 4 s pour ne pas rester
  // sans retour visuel, puis s'efface selon la même règle des 20 s.
  let started = false;
  const startNow = () => { if (started) return; started = true; renderWords(); armClearTimer(); };
  speechStartWaiters.add(startNow);
  setTimeout(startNow, 4000);
}
const speechStartWaiters = new Set();
function notifySpeechStarted() { for (const waiter of [...speechStartWaiters]) { speechStartWaiters.delete(waiter); waiter(); } }
function clearSpokenText() {
  if (spokenTextTimer) { clearTimeout(spokenTextTimer); spokenTextTimer = null; }
  const cap = $('cap');
  if (!cap) return;
  cap.textContent = '';
  cap.hidden = true;
}
function say(text, expression = '') {
  if (!signedInUser) {
    const feedback = $('authFeedback');
    if (feedback) { feedback.textContent = String(text); feedback.hidden = false; }
    return;
  }
  const emotion = expressionToEmotion(expression);
  mood(emotionMood(emotion) || expression);
  // Le texte défilant se place dans la fenêtre active (accueil, leçon,
  // quiz, fin, questions directes) et suit le tempo de la voix. Sur la
  // carte questions, ce défilement est le SEUL texte visible : le fil
  // écrit (#directThread) reste masqué, les échanges ne sont affichés
  // qu'en document via le bouton PDF. Le défilement est synchronisé sur
  // le vrai départ du son (syncToSpeech) et reste 20 s après la parole.
  speechView = activeSpeechView();
  showSpokenText(text, emotion, { syncToSpeech: true });
  if (voice) voiceAgent.speak(text, emotion).catch(error => {
    console.error('voice_speech_failed', String(error?.message || error));
    setVoiceStatus('Connexion vocale nécessaire', 'error');
  });
}
function fail(error) {
  const code = error?.code;
  if (code === 'quota') return say('Tu as atteint la limite quotidienne de révisions. Réessaie demain.');
  if (code === 'auth') return say('Ta session a expiré. Reconnecte-toi.');
  if (code === 'ai_not_configured') return say('Aucun fournisseur IA n’est configuré sur le serveur. Préviens l’équipe Tata Prof.');
  if (code === 'ai_providers_failed') return say('Groq ne répond pas et Gemini n’a pas pu prendre le relais. Réessaie dans quelques instants.');
  if (code === 'groq_not_configured') return say('Le service Groq n’est pas encore configuré côté serveur.');
  if (code === 'groq_credentials') return say('La configuration Groq est refusée. Vérifie la clé API côté serveur.');
  if (code === 'groq_rate_limit') return say('Groq est temporairement limité. Réessaie dans quelques instants.');
  if (code === 'groq_vision_model') return say('Le modèle Groq pour les images n’est pas disponible. Vérifie GROQ_VISION_MODEL et son accès.');
  say('Ça n’a pas marché. Vérifie ta connexion et réessaie.');
}

const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const authHeader = session => session ? { Authorization: `Bearer ${session.access_token}` } : {};
// Deux langues uniquement dans le profil : français (par défaut) et arabe.
// Toute ancienne valeur (anglais, wolof…) retombe sur le français.
function profileLanguage(value) { return value === 'العربية' || value === 'ar' || value === 'Arabe' ? 'العربية' : 'Français'; }
function currentProfile() {
  return {
    display_name: $('profileName').value.trim(),
    gender: ['homme', 'femme'].includes($('profileGender')?.value) ? $('profileGender').value : '',
    language: profileLanguage($('profileLanguage').value),
    country: $('profileCountry').value.trim() || 'Sénégal',
    level: $('profileLevel').value || 'Lycée',
    class_name: $('profileClass').value.trim(),
    track: $('profileTrack').value.trim()
  };
}
async function saveRequiredProfile(userId) {
  const profile = currentProfile();
  const missing = [
    ['display_name', 'prénom'], ['level', 'niveau'],
    ['class_name', 'classe ou année'], ['track', 'filière ou spécialité']
  ].filter(([key]) => !profile[key]);
  if (missing.length) {
    $('profileStatus').textContent = `Complète ton profil (${missing.map(([, label]) => label).join(', ')}) avant de commencer.`;
    showView('profile');
    return null;
  }
  $('profileStatus').textContent = 'Vérification et enregistrement du profil…';
  try {
    const { error } = await db.from('profiles').upsert({ user_id: userId, ...profile, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
    if (error) throw error;
    if (signedInUser?.id !== userId) return null;
    try { localStorage.setItem(profileStorageKey(userId), JSON.stringify(profile)); }
    catch (storageError) { console.warn('profile_cache_unavailable', String(storageError?.message || storageError)); }
    applyProfile(profile);
    $('profileStatus').textContent = 'Profil synchronisé avec ton compte.';
    return profile;
  } catch (error) {
    if (signedInUser?.id === userId) {
      $('profileStatus').textContent = 'Impossible d’enregistrer le profil. Réessaie avant de commencer ta révision.';
      showView('profile');
    }
    console.error('profile_sync_failed', String(error?.message || error));
    return null;
  }
}
const AI_RETRIES = 3;
async function waitForAi(seconds) {
  const status = [$('readStatus'), $('tutorStatus')], before = status.map(element => element.textContent);
  const notice = 'Tata Prof est très demandée. Elle reprend toute seule dans quelques instants…';
  status.forEach(element => { element.textContent = notice; });
  await new Promise(resolve => setTimeout(resolve, (seconds + 1) * 1000));
  status.forEach((element, index) => { if (element.textContent === notice) element.textContent = before[index]; });
}
async function ai(body) {
  const { data } = await db.auth.getSession();
  const profile = body.profile || currentProfile();
  const requestBody = { ...body, profile, session_id: body.session_id || sessionId };
  const userId = data.session?.user?.id;
  for (let attempt = 1; ; attempt++) {
    const response = await fetch('/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...authHeader(data.session) },
      body: JSON.stringify(requestBody)
    });
    const result = await response.json().catch(() => ({}));
    if (response.ok) return result.text;
    if (!result.retry_after || attempt > AI_RETRIES) throw { code: result.error || 'ia' };
    await waitForAi(result.retry_after);
    if (signedInUser?.id !== userId) throw { code: 'auth' };
  }
}
async function remember(userText, assistantText) {
  if (!sessionId) return;
  const { data } = await db.auth.getSession();
  if (!data.session) return;
  await fetch('/api/ai', {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader(data.session) },
    body: JSON.stringify({ action: 'remember', session_id: sessionId, user_text: userText, assistant_text: assistantText })
  });
}
const parse = text => {
  const start = text.search(/[\[{]/), end = Math.max(text.lastIndexOf(']'), text.lastIndexOf('}'));
  if (start < 0 || end < start) throw new Error('invalid_json');
  return JSON.parse(text.slice(start, end + 1));
};
function profileStorageKey(userId = signedInUser?.id) { return userId ? `tata-prof-profile:${userId}` : ''; }
function agreedWelcome(profile = {}) {
  const name = String(profile.display_name || '').trim();
  const ready = profile.gender === 'femme' ? 'prête' : 'prêt';
  return name ? `Bonjour ${name}, ${ready} pour ta séance de révision ?` : `Bonjour ! ${ready.charAt(0).toUpperCase()}${ready.slice(1)} pour ta séance de révision ?`;
}
function applyProfile(profile = {}) {
  $('profileName').value = profile.display_name || '';
  if ($('profileGender')) $('profileGender').value = ['homme', 'femme'].includes(profile.gender) ? profile.gender : '';
  $('profileLanguage').value = profileLanguage(profile.language);
  $('profileCountry').value = profile.country || 'Sénégal';
  $('profileLevel').value = profile.level || 'Lycée';
  $('profileClass').value = profile.class_name || '';
  $('profileTrack').value = profile.track || '';
}
async function loadProfile(userId) {
  if (!signedInUser || signedInUser.id !== userId) return;
  let profile = {};
  try { profile = JSON.parse(localStorage.getItem(profileStorageKey(userId)) || '{}'); }
  catch (error) { console.warn('profile_storage_unavailable', String(error?.message || error)); }
  if (signedInUser?.id !== userId) return;
  applyProfile(profile);
  const { data, error } = await db.from('profiles').select('display_name,gender,language,country,curriculum,level,class_name,track,voice_preferences').eq('user_id', userId).maybeSingle();
  if (signedInUser?.id !== userId || error || !data) return;
  profile = { ...profile, ...data };
  applyProfile(profile);
  try { localStorage.setItem(profileStorageKey(userId), JSON.stringify(profile)); }
  catch (storageError) { console.warn('profile_cache_unavailable', String(storageError?.message || storageError)); }
}
function formatMoney(value) { return `${new Intl.NumberFormat('fr-FR').format(Number(value) || 0)} FCFA`; }
function formatDate(value) {
  try { return value ? new Date(value).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }) : 'Date inconnue'; }
  catch { return 'Date inconnue'; }
}
function renderWallet(wallet) {
  accountWallet = wallet;
  $('creditBalance').textContent = wallet ? String(wallet.credits_balance ?? 0) : '—';
  $('freeTrialStatus').textContent = wallet?.free_experience_used ? 'Ton expérience gratuite a déjà été utilisée.' : 'Ta première séance complète est offerte, avec 3 questions libres offertes.';
  const directBalance = $('directBalance');
  if (directBalance) directBalance.textContent = wallet ? `Questions libres restantes : ${Number(wallet.direct_questions_remaining) || 0} — chaque crédit (300 FCFA) offre 1 cours complet + 3 questions libres, additionnées à ton solde.` : '';
  const creditCounter = $('creditCounter'), directCounter = $('directCounter');
  if (creditCounter) creditCounter.textContent = wallet ? String(Number(wallet.credits_balance) || 0) : '—';
  if (directCounter) directCounter.textContent = wallet ? String(Number(wallet.direct_questions_remaining) || 0) : '—';
}
function renderHistory(container, rows, emptyText, titleFor, detailFor, moreButton) {
  container.replaceChildren();
  if (moreButton) { moreButton.hidden = true; moreButton.setAttribute('aria-expanded', 'false'); moreButton.textContent = 'Voir plus'; }
  if (!rows?.length) {
    const empty = document.createElement('p'); empty.className = 'empty-state'; empty.textContent = emptyText; container.append(empty); return;
  }
  // Un seul élément visible au départ : les autres restent masqués derrière
  // le petit bouton « Voir plus » placé en bas de la carte d’historique.
  rows.forEach((row, index) => {
    const card = document.createElement('article'); card.className = 'data-card';
    if (index > 0) card.hidden = true;
    const title = document.createElement('h3'); title.textContent = titleFor(row);
    const detail = document.createElement('p'); detail.textContent = detailFor(row);
    const date = document.createElement('p'); date.textContent = formatDate(row.created_at);
    card.append(title, detail, date); container.append(card);
  });
  if (moreButton && rows.length > 1) {
    moreButton.hidden = false;
    moreButton.onclick = () => {
      const expanded = moreButton.getAttribute('aria-expanded') === 'true';
      [...container.children].forEach((card, index) => { if (index > 0) card.hidden = expanded; });
      moreButton.setAttribute('aria-expanded', String(!expanded));
      moreButton.textContent = expanded ? 'Voir plus' : 'Voir moins';
    };
  }
}
async function loadAccountData() {
  if (!signedInUser) return;
  const userId = signedInUser.id;
  const [walletResult, ordersResult, ledgerResult] = await Promise.all([
    db.from('course_wallets').select('credits_balance,direct_questions_remaining,free_experience_used,updated_at').eq('user_id', userId).maybeSingle(),
    db.from('course_orders').select('id,courses_count,amount_fcfa,status,created_at,paid_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(20),
    db.from('course_ledger').select('delta,entry_type,created_at,metadata').eq('user_id', userId).order('created_at', { ascending: false }).limit(30)
  ]);
  if (signedInUser?.id !== userId) return;
  if (walletResult.error) $('walletStatus').textContent = 'Impossible de charger le solde pour le moment.';
  else { renderWallet(walletResult.data || { credits_balance: 0, free_experience_used: false }); $('walletStatus').textContent = ''; }
  const orderStates = { pending: 'En attente de paiement', paid: 'Paiement confirmé', failed: 'Échec du paiement', cancelled: 'Commande annulée', refunded: 'Remboursée' };
  renderHistory($('purchaseHistory'), ordersResult.error ? [] : ordersResult.data, ordersResult.error ? 'Impossible de charger les achats pour le moment.' : 'Aucun achat pour le moment.', row => `${row.courses_count} crédit(s) · ${formatMoney(row.amount_fcfa)}`, row => orderStates[row.status] || row.status, $('purchaseHistoryMore'));
  const ledgerLabels = { free_experience: 'Première expérience gratuite', course_consumption: 'Cours lancé', purchase: 'Crédits achetés', refund: 'Remboursement', adjustment: 'Ajustement du solde' };
  renderHistory($('creditHistory'), ledgerResult.error ? [] : ledgerResult.data, ledgerResult.error ? 'Impossible de charger l’historique pour le moment.' : 'Aucun mouvement de crédits pour le moment.', row => ledgerLabels[row.entry_type] || 'Mouvement de crédits', row => row.delta > 0 ? `+${row.delta} crédit(s)` : row.delta < 0 ? `${row.delta} crédit` : '0 crédit · séance gratuite', $('creditHistoryMore'));
}
function updateOrderTotal() {
  const quantity = Number($('courseQuantity').value);
  $('orderTotal').textContent = Number.isInteger(quantity) && quantity >= 1 && quantity <= 100 ? `Montant total : ${formatMoney(quantity * 300)}` : 'Choisis une quantité entre 1 et 100.';
}
function makeIdempotencyKey(prefix) { return `${prefix}:${globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`}`; }
async function prepareCourseOrder() {
  const userId = signedInUser?.id;
  if (!userId) return;
  const quantity = Number($('courseQuantity').value);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) { $('orderStatus').textContent = 'Choisis une quantité valide, entre 1 et 100 crédits.'; return; }
  $('prepareOrder').disabled = true;
  try {
    pendingOrderKey ||= makeIdempotencyKey('order');
    const { data, error } = await db.rpc('create_course_order', { p_courses_count: quantity, p_idempotency_key: pendingOrderKey });
    if (error) throw error;
    if (signedInUser?.id !== userId) return;
    pendingOrderId = data.order_id || null;
    const payButton = $('payOrder');
    if (payButton) payButton.hidden = data.status === 'paid';
    $('orderStatus').textContent = data.status === 'paid'
      ? `Commande de ${data.courses_count} crédit(s) déjà payée : tes crédits ont été ajoutés automatiquement.`
      : `Commande de ${data.courses_count} crédit(s) créée pour ${formatMoney(data.amount_fcfa)}. Clique sur « Payer avec PayDunya » : tes crédits seront ajoutés automatiquement dès la confirmation du paiement.`;
    await loadAccountData();
  } catch (error) {
    if (signedInUser?.id !== userId) return;
    $('orderStatus').textContent = 'Impossible de préparer la commande. Réessaie avec une connexion stable.';
    console.error('course_order_failed', String(error?.message || error));
  } finally { $('prepareOrder').disabled = false; }
}
let pendingOrderId = null;
async function payCourseOrder() {
  const userId = signedInUser?.id;
  if (!userId || !pendingOrderId) return;
  const payButton = $('payOrder');
  if (payButton) payButton.disabled = true;
  try {
    const { data } = await db.auth.getSession();
    const token = data?.session?.access_token;
    if (!token) throw new Error('auth');
    const response = await fetch('/api/paydunya-checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ order_id: pendingOrderId })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.redirect_url) throw new Error(payload.error || 'paydunya_unavailable');
    if (signedInUser?.id !== userId) return;
    $('orderStatus').textContent = 'Redirection vers le paiement sécurisé PayDunya…';
    window.location.href = payload.redirect_url;
  } catch (error) {
    if (signedInUser?.id !== userId) return;
    $('orderStatus').textContent = error?.message === 'paydunya_not_configured'
      ? 'Le paiement n’est pas encore activé. Réessaie plus tard ou contacte Tata Prof.'
      : 'Impossible d’ouvrir le paiement pour le moment. Réessaie dans quelques instants.';
    console.error('paydunya_checkout_failed', String(error?.message || error));
    if (payButton) payButton.disabled = false;
  }
}
async function handlePaymentReturn() {
  const params = new URLSearchParams(window.location.search);
  const outcome = params.get('paiement');
  if (outcome !== 'retour' && outcome !== 'annule') return;
  params.delete('paiement'); params.delete('commande');
  const clean = `${window.location.pathname}${params.toString() ? `?${params}` : ''}${window.location.hash}`;
  window.history.replaceState({}, '', clean);
  if (outcome === 'annule') {
    if ($('orderStatus')) $('orderStatus').textContent = 'Paiement annulé : aucun crédit n’a été débité. Tu peux réessayer quand tu veux.';
    return;
  }
  // Retour de la page PayDunya : le crédit est déjà (ou sera bientôt)
  // appliqué par le callback IPN vérifié. On rafraîchit le solde affiché.
  if ($('orderStatus')) $('orderStatus').textContent = 'Paiement reçu, vérification en cours… Tes crédits apparaîtront automatiquement dans quelques instants.';
  await loadAccountData();
  setTimeout(() => loadAccountData(), 4000);
}
function showInsufficientCredits() {
  $('orderStatus').textContent = 'Ton expérience gratuite est utilisée et ton solde est à zéro. Prépare une commande; les crédits ne seront ajoutés qu’après confirmation du paiement.';
  showView('profile');
  say('Tu as terminé ton expérience gratuite. Consulte ton solde et prépare une commande pour continuer.');
}
async function startCourseAccess(id) {
  const userId = signedInUser?.id;
  if (!userId) return false;
  const { data, error } = await db.rpc('start_course', { p_session_id: id, p_idempotency_key: `start:${id}` });
  if (error) throw error;
  if (signedInUser?.id !== userId) return false;
  if (!data?.allowed) {
    if (data?.reason === 'insufficient_credits') { showInsufficientCredits(); return false; }
    say('Cette séance ne peut pas démarrer. Recharge la page et réessaie.');
    return false;
  }
  if (accountWallet) accountWallet = { ...accountWallet, credits_balance: data.credits_remaining };
  await loadAccountData();
  return signedInUser?.id === userId;
}
async function launchPendingStart() {
  if (!pendingStart) return false;
  const pending = pendingStart;
  const userId = pending.userId || signedInUser?.id;
  if (!userId || signedInUser?.id !== userId) return false;
  if (!await startCourseAccess(pending.id)) return false;
  if (signedInUser?.id !== userId) return false;
  sessionId = pending.id; course = pending.course; qs = pending.questions; level = pending.level; sessionMode = pending.sessionMode;
  sessionProfileSnapshot = pending.profile; i = pending.currentQuestion || 0; points = pending.scorePoints || 0; weak = [...(pending.weakTopics || [])];
  const { error } = await db.from('study_sessions').update({ session_status: 'active', updated_at: new Date().toISOString() }).eq('id', sessionId).eq('user_id', userId);
  if (signedInUser?.id !== userId) return false;
  if (error) console.warn('session_status_save_failed', error.message);
  lesson = pending.lesson || null;
  pendingStart = null;
  if (lesson) openLesson(); else { showView('quiz'); ask(); }
  return true;
}
async function prepareAndStartSession({ title, level: courseLevel, course: courseText, questions, mode, profile, lessonPlan = null, userId = signedInUser?.id }) {
  if (!userId || signedInUser?.id !== userId) return false;
  const sourceKind = mode === 'photo' ? 'photo' : (files.some(f => f.type === 'application/pdf') ? 'pdf' : (mode === 'topic' ? 'theme' : 'document'));
  const sourceLabel = files.length ? files.map(f => f.name || 'Document').join(', ').slice(0, 200) : '';
  const { data, error } = await db.from('study_sessions').insert({
    user_id: userId, title, level: courseLevel, course_text: courseText, session_mode: mode, profile_snapshot: profile,
    subject: String(profile?.track || '').trim(), source_kind: sourceKind, source_label: sourceLabel,
    question_count: questions.length, questions, current_question: 0, score_points: 0, weak_topics: [], session_status: 'preparing', ...(lessonPlan ? { lesson: lessonPlan } : {})
  }).select('id').single();
  if (error) throw error;
  if (signedInUser?.id !== userId) return false;
  pendingStart = { id: data.id, title, level: courseLevel, course: courseText, questions, sessionMode: mode, profile, userId, lesson: lessonPlan, currentQuestion: 0, scorePoints: 0, weakTopics: [] };
  sessionId = data.id;
  return launchPendingStart();
}
$('profileForm').addEventListener('submit', async event => {
  event.preventDefault();
  if (!signedInUser) return;
  const button = $('profileForm').querySelector('button[type="submit"]'); button.disabled = true;
  const userId = signedInUser.id;
  const profile = currentProfile();
  $('profileStatus').textContent = 'Enregistrement du profil…';
  try {
    try { localStorage.setItem(profileStorageKey(userId), JSON.stringify(profile)); }
    catch (storageError) { console.warn('profile_cache_unavailable', String(storageError?.message || storageError)); }
    const { error } = await db.from('profiles').upsert({ user_id: userId, ...profile, updated_at: new Date().toISOString() }, { onConflict: 'user_id' });
    if (error) throw error;
    if (signedInUser?.id !== userId) return;
    applyProfile(profile); $('profileStatus').textContent = 'Profil synchronisé avec ton compte.';
  } catch (error) {
    if (signedInUser?.id !== userId) return;
    $('profileStatus').textContent = 'Profil local enregistré, mais synchronisation impossible. Réessaie plus tard.';
    console.error('profile_sync_failed', String(error?.message || error));
  } finally { button.disabled = false; }
});
$('courseQuantity').addEventListener('input', () => { pendingOrderKey = null; updateOrderTotal(); });
$('prepareOrder').addEventListener('click', prepareCourseOrder);
if ($('payOrder')) $('payOrder').addEventListener('click', payCourseOrder);
updateOrderTotal();
handlePaymentReturn();

function setNavVisible(visible) { $('bottomNav').hidden = !visible; }
function showView(view) {
  if (!signedInUser) {
    $('app').dataset.authState = 'signed-out';
    $('login').hidden = false;
    for (const page of ALL_PAGES) $(page).hidden = true;
    setNavVisible(false);
    clearSpokenText();
    return false;
  }
  const target = ALL_PAGES.includes(view) ? view : 'home';
  for (const page of ALL_PAGES) $(page).hidden = page !== target;
  // Chaque carte garde son propre texte : en changeant de fenêtre, on
  // coupe la dictée en cours et on vide le bandeau défilant, pour qu'aucun
  // texte de la carte précédente n'apparaisse sur la nouvelle.
  speechView = target;
  voiceAgent.clearAudio();
  clearSpokenText();
  setNavVisible(!!signedInUser && PAGE_VIEWS.includes(target));
  document.querySelectorAll('.nav-item').forEach(button => {
    const active = button.dataset.view === target;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
  });
  if (target === 'courses') loadCourses();
  if (target === 'progress') loadProgress();
  if (target === 'profile') loadAccountData();
  return true;
}
document.querySelectorAll('.nav-item').forEach(button => button.addEventListener('click', () => showView(button.dataset.view)));

let myCourses = [], myCoursesSource = 'none', openCourseId = null;
function coursesStorageKey(userId = signedInUser?.id) { return userId ? `tata-prof-courses:${userId}` : ''; }
function readCachedCourses(userId = signedInUser?.id) {
  try { const raw = localStorage.getItem(coursesStorageKey(userId)); const parsed = raw ? JSON.parse(raw) : []; return Array.isArray(parsed) ? parsed : []; }
  catch (error) { console.warn('courses_cache_unavailable', String(error?.message || error)); return []; }
}
function cacheCourses(rows, userId = signedInUser?.id) {
  if (!userId) return;
  rows = (Array.isArray(rows) ? rows : []).filter(item => isStoredCourse(item));
  try {
    const safeRows = (Array.isArray(rows) ? rows : []).map(item => item?.audio_info ? { ...item, audio_info: { storage_path: item.audio_info.storage_path, emotion: item.audio_info.emotion, language: item.audio_info.language, char_count: item.audio_info.char_count, byte_size: item.audio_info.byte_size, updated_at: item.audio_info.updated_at } } : item);
    localStorage.setItem(coursesStorageKey(userId), JSON.stringify(safeRows));
  } catch (error) { console.warn('courses_cache_unavailable', String(error?.message || error)); }
}
function subjectOf(item) {
  const direct = String(item.subject || '').trim();
  if (direct) return direct;
  const snap = item.profile_snapshot || {};
  return String(snap.track || snap.filiere || '').trim() || 'Matière non précisée';
}
function scoreOf(item) {
  if (item.lesson) return item.session_status === 'completed' && item.final_score !== null && item.final_score !== undefined ? Number(item.final_score) : null;
  if (item.final_score !== null && item.final_score !== undefined) return Number(item.final_score);
  const total = Number(item.question_count) || (Array.isArray(item.questions) ? item.questions.length : 0);
  if (total > 0 && item.score_points !== null && item.score_points !== undefined) return Math.round(Number(item.score_points) / total * 100);
  return null;
}
function isValidated(item) { const sc = scoreOf(item); return sc === null ? null : sc >= 70; }
const DIRECT_SESSION_MODES = ['direct', 'topic'];
function isStoredCourse(item) {
  const mode = String(item?.session_mode || '').trim().toLowerCase();
  const kind = String(item?.source_kind || '').trim().toLowerCase();
  return !DIRECT_SESSION_MODES.includes(mode) && !DIRECT_SESSION_MODES.includes(kind) && kind !== 'theme';
}
function filteredCourses() {
  const query = String($('courseSearch')?.value || '').trim().toLowerCase();
  const subject = $('courseSubjectFilter')?.value || '';
  const sort = $('courseSort')?.value || 'newest';
  let rows = myCourses.filter(item => isStoredCourse(item) && (() => {
    const hay = `${item.title || ''} ${subjectOf(item)} ${item.level || ''} ${item.source_label || ''}`.toLowerCase();
    return (!query || hay.includes(query)) && (!subject || subjectOf(item) === subject);
  })());
  rows.sort((a, b) => {
    if (sort === 'oldest') return new Date(a.created_at || 0) - new Date(b.created_at || 0);
    if (sort === 'score') return (scoreOf(b) ?? -1) - (scoreOf(a) ?? -1);
    return new Date(b.created_at || 0) - new Date(a.created_at || 0);
  });
  return rows;
}
function restartLabel(item) {
  if (['active', 'preparing'].includes(item.session_status)) return 'Reprendre mon cours';
  if (!item.lesson) return 'Recommencer le quiz';
  return item.weak_topics?.length ? 'Revoir les notions faibles (sans crédit)' : 'Refaire l’évaluation (sans crédit)';
}
function renderCourses() {
  const list = $('coursesList'); if (!list) return;
  list.replaceChildren();
  const note = $('coursesOfflineNote');
  if (note) note.textContent = myCoursesSource === 'cache' && !navigator.onLine ? 'Hors ligne : affichage de ta bibliothèque enregistrée sur cet appareil.' : (myCoursesSource === 'cache' ? 'Bibliothèque affichée depuis cet appareil (connexion indisponible).' : '');
  const subjectFilter = $('courseSubjectFilter');
  if (subjectFilter) {
    const current = subjectFilter.value;
    const subjects = [...new Set(myCourses.map(subjectOf))].sort((a, b) => a.localeCompare(b, 'fr'));
    subjectFilter.replaceChildren();
    const all = document.createElement('option'); all.value = ''; all.textContent = 'Toutes les matières'; subjectFilter.append(all);
    subjects.forEach(sub => { const opt = document.createElement('option'); opt.value = sub; opt.textContent = sub; subjectFilter.append(opt); });
    if (subjects.includes(current)) subjectFilter.value = current;
  }
  if (!myCourses.length) {
    const empty = document.createElement('p'); empty.className = 'empty-state';
    empty.textContent = myCoursesSource === 'cache' ? 'Aucun cours enregistré sur cet appareil pour le moment.' : 'Tes séances enregistrées apparaîtront ici après ta première révision.';
    list.append(empty); return;
  }
  const rows = filteredCourses();
  if (!rows.length) {
    const empty = document.createElement('p'); empty.className = 'empty-state';
    empty.textContent = 'Aucun cours ne correspond à ta recherche ou à ce filtre.'; list.append(empty); return;
  }
  rows.forEach(item => {
    courseCache.set(item.id, item);
    const card = document.createElement('article'); card.className = 'course-card';
    const title = document.createElement('h3'); title.textContent = item.title || 'Révision';
    const meta = document.createElement('p'); meta.className = 'course-card-meta';
    meta.textContent = `${subjectOf(item)} · ${item.level || 'Niveau non précisé'} · ${item.created_at ? new Date(item.created_at).toLocaleDateString('fr-FR') : 'Date inconnue'}`;
    const badges = document.createElement('div'); badges.className = 'course-badges';
    const score = scoreOf(item), valid = isValidated(item);
    if (score !== null && !Number.isNaN(score)) {
      const badge = document.createElement('span'); badge.className = `course-badge ${valid ? 'validated' : 'improve'}`;
      badge.textContent = `${score} % · ${valid ? 'Validé' : 'À améliorer'}`; badges.append(badge);
    }
    if (item.session_status === 'active' || item.session_status === 'preparing') {
      const badge = document.createElement('span'); badge.className = 'course-badge'; badge.textContent = 'Séance en cours'; badges.append(badge);
    }
    if (courseHasStoredAudio(item)) {
      const badge = document.createElement('span'); badge.className = 'course-badge audio'; badge.textContent = 'Audio enregistré'; badges.append(badge);
    }
    if (item.source_label) {
      const badge = document.createElement('span'); badge.className = 'course-badge'; badge.textContent = item.source_label; badges.append(badge);
    }
    const actions = document.createElement('div'); actions.className = 'course-card-actions';
    const openBtn = document.createElement('button'); openBtn.type = 'button'; openBtn.textContent = 'Ouvrir le cours';
    openBtn.addEventListener('click', () => openCourse(item.id));
    const restartBtn = document.createElement('button'); restartBtn.type = 'button'; restartBtn.className = 'sec';
    restartBtn.textContent = restartLabel(item);
    restartBtn.addEventListener('click', () => restartCourse(item.id));
    actions.append(openBtn, restartBtn);
    card.append(title, meta, badges, actions); list.append(card);
  });
}
async function loadCourses() {
  const userId = signedInUser?.id;
  if (!userId) return;
  const list = $('coursesList'); if (!list) return;
  list.setAttribute('aria-busy', 'true');
  try {
    const { data, error } = await db.from('study_sessions')
      .select('id,title,level,subject,summary,source_label,source_kind,final_score,created_at,updated_at,session_status,session_mode,profile_snapshot,question_count,questions,score_points,weak_topics,course_text,lesson')
      .eq('user_id', userId).order('created_at', { ascending: false }).limit(100);
    if (signedInUser?.id !== userId) return;
    if (error || !Array.isArray(data)) throw error || new Error('courses_load_failed');
    const audioBySession = new Map();
    try {
      const { data: audios } = await db.from('course_audio').select('session_id,storage_path,emotion,language,char_count,byte_size,updated_at').eq('user_id', userId).limit(100);
      (Array.isArray(audios) ? audios : []).forEach(row => audioBySession.set(row.session_id, row));
    } catch (audioError) { console.warn('course_audio_list_failed', String(audioError?.message || audioError)); }
    myCourses = data.map(item => ({ ...item, audio_info: audioBySession.get(item.id) || null }));
    myCoursesSource = 'online'; cacheCourses(myCourses, userId);
  } catch (error) {
    if (signedInUser?.id !== userId) return;
    myCourses = readCachedCourses(userId); myCoursesSource = myCourses.length ? 'cache' : 'none';
    console.warn('courses_online_load_failed_cache_used', String(error?.message || error));
  } finally { list.removeAttribute('aria-busy'); }
  if (signedInUser?.id !== userId) return;
  renderCourses();
}
const COURSE_AUDIO_BUCKET = 'course-audio';
function courseAudioPath(userId, sessionId) { return `${userId}/${sessionId}.mp3`; }
function courseAudioInfo(item) {
  const info = item?.audio_info;
  return info && typeof info === 'object' ? info : null;
}
function courseHasStoredAudio(item) { return !!courseAudioInfo(item)?.storage_path; }
async function fetchCourseAudioText(item, userId = signedInUser?.id) {
  if (item?.id) {
    try {
      const { data } = await db.from('course_audio').select('audio_text').eq('session_id', item.id).eq('user_id', userId).maybeSingle();
      if (data?.audio_text) return data.audio_text;
    } catch (error) { console.warn('course_audio_text_unavailable', String(error?.message || error)); }
  }
  return courseListenText(item);
}
async function ensureCourseAudio(item, userId = signedInUser?.id) {
  const info = courseAudioInfo(item);
  const text = await fetchCourseAudioText(item, userId);
  const profile = currentProfile();
  const fresh = !!(info && info.storage_path && info.audio_text === text && info.language === profile.language);
  if (fresh) return info;
  const buffers = [];
  for (const chunk of speechChunks(text)) {
    const buffer = await voiceAgent.fetchSpeechBuffer(chunk, profile.language, 'encouragement');
    if (!buffer) throw new Error('voice_language_unsupported');
    buffers.push(buffer);
  }
  const path = courseAudioPath(userId, item.id);
  const blob = new Blob(buffers, { type: 'audio/mpeg' });
  const { error: uploadError } = await db.storage.from(COURSE_AUDIO_BUCKET).upload(path, blob, { contentType: 'audio/mpeg', upsert: true, cacheControl: '3600' });
  if (uploadError) throw uploadError;
  const row = { session_id: item.id, user_id: userId, storage_path: path, emotion: 'encouragement', language: profile.language, char_count: text.length, byte_size: blob.size, audio_text: text, updated_at: new Date().toISOString() };
  const { data, error } = await db.from('course_audio').upsert(row, { onConflict: 'session_id' }).select('storage_path,emotion,language,char_count,byte_size,updated_at').maybeSingle();
  if (error) throw error;
  const freshInfo = data || { storage_path: path, emotion: 'encouragement', language: profile.language, char_count: text.length, byte_size: blob.size };
  item.audio_info = freshInfo; courseCache.set(item.id, item);
  return freshInfo;
}
async function generateFinishedCourseAudio(item, userId = signedInUser?.id) {
  if (!item?.id || !userId || !navigator.onLine || !isStoredCourse(item)) return null;
  try { return await ensureCourseAudio(item, userId); }
  catch (error) { console.warn('course_audio_generation_failed', String(error?.message || error)); return null; }
}
function courseListenText(item) {
  if (item.lesson) return [item.lesson.overview, item.summary].filter(Boolean).join('\n\n').slice(0, 3000);
  const parts = [];
  if (item.summary) parts.push(`Synthèse. ${item.summary}`);
  if (item.course_text) parts.push(item.course_text);
  if (Array.isArray(item.weak_topics) && item.weak_topics.length) parts.push(`Notions à revoir : ${item.weak_topics.join('. ')}`);
  return parts.join('\n\n').slice(0, 3000) || 'Ce cours ne contient pas encore d’explication à réécouter.';
}
function openCourse(id) {
  const item = courseCache.get(id) || myCourses.find(x => x.id === id);
  if (!item) return;
  openCourseId = id;
  $('courseDetailTitle').textContent = item.title || 'Révision';
  const score = scoreOf(item), valid = isValidated(item);
  $('courseDetailMeta').textContent = [
    subjectOf(item), item.level || '', item.created_at ? new Date(item.created_at).toLocaleString('fr-FR') : '',
    item.source_label || '', score !== null && !Number.isNaN(score) ? `Score : ${score} % (${valid ? 'Validé' : 'À améliorer'})` : ''
  ].filter(Boolean).join(' · ');
  $('courseDetailStatus').textContent = navigator.onLine ? '' : 'Hors ligne : lecture et fiche PDF restent disponibles sur cet appareil.';
  const summary = $('courseSummary'); summary.replaceChildren();
  const sumP = document.createElement('p'); sumP.className = 'pre-wrap';
  sumP.textContent = item.summary || 'Aucune synthèse automatique n’est encore enregistrée pour ce cours. L’explication complète ci-dessous reste consultable.';
  summary.append(sumP);
  const body = $('courseBody'); body.replaceChildren();
  if (item.lesson) body.append(...lessonArchive(item.lesson).map(({ heading, text }) => textElement(heading ? 'h4' : 'p', text, 'pre-wrap')));
  const bodyP = textElement('p', item.course_text || 'Le texte de ce cours n’est pas disponible pour le moment.', 'pre-wrap');
  if (item.lesson) {
    const original = document.createElement('details');
    original.append(textElement('summary', 'Voir le texte lu dans ton document'), bodyP); body.append(original);
  } else body.append(bodyP);
  const qsBox = $('courseQuestions'); qsBox.replaceChildren();
  const questions = archivedQuestions(item);
  if (!questions.length) {
    const empty = document.createElement('p'); empty.className = 'empty-state'; empty.textContent = 'Aucune question enregistrée pour ce cours.'; qsBox.append(empty);
  } else {
    questions.forEach((q, index) => {
      const box = document.createElement('div'); box.className = 'course-qa';
      const qp = document.createElement('p'); qp.className = 'qa-q'; qp.textContent = `${index + 1}. ${q.q || 'Question'}`;
      const ap = document.createElement('p'); ap.className = 'qa-a'; ap.textContent = `Réponse attendue : ${q.a || '—'}`;
      box.append(qp, ap);
      if (q.last_answer) { const lp = document.createElement('p'); lp.className = 'qa-a'; lp.textContent = answerLine(q); box.append(lp); }
      (q.corrections || []).forEach(text => box.append(textElement('p', `Tata Prof : ${text}`, 'qa-a')));
      if (q.source) { const sp = document.createElement('p'); sp.className = 'qa-src'; sp.textContent = `Référence : ${q.source}`; box.append(sp); }
      qsBox.append(box);
    });
  }
  if (Array.isArray(item.weak_topics) && item.weak_topics.length) {
    const weak = document.createElement('p'); weak.className = 'pre-wrap'; weak.textContent = `Notions à revoir : ${item.weak_topics.join(' / ')}`; qsBox.append(weak);
  }
  $('courseRestart').textContent = restartLabel(item);
  const listenBtn = $('courseListen'), listenLabel = $('courseListenLabel');
  const finished = item.session_status === 'completed';
  if (listenBtn) listenBtn.disabled = !finished;
  if (listenLabel) listenLabel.textContent = !finished ? 'Audio après la fin de la séance' : (courseHasStoredAudio(item) ? 'Réécouter l’enregistrement' : (item.lesson ? 'Écouter la synthèse' : 'Écouter l’explication'));
  $('courseDetail').hidden = false;
  $('courseDetail').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function closeCourse() { openCourseId = null; $('courseDetail').hidden = true; voiceAgent.clearAudio(); }
function slugify(text) { return String(text || 'cours').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 60) || 'cours'; }
function textElement(tag, text, className = '') {
  const element = document.createElement(tag); element.textContent = text; if (className) element.className = className; return element;
}
function lessonArchive(plan) {
  return (plan.parts || []).flatMap(part => part.explanation ? [
    { heading: true, text: part.title }, { text: part.explanation },
    ...(part.turns || []).map(turn => ({ text: `${turn.question ? `Ta question : ${turn.question}\n` : 'Autre explication :\n'}${turn.answer}` }))
  ] : []);
}
function archivedQuestions(item) {
  const current = Array.isArray(item.questions) ? item.questions : [];
  return [...(item.lesson?.past || []), ...current].filter(q => !item.lesson || q.last_answer);
}
function answerLine(q) {
  const result = typeof q.correct !== 'boolean' ? '' : q.correct ? (q.tries ? ' — juste au 2e essai' : ' — juste au 1er essai') : ` — à revoir après ${q.tries} essai${q.tries > 1 ? 's' : ''}`;
  return `Ta réponse : ${q.last_answer}${result}`;
}
// Les polices intégrées de jsPDF ne connaissent pas ces symboles : sans
// conversion, les formules de la fiche seraient illisibles.
const PDF_SYMBOLS = { '≤': '<=', '≥': '>=', '≠': '!=', '≈': '~', '→': '->', '⇒': '=>', '←': '<-', '⇌': '<=>', '√': 'racine de ', '∞': 'infini', '−': '-', '∑': 'somme ', '∫': 'intégrale ', '∈': ' appartient à ', 'Δ': 'Delta ', '∆': 'Delta ', 'π': 'pi', 'λ': 'lambda', 'θ': 'thêta', 'α': 'alpha', 'β': 'bêta', 'γ': 'gamma', 'ω': 'oméga', 'Ω': 'ohm', 'ρ': 'rho', 'σ': 'sigma', 'μ': 'µ', 'ε': 'epsilon', 'φ': 'phi' };
function pdfText(text) {
  const digits = '₀₁₂₃₄₅₆₇₈₉', powers = '⁰¹²³⁴⁵⁶⁷⁸⁹';
  return String(text || '').replace(/[₀-₉]/g, c => digits.indexOf(c)).replace(/[⁻⁰⁴-⁹¹²³]+/g, run => /^[¹²³]$/.test(run) ? run : `^${[...run].map(c => c === '⁻' ? '-' : powers.indexOf(c)).join('')}`).replace(/[\u2000-\u200a\u202f\u205f]/g, ' ').replace(/[\u2010\u2011]/g, '-').replace(/./gu, c => PDF_SYMBOLS[c] ?? c)
    // Un seul caractère inconnu suffit à fausser la largeur de toute la ligne.
    .replace(/[^\n\x20-\x7e\u00a0-\u00ffŒœŠšŽžŸƒˆ˜–—‘’‚“”„†‡•…‰‹›€™\u0600-\u06ff]/gu, '');
}
function downloadCoursePdf(item) {
  const jsPDF = window.jspdf?.jsPDF;
  if (!jsPDF) { $('courseDetailStatus').textContent = 'La génération PDF nécessite la bibliothèque jsPDF, absente de cette page.'; return; }
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 48, width = doc.internal.pageSize.getWidth() - margin * 2;
  let y = margin;
  const wrap = (text, size, style = 'normal') => {
    doc.setFont('helvetica', style); doc.setFontSize(size);
    const lines = doc.splitTextToSize(pdfText(text), width);
    lines.forEach(line => {
      if (y > doc.internal.pageSize.getHeight() - margin) { doc.addPage(); y = margin; }
      doc.text(line, margin, y); y += size * 1.35;
    });
    y += 4;
  };
  doc.setFillColor(75, 23, 44); doc.rect(0, 0, doc.internal.pageSize.getWidth(), 64, 'F');
  doc.setTextColor(255, 250, 242); doc.setFont('helvetica', 'bold'); doc.setFontSize(20);
  doc.text('Tata Prof — Fiche de révision', margin, 40);
  doc.setTextColor(30, 30, 30); y = 96;
  wrap(item.title || 'Révision', 18, 'bold');
  const score = scoreOf(item), valid = isValidated(item);
  wrap([subjectOf(item), item.level || '', item.created_at ? new Date(item.created_at).toLocaleDateString('fr-FR') : '', item.source_label || '', score !== null && !Number.isNaN(score) ? `Score : ${score} % — ${valid ? 'Validé' : 'À améliorer'}` : ''].filter(Boolean).join(' · '), 11);
  if (item.summary) { wrap('Synthèse des notions importantes', 14, 'bold'); wrap(item.summary, 11); }
  if (item.lesson) {
    wrap('Explications de Tata Prof', 14, 'bold');
    lessonArchive(item.lesson).forEach(({ heading, text }) => wrap(text, heading ? 12 : 11, heading ? 'bold' : 'normal'));
  } else if (item.course_text) { wrap('Explications du cours', 14, 'bold'); wrap(item.course_text, 11); }
  const questions = archivedQuestions(item);
  if (questions.length) {
    wrap('Questions, réponses attendues et corrections', 14, 'bold');
    questions.forEach((q, index) => {
      wrap(`${index + 1}. ${q.q || 'Question'}`, 11, 'bold');
      wrap(`Réponse attendue : ${q.a || '—'}`, 11);
      if (q.last_answer) wrap(answerLine(q), 11);
      (q.corrections || []).forEach(text => wrap(`Tata Prof : ${text}`, 11));
      if (q.source) wrap(`Référence : ${q.source}`, 10);
    });
  }
  if (Array.isArray(item.weak_topics) && item.weak_topics.length) wrap(`Notions à revoir : ${item.weak_topics.join(' / ')}`, 11, 'bold');
  doc.save(`tata-prof-${slugify(item.title)}.pdf`);
}
async function deleteCourse(id) {
  const userId = signedInUser?.id;
  if (!userId) return;
  const item = courseCache.get(id) || myCourses.find(x => x.id === id);
  const label = item?.title || 'ce cours';
  if (!window.confirm(`Supprimer « ${label} » de ton espace personnel ? Cette action est définitive.`)) return;
  try {
    const audioPath = courseAudioInfo(item)?.storage_path || courseAudioPath(userId, id);
    const { error } = await db.from('study_sessions').delete().eq('id', id).eq('user_id', userId);
    if (error) throw error;
    db.storage.from(COURSE_AUDIO_BUCKET).remove([audioPath]).catch(() => {});
    if (signedInUser?.id !== userId) return;
    myCourses = myCourses.filter(x => x.id !== id); courseCache.delete(id);
    cacheCourses(myCourses, userId);
    if (openCourseId === id) closeCourse();
    renderCourses();
    $('coursesOfflineNote').textContent = 'Cours supprimé de ton espace personnel.';
  } catch (error) {
    console.error('course_delete_failed', String(error?.message || error));
    const note = $('coursesOfflineNote'); if (note) note.textContent = navigator.onLine ? 'Impossible de supprimer ce cours pour le moment.' : 'Hors ligne : la suppression nécessite une connexion. Le cours reste visible depuis le cache.';
  }
}
$('courseSearch')?.addEventListener('input', renderCourses);
$('courseSubjectFilter')?.addEventListener('change', renderCourses);
$('courseSort')?.addEventListener('change', renderCourses);
if ($('courseDetailClose')) $('courseDetailClose').onclick = closeCourse;
if ($('courseRestart')) $('courseRestart').onclick = () => { if (openCourseId) restartCourse(openCourseId); };
if ($('courseDelete')) $('courseDelete').onclick = () => { if (openCourseId) deleteCourse(openCourseId); };
if ($('courseDownloadPdf')) $('courseDownloadPdf').onclick = () => { const item = openCourseId ? (courseCache.get(openCourseId) || myCourses.find(x => x.id === openCourseId)) : null; if (item) downloadCoursePdf(item); };
if ($('courseListen')) $('courseListen').onclick = async () => {
  const item = openCourseId ? (courseCache.get(openCourseId) || myCourses.find(x => x.id === openCourseId)) : null;
  if (!item) return;
  const userId = signedInUser?.id;
  if (!userId) return;
  if (item.session_status !== 'completed') { $('courseDetailStatus').textContent = 'La réécoute concerne les cours terminés, dans « Mes cours ». Termine la séance pour enregistrer son audio.'; return; }
  const label = $('courseListenLabel'), btn = $('courseListen');
  const restore = () => { if (btn) btn.disabled = false; if (label) label.textContent = courseHasStoredAudio(item) ? 'Réécouter l’enregistrement' : (item.lesson ? 'Écouter la synthèse' : 'Écouter l’explication'); };
  if (!navigator.onLine) { $('courseDetailStatus').textContent = 'La réécoute vocale nécessite une connexion (fichier audio dans Supabase). Le texte et la fiche restent lisibles hors ligne.'; return; }
  try {
    if (btn) btn.disabled = true;
    if (label) label.textContent = 'Préparation de l’audio…';
    const info = await ensureCourseAudio(item, userId);
    if (signedInUser?.id !== userId) return;
    const { data: signed, error: signError } = await db.storage.from(COURSE_AUDIO_BUCKET).createSignedUrl(info.storage_path, 3600);
    if (signError || !signed?.signedUrl) throw signError || new Error('audio_url_unavailable');
    const response = await fetch(signed.signedUrl);
    if (!response.ok) throw new Error('audio_download_failed');
    const blob = await response.blob();
    if (label) label.textContent = 'Lecture en cours…';
    await voiceAgent.playAudioBlob(blob);
    $('courseDetailStatus').textContent = 'Audio enregistré dans Supabase et relu depuis ton espace « Mes cours » (aucune nouvelle génération).';
  } catch (error) {
    console.error('course_listen_failed', String(error?.message || error));
    $('courseDetailStatus').textContent = 'Impossible de lire l’enregistrement pour le moment. Vérifie ta connexion puis réessaie — le texte reste lisible.';
  } finally { restore(); }
};
window.addEventListener('offline', () => { if (!$('courses').hidden) renderCourses(); });
window.addEventListener('online', () => { if (!$('courses').hidden) loadCourses(); });
async function restartCourse(id) {
  const userId = signedInUser?.id;
  if (!userId) return;
  // Reprise d'une séance déjà commencée : ne jamais redire la salutation d'accueil.
  voiceAgent.clearAudio();
  const { data: item, error } = await db.from('study_sessions').select('id,title,level,subject,summary,source_label,source_kind,final_score,course_text,session_mode,profile_snapshot,question_count,questions,current_question,score_points,weak_topics,session_status,lesson').eq('id', id).eq('user_id', userId).single();
  if (signedInUser?.id !== userId) return;
  if (error || !item?.course_text) return say('Ce cours ne contient pas encore de texte à réviser.');
  $('coursesList').setAttribute('aria-busy', 'true');
  try {
    const storedQuestions = Array.isArray(item.questions) ? item.questions : [];
    const restoredMode = item.session_mode || 'document', restoredProfile = item.profile_snapshot || currentProfile();
    const restoredLevel = item.level || restoredProfile.level || 'Lycée';
    if (item.lesson) {
      const restored = item.session_status === 'completed' ? reviewRound(item.lesson, storedQuestions) : { lesson: item.lesson, questions: storedQuestions, current: Number(item.current_question) || 0 };
      pendingStart = { id: item.id, title: item.title, level: restoredLevel, course: item.course_text, questions: restored.questions, lesson: restored.lesson, sessionMode: restoredMode, profile: { ...currentProfile(), ...restoredProfile }, userId, currentQuestion: restored.current, weakTopics: item.weak_topics || [] };
      if (await launchPendingStart()) await saveSessionProgress();
      return;
    }
    if (['active','preparing'].includes(item.session_status) && storedQuestions.length) {
      // Séance en cours : reprise directe sur la question en cours, sans phrase d'accueil.
      const resumedProfile = { ...currentProfile(), ...restoredProfile };
      if (!resumedProfile.gender) resumedProfile.gender = currentProfile().gender || '';
      pendingStart = { id: item.id, title: item.title, level: restoredLevel, course: item.course_text, questions: storedQuestions, sessionMode: restoredMode, profile: restoredProfile, userId, currentQuestion: Math.min(Number(item.current_question) || 0, storedQuestions.length - 1), scorePoints: Number(item.score_points) || 0, weakTopics: item.weak_topics || [] };
      await launchPendingStart();
    } else {
      say('Je prépare un nouveau quiz à partir de ton cours.');
      const questions = storedQuestions.length ? storedQuestions : parse(await ai({ action: 'questions', mode: restoredMode, course: item.course_text, level: restoredLevel, n: QUESTION_COUNT, profile: restoredProfile }));
      if (signedInUser?.id !== userId) return;
      if (!Array.isArray(questions) || !questions.length) throw new Error('empty_questions');
      await prepareAndStartSession({ title: item.title || 'Révision', level: restoredLevel, course: item.course_text, questions, mode: restoredMode, profile: restoredProfile, userId });
    }
  } catch (error) { if (signedInUser?.id === userId) fail(error); }
  finally { $('coursesList').removeAttribute('aria-busy'); }
}
async function loadProgress() {
  const userId = signedInUser?.id;
  if (!userId) return;
  const list = $('resultsList'), summary = $('progressSummary');
  list.replaceChildren(); summary.replaceChildren();
  const { data, error } = await db.from('results').select('score,weak,created_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(30);
  if (signedInUser?.id !== userId) return;
  if (error) { list.innerHTML = '<p class="empty-state">Impossible de charger ta progression pour le moment.</p>'; return; }
  if (!data?.length) { list.innerHTML = '<p class="empty-state">Tes résultats apparaîtront ici après une première séance.</p>'; return; }
  const average = Math.round(data.reduce((sum, result) => sum + Number(result.score || 0), 0) / data.length);
  const value = document.createElement('strong'); value.className = 'progress-value'; value.textContent = `${average}%`;
  const label = document.createElement('span'); label.className = 'progress-label'; label.textContent = `Score moyen sur ${data.length} ${data.length === 1 ? 'séance' : 'séances'} récentes`;
  summary.append(value, label);
  data.forEach(result => {
    const card = document.createElement('article'); card.className = 'data-card';
    const title = document.createElement('h3'); title.textContent = `${Number(result.score || 0)} %`;
    const meta = document.createElement('p'); meta.textContent = result.created_at ? new Date(result.created_at).toLocaleString('fr-FR', { dateStyle: 'medium' }) : 'Date inconnue';
    card.append(title, meta);
    if (result.weak) { const weakText = document.createElement('p'); weakText.textContent = `À revoir : ${result.weak}`; card.append(weakText); }
    list.append(card);
  });
}

function bytesToBase64(bytes) {
  let output = ''; const step = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += step) output += String.fromCharCode(...bytes.subarray(offset, offset + step));
  return btoa(output);
}
function downsample(input, from, to) {
  if (from === to) return input;
  const ratio = from / to, output = new Float32Array(Math.round(input.length / ratio));
  for (let index = 0; index < output.length; index++) {
    const start = Math.floor(index * ratio), end = Math.min(Math.floor((index + 1) * ratio), input.length);
    let sum = 0; for (let sample = start; sample < end; sample++) sum += input[sample];
    output[index] = sum / Math.max(1, end - start);
  }
  return output;
}
function pcm16(input) {
  const output = new Int16Array(input.length);
  for (let index = 0; index < input.length; index++) output[index] = Math.max(-1, Math.min(1, input[index])) * 0x7fff;
  return new Uint8Array(output.buffer);
}
// Un long texte d'un seul bloc dépasse le délai du service vocal : il est
// envoyé par groupes de phrases, lus à la suite.
function speechChunks(text, size = 450) {
  const chunks = [];
  for (const sentence of String(text).replace(/\s+/g, ' ').trim().split(/(?<=[.!?…])\s+/)) {
    for (let start = 0; start < sentence.length; start += 1000) {
      const piece = sentence.slice(start, start + 1000), last = chunks.length - 1;
      if (last >= 0 && chunks[last].length + piece.length < size) chunks[last] += ` ${piece}`; else chunks.push(piece);
    }
  }
  return chunks;
}
class DeepgramVoice {
  constructor() { this.audio = null; this.source = null; this.requestId = 0; this.recorder = null; this.stream = null; this.chunks = []; }
  unlockAudio() {
    try {
      if (!this.audio) this.audio = new (window.AudioContext || window.webkitAudioContext)();
      if (this.audio.state === 'suspended') this.audio.resume().catch(() => {});
    } catch (error) { console.warn('audio_context_unavailable', String(error?.message || error)); }
  }
  // Attend que le contexte audio soit réellement en marche. Sur mobile, un
  // contexte suspendu joue le son... en silence : c'est ce qui rendait les
  // réponses directes muettes alors que le texte s'affichait bien.
  async ensureAudioRunning() {
    try {
      if (!this.audio) this.audio = new (window.AudioContext || window.webkitAudioContext)();
      if (this.audio.state !== 'running') await this.audio.resume();
      return this.audio.state === 'running';
    } catch (error) { console.warn('audio_context_unavailable', String(error?.message || error)); return false; }
  }
  stopPlayback() {
    if (this.source) { try { this.source.stop(); } catch {} this.source = null; }
    $('app').classList.remove('talk');
  }
  clearAudio() { this.requestId++; this.stopPlayback(); if (this.media) { try { this.media.pause(); } catch {} this.media.src = ''; this.media = null; } window.speechSynthesis?.cancel(); }
  async fetchSpeechBuffer(text, language, emotion = 'neutre') {
    // Deepgram Flux ne propose pas de voix arabe : seul le français passe par
    // Deepgram. L'arabe est prononcé par la voix arabe du navigateur.
    if (language !== 'Français') return null;
    const { data } = await db.auth.getSession(); if (!data.session) throw new Error('auth');
    const response = await fetch('/api/deepgram-speak', {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader(data.session) },
      body: JSON.stringify({ text: String(text).slice(0, 3000), language, emotion: validEmotion(emotion) })
    });
    if (!response.ok) {
      const result = await response.json().catch(() => ({}));
      if (result.error === 'voice_language_unsupported') return null;
      throw new Error(result.error || 'deepgram_tts');
    }
    return response.arrayBuffer();
  }
  async playAudioBlob(blob) {
    this.unlockAudio();
    const url = URL.createObjectURL(blob);
    const media = new Audio(url);
    this.media = media;
    media.onplaying = () => notifySpeechStarted();
    media.onended = () => { URL.revokeObjectURL(url); if (this.media === media) { this.media = null; $('app').classList.remove('talk'); } };
    media.onerror = () => { URL.revokeObjectURL(url); if (this.media === media) this.media = null; };
    await media.play();
    $('app').classList.add('talk');
  }
  async speak(text, emotion = 'neutre') {
    if (!voice || !String(text || '').trim()) return;
    const requestId = ++this.requestId; this.stopPlayback();
    const profile = currentProfile();
    const voiceEmotion = validEmotion(emotion);
    // Français : voix Deepgram émotionnelle. Arabe : voix arabe du navigateur
    // (Deepgram Flux n'a pas de voix arabe) — la réponse est donc toujours dite.
    if (profile.language !== 'Français') return this.speakWithBrowser(text, profile.language, voiceEmotion);
    const chunks = speechChunks(text);
    const load = index => {
      if (index >= chunks.length) return null;
      const request = this.fetchSpeechBuffer(chunks[index], profile.language, voiceEmotion);
      request.catch(() => {});
      return request;
    };
    let index = 0, next = load(0);
    try {
      for (; index < chunks.length; index++) {
        const buffer = await next;
        if (requestId !== this.requestId || !voice) return;
        if (!buffer) return this.speakWithBrowser(chunks.slice(index).join(' '), profile.language, voiceEmotion);
        next = load(index + 1);
        setVoiceStatus('Voix Deepgram Flux · Brigitte active', 'connected');
        await this.playBuffer(buffer, requestId);
        if (requestId !== this.requestId || !voice) return;
      }
    } catch (error) {
      if (requestId === this.requestId) {
        console.error('deepgram_tts_failed', String(error?.message || error));
        // Dernier recours : la voix du navigateur, pour ne jamais rester muet.
        this.speakWithBrowser(chunks.slice(index).join(' '), profile.language, voiceEmotion);
      }
    }
  }
  // Se termine à la fin de la lecture. Sur mobile, un contexte audio suspendu
  // reste muet : le même son passe alors par un élément média.
  async playBuffer(buffer, requestId) {
    const running = await this.ensureAudioRunning();
    if (requestId !== this.requestId || !voice) return;
    if (running) {
      const decoded = await this.audio.decodeAudioData(buffer.slice(0));
      if (requestId !== this.requestId || !voice) return;
      await new Promise(resolve => {
        const source = this.audio.createBufferSource(); source.buffer = decoded; source.connect(this.audio.destination);
        source.onended = () => { if (this.source === source) this.stopPlayback(); resolve(); };
        this.source = source; source.start(); $('app').classList.add('talk'); notifySpeechStarted();
      });
      return;
    }
    await this.playAudioBlob(new Blob([buffer], { type: 'audio/mpeg' }));
    if (requestId !== this.requestId || !voice) { this.clearAudio(); return; }
    const media = this.media;
    if (media) await new Promise(resolve => { media.addEventListener('ended', resolve); media.addEventListener('error', resolve); media.addEventListener('pause', resolve); });
  }
  speakWithBrowser(text, language, emotion = 'neutre') {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      setVoiceStatus('Aucune voix disponible sur cet appareil pour cette langue.', 'error'); return;
    }
    // Repli navigateur : mêmes débits que Deepgram (serveur) — palier lent
    // du 2027-01-01 (neutre/encouragement 0.85, fierté 0.9, surprise 0.95,
    // colere 1.0) — et découpage en phrases pour des pauses naturelles.
    const delivery = { neutre: { pitch: 1, rate: 0.85 }, encouragement: { pitch: 1.05, rate: 0.85 }, fierte: { pitch: 1.15, rate: 0.9 }, surprise: { pitch: 1.25, rate: 0.95 }, colere: { pitch: 0.9, rate: 1.0 } }[validEmotion(emotion)];
    const sentences = String(text).replace(/\s+/g, ' ').trim().split(/(?<=[.!?…])\s+/).map(part => part.trim()).filter(Boolean).slice(0, 24);
    // Choisir explicitement une voix arabe quand la langue est l'arabe :
    // sans cela, le navigateur peut prononcer l'arabe avec une voix française
    // (ou rester muet), ce qui donnait l'impression qu'il « ne parlait pas arabe ».
    const isArabic = language === 'العربية' || language === 'ar' || language === 'Arabe';
    const arabicVoice = isArabic ? window.speechSynthesis.getVoices().find(v => /^ar([-_]|$)/i.test(v.lang) || /arab/i.test(v.name)) : null;
    window.speechSynthesis.cancel();
    sentences.forEach((sentence, index) => {
      const utterance = new SpeechSynthesisUtterance(sentence.slice(0, 500));
      utterance.lang = isArabic ? 'ar-SA' : 'fr-FR';
      if (arabicVoice) utterance.voice = arabicVoice;
      utterance.pitch = delivery.pitch; utterance.rate = delivery.rate;
      if (index === 0) utterance.onstart = () => { setVoiceStatus(isArabic ? 'Voix arabe du navigateur active' : 'Voix du navigateur active', 'connected'); notifySpeechStarted(); };
      utterance.onerror = event => { if (event?.error !== 'interrupted' && event?.error !== 'canceled') setVoiceStatus('Synthèse vocale indisponible pour cette langue.', 'error'); };
      window.speechSynthesis.speak(utterance);
    });
    if (isArabic && !arabicVoice) setVoiceStatus('Aucune voix arabe installée sur cet appareil : la réponse reste affichée. Installe une voix arabe dans les réglages de ton téléphone.', 'error');
  }
  async startListening(target = { buttonId: 'answerVoice', labelId: 'answerVoiceLabel', fieldId: 'ans', idleLabel: 'Parler à Tata Prof', doneMessage: 'Relis-la puis appuie sur « Répondre ».' }) {
    if (this.recorder?.state === 'recording') { this.recorder.stop(); return; }
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('microphone_unavailable');
    this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : '';
    this.recorder = new MediaRecorder(this.stream, mimeType ? { mimeType } : undefined); this.chunks = [];
    const recorder = this.recorder;
    recorder.ondataavailable = event => { if (event.data?.size) this.chunks.push(event.data); };
    recorder.onstop = async () => {
      const blob = new Blob(this.chunks, { type: recorder.mimeType || 'audio/webm' });
      this.stream?.getTracks().forEach(track => track.stop()); this.stream = null; this.recorder = null; this.chunks = [];
      const btn = $(target.buttonId), lbl = target.labelId ? $(target.labelId) : null;
      if (btn) { btn.disabled = true; btn.classList.remove('listening'); }
      if (lbl) lbl.textContent = 'Transcription…';
      setVoiceStatus('Transcription Deepgram avec détection de langue…', 'listening');
      try {
        if (!blob.size) throw new Error('empty_audio');
        const { data } = await db.auth.getSession(); if (!data.session) throw new Error('auth');
        const response = await fetch('/api/deepgram-transcribe', {
          method: 'POST', headers: { ...authHeader(data.session), 'Content-Type': blob.type || 'audio/webm' }, body: blob
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || 'deepgram_stt');
        if (!result.text) { setVoiceStatus('Je n’ai pas reconnu de mots. Réessaie en parlant plus près du micro.', 'error'); return; }
        const field = $(target.fieldId); field.value = `${field.value.trim()}${field.value.trim() ? ' ' : ''}${result.text}`; field.focus();
        field.dispatchEvent(new Event('input', { bubbles: true }));
        const language = result.detectedLanguage ? ` · langue détectée : ${result.detectedLanguage}` : '';
        setVoiceStatus(`Transcription Deepgram prête${language}. ${target.doneMessage || 'Relis-la puis continue.'}`, 'connected');
      } catch (error) {
        console.error('deepgram_stt_failed', String(error?.message || error));
        setVoiceStatus('Transcription indisponible. Vérifie le micro et réessaie.', 'error');
      } finally { const b2 = $(target.buttonId), l2 = target.labelId ? $(target.labelId) : null; if (b2) b2.disabled = false; if (l2) l2.textContent = target.idleLabel || 'Dicter'; }
    };
    recorder.start();
    const startBtn = $(target.buttonId), startLabel = target.labelId ? $(target.labelId) : null;
    if (startBtn) startBtn.classList.add('listening');
    if (startLabel) startLabel.textContent = 'Arrêter la dictée';
    setVoiceStatus('Écoute… appuie sur « Arrêter la dictée » quand tu as fini.', 'listening');
  }
  stopListening() { if (this.recorder?.state === 'recording') this.recorder.stop(); }
  cancelListening() {
    const recorder = this.recorder;
    if (recorder) { recorder.onstop = null; if (recorder.state !== 'inactive') recorder.stop(); }
    this.stream?.getTracks().forEach(track => track.stop()); this.stream = null; this.recorder = null; this.chunks = [];
  }
}
const voiceAgent = new DeepgramVoice();

function authMessage(error, method) {
  const message = String(error?.message || '').toLowerCase();
  if (message.includes('password') && message.includes('6')) return 'Le mot de passe doit contenir au moins 6 caractères.';
  if (message.includes('already registered') || message.includes('already been registered') || message.includes('user already exists')) return 'Cette adresse possède déjà un compte. Connecte-toi plutôt.';
  if (message.includes('invalid login credentials')) return 'Adresse e-mail ou mot de passe incorrect.';
  if (message.includes('email not confirmed')) return 'Confirme ton adresse e-mail puis réessaie.';
  return method === 'signUp' ? 'Création impossible : vérifie ton adresse e-mail et ton mot de passe.' : 'Connexion impossible : vérifie ton adresse e-mail et ton mot de passe.';
}
function setAuthMode(mode) {
  const creating = mode === 'signUp';
  $('authTitle').textContent = creating ? 'Créer un compte' : 'Connexion';
  $('authHelp').textContent = creating ? 'Renseigne ton adresse e-mail et choisis un mot de passe.' : 'Connecte-toi pour retrouver tes révisions.';
  $('authFeedback').textContent = ''; $('authFeedback').hidden = true;
  $('loginActions').hidden = creating; $('signupActions').hidden = !creating;
  $('pass').autocomplete = creating ? 'new-password' : 'current-password'; $('email').focus();
}
async function auth(method) {
  const email = $('email').value.trim(), password = $('pass').value;
  $('authFeedback').textContent = ''; $('authFeedback').hidden = true;
  if (!email || !password) return say('Renseigne ton adresse e-mail et ton mot de passe.');
  if (method === 'signUp' && password.length < 6) return say('Le mot de passe doit contenir au moins 6 caractères.');
  try {
    const { data, error } = await db.auth[method]({ email, password });
    if (error) return say(authMessage(error, method));
    if (method === 'signUp' && !data.session) say('Compte créé, mais la connexion automatique n’a pas abouti. Vérifie le réglage de confirmation e-mail dans Supabase.');
  } catch (error) { say(authMessage(error, method)); }
}
let authMode = 'signInWithPassword';
$('authForm').onsubmit = event => { event.preventDefault(); if (voice) voiceAgent.unlockAudio(); auth(authMode); };
$('showSignup').onclick = () => { authMode = 'signUp'; setAuthMode(authMode); };
$('showSignin').onclick = () => { authMode = 'signInWithPassword'; setAuthMode(authMode); };
$('out').onclick = async () => { voiceAgent.cancelListening(); voiceAgent.clearAudio(); if (voiceAgent.media) { try { voiceAgent.media.pause(); } catch {} voiceAgent.media = null; } await db.auth.signOut(); };
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');

function clearPersonalUi() {
  files = []; course = ''; qs = []; i = 0; tries = 0; points = 0; weak = []; level = '';
  sessionId = null; sessionMode = 'topic'; sessionProfileSnapshot = {}; pendingStart = null; pendingOrderKey = null; accountWallet = null;
  courseCache.clear(); myCourses = []; myCoursesSource = 'none'; openCourseId = null; welcomedUserId = null;
  try { if (signedInUser?.id) localStorage.removeItem(coursesStorageKey(signedInUser.id)); } catch (e) { console.warn('courses_cache_clear_failed', String(e?.message || e)); }
  applyProfile({});
  for (const page of ALL_PAGES) $(page).hidden = true;
  setNavVisible(false);
  clearSpokenText();
  $('names').textContent = ''; $('file').value = ''; $('camera').value = ''; $('directFollowup').value = ''; $('directThread').replaceChildren(); directTurns = []; directRemaining = null; updateDirectQuota(); updateDirectPdfButton();
  $('courseQuantity').value = '1'; updateOrderTotal(); updateCourseInputs();
  $('quizCounter').textContent = ''; $('questionText').textContent = ''; $('questionSource').textContent = ''; $('questionSource').hidden = true; $('ans').value = '';
  $('answerVoice').classList.remove('listening'); const micReset = $('answerVoiceLabel'); if (micReset) micReset.textContent = 'Parler à Tata Prof'; $('answerVoice').disabled = false;
  $('lessonText').textContent = ''; $('lessonPanel').open = false; $('lessonPanel').hidden = true;
  selectFiles([]); $('lessonOptions').replaceChildren();
  lesson = null; setTutorBusy(false); $('quizFeedback').textContent = ''; $('quizFeedback').hidden = true; $('lessonHeading').textContent = ''; $('lessonContent').replaceChildren(); $('tutorThread').replaceChildren(); $('tutorQuestion').value = ''; $('tutorStatus').textContent = ''; $('report').replaceChildren();
  $('score').textContent = ''; $('bilan').textContent = ''; $('next').hidden = true;
  $('progressSummary').replaceChildren(); $('resultsList').replaceChildren(); $('coursesList').replaceChildren();
  $('purchaseHistory').replaceChildren(); $('creditHistory').replaceChildren();
  $('creditBalance').textContent = '—'; $('freeTrialStatus').textContent = 'Connecte-toi pour consulter ton expérience gratuite.';
  $('walletStatus').textContent = ''; $('orderStatus').textContent = ''; $('profileStatus').textContent = '';
  $('authFeedback').textContent = ''; $('authFeedback').hidden = true;
}

db.auth.onAuthStateChange((event, session) => {
  const previousUserId = signedInUser?.id;
  const user = session?.user || null, on = !!user;
  const accountChanged = !!previousUserId && !!user && previousUserId !== user.id;
  if (!on || accountChanged) {
    clearPersonalUi();
    voiceAgent.cancelListening(); voiceAgent.clearAudio();
  }
  signedInUser = user;
  $('app').dataset.authState = on ? 'signed-in' : 'signed-out';
  $('login').hidden = on; $('out').hidden = !on; setNavVisible(false);
  if (!on) {
    setVoiceStatus('Voix non connectée', 'disconnected');
    return;
  }
  if ($('quiz').hidden && $('end').hidden) showView('home');
  if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || accountChanged) setTimeout(async () => {
    try {
      await loadProfile(user.id); await loadAccountData();
      // Salutation vocale d'accueil : prononcée une seule fois par connexion,
      // après chargement du profil (prénom + genre), jamais à la reprise d'une séance.
      if (signedInUser?.id === user.id && voice && !$('home').hidden && welcomedUserId !== user.id) {
        welcomedUserId = user.id;
        voiceAgent.unlockAudio();
        say(agreedWelcome(currentProfile()), 'encouragement');
      }
    }
    catch (error) { console.warn('profile_load_failed', String(error?.message || error)); }
  }, 0);
});

const MAX_PHOTOS = 12;
// Formats document acceptés sur la 1re carte : PDF, Word (.docx) et PowerPoint (.pptx).
// Le type MIME seul n'est pas fiable sur tous les téléphones : on regarde aussi l'extension.
const DOCX_TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const PPTX_TYPE = 'application/vnd.openxmlformats-officedocument.presentationml.presentation';
const fileExtension = file => (String(file?.name || '').match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
const isPdf = file => file.type === 'application/pdf' || fileExtension(file) === 'pdf';
const isDocx = file => file.type === DOCX_TYPE || fileExtension(file) === 'docx';
const isPptx = file => file.type === PPTX_TYPE || fileExtension(file) === 'pptx';
const isDocumentFile = file => isPdf(file) || isDocx(file) || isPptx(file);
const isPhoto = file => !isDocumentFile(file);
let lessonOptions = null, photoUrls = [];
function renderPhotoPages() {
  photoUrls.forEach(url => URL.revokeObjectURL(url));
  const photos = files.filter(isPhoto);
  photoUrls = photos.map(file => URL.createObjectURL(file));
  $('photoPages').hidden = !photos.length;
  $('photoPages').replaceChildren(...photos.map((file, index) => {
    const item = document.createElement('li'), image = document.createElement('img'), remove = document.createElement('button');
    image.src = photoUrls[index]; image.alt = `Page ${index + 1}`;
    remove.type = 'button'; remove.textContent = '×'; remove.setAttribute('aria-label', `Retirer la page ${index + 1}`);
    remove.onclick = () => selectFiles(files.filter(other => other !== file));
    item.append(image, `Page ${index + 1}`, remove);
    return item;
  }));
  $('cameraLabel').textContent = photos.length ? 'Ajouter une autre page' : 'Ouvrir l’appareil photo';
}
const pdfPages = new WeakMap();
function fileSize(bytes) { return bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} Ko` : `${(bytes / 1048576).toFixed(1).replace('.', ',')} Mo`; }
function renderDocuments() {
  const documents = files.filter(file => !isPhoto(file));
  $('documents').hidden = !documents.length;
  $('fileLabel').textContent = documents.length ? 'Remplacer le document' : 'Choisir un fichier';
  $('documents').replaceChildren(...documents.map(file => {
    const item = document.createElement('li'), name = textElement('span', file.name), remove = textElement('button', 'Supprimer', 'sec');
    const pages = pdfPages.get(file);
    const unit = isPptx(file) ? 'diapositive' : 'page';
    name.append(textElement('small', `${fileSize(file.size)}${pages ? ` · ${pages} ${unit}${pages > 1 ? 's' : ''}` : pages === 0 ? ` · Ce ${isPdf(file) ? 'PDF' : 'document'} ne s’ouvre pas` : ''}`));
    remove.type = 'button'; remove.onclick = () => selectFiles(files.filter(other => other !== file));
    item.append(name, remove);
    return item;
  }));
}
// Word et PowerPoint sont des archives ZIP de XML : JSZip (même CDN que pdf.js) les ouvre
// dans le navigateur, sans envoi du fichier au serveur. On extrait le texte visible,
// dans l'ordre, en sections [Partie N] (Word) ou [Diapositive N] (PowerPoint).
function xmlText(xml, tags) {
  const pattern = new RegExp(`<(${tags.join('|')})(?:\\s[^>]*)?>([\\s\\S]*?)</\\1>`, 'g');
  return [...xml.matchAll(pattern)].map(match => match[2]
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, code) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim()).filter(Boolean);
}
function docxSections(xml) {
  // Un paragraphe par ligne ; les tableaux donnent leurs cellules séparées par « | ».
  const paragraphs = [...xml.matchAll(/<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g)]
    .map(match => xmlText(match[1], ['w:t']).join(' ').trim()).filter(Boolean);
  const chunks = [];
  for (const paragraph of paragraphs) {
    const last = chunks[chunks.length - 1];
    if (last && last.length + paragraph.length + 1 <= 6000) last.push(paragraph);
    else chunks.push([paragraph]);
  }
  return chunks.map(lines => lines.join('\n'));
}
function pptxSections(slideXmls) {
  return slideXmls.map(xml => {
    // Une forme/zone de texte par ligne : titre puis puces, dans l'ordre du fichier.
    const lines = xmlText(xml, ['a:p']).map(line => line.trim()).filter(Boolean);
    return lines.join('\n');
  }).filter(text => text.trim());
}
async function readOfficeSections(file) {
  if (typeof JSZip !== 'function') throw new Error('office_unavailable');
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  if (isDocx(file)) {
    const entry = zip.file('word/document.xml');
    if (!entry) throw new Error('office_unreadable');
    return docxSections(await entry.async('string')).map((text, index) => ({ label: `Partie ${index + 1}`, text }));
  }
  const slides = Object.keys(zip.files)
    .filter(name => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => Number(a.match(/slide(\d+)\.xml$/)[1]) - Number(b.match(/slide(\d+)\.xml$/)[1]));
  if (!slides.length) throw new Error('office_unreadable');
  const xmls = [];
  for (const name of slides) xmls.push(await zip.file(name).async('string'));
  return pptxSections(xmls).map((text, index) => ({ label: `Diapositive ${index + 1}`, text }));
}
async function countDocumentSections(file) {
  let pages = 0;
  try {
    if (isPdf(file)) { const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise; pages = pdf.numPages; pdf.destroy(); }
    else pages = (await readOfficeSections(file)).length;
  } catch (error) { console.warn('document_unreadable', String(error?.message || error)); }
  pdfPages.set(file, pages);
  if (files.includes(file)) renderDocuments();
}
function updateCourseInputs() {
  const photos = files.filter(isPhoto).length;
  $('names').textContent = photos ? `${photos} page${photos > 1 ? 's' : ''} photographiée${photos > 1 ? 's' : ''} : 1 seul crédit pour la leçon` : '';
  renderDocuments(); renderPhotoPages();
  $('lessonChoice').hidden = !lessonOptions;
  $('go').disabled = !!lessonOptions || (!files.length && !pendingStart);
}
function selectFiles(next) {
  const photos = next.filter(isPhoto);
  files = next.filter(file => !isPhoto(file) || photos.indexOf(file) < MAX_PHOTOS);
  lessonOptions = null; pendingStart = null;
  $('readStatus').textContent = photos.length > MAX_PHOTOS ? `Maximum ${MAX_PHOTOS} photos par leçon : seules les ${MAX_PHOTOS} premières sont gardées.` : '';
  updateCourseInputs();
}
function addPhotos(event) {
  const added = [...event.target.files];
  event.target.value = '';
  if (added.length) selectFiles([...files.filter(isPhoto), ...added]);
}
// 2e carte, 1er bouton : un clic ouvre DIRECTEMENT l'appareil photo natif
// du téléphone connecté (caméra arrière, pour photographier un cahier ou
// un document physique), sans fenêtre intermédiaire dans l'application.
// C'est l'input #camera (accept="image/*" capture="environment", sans
// « multiple ») qui déclenche la caméra native sur mobile. Le 2e bouton
// garde le sélecteur de galerie (#gallery, multiple) inchangé.
// Si la limite de pages est déjà atteinte, on n'ouvre rien et on l'explique.
function openPhoneCamera() {
  if (files.filter(isPhoto).length >= MAX_PHOTOS) {
    $('readStatus').textContent = `Maximum ${MAX_PHOTOS} photos par leçon : retire une page pour en photographier une autre.`;
    return;
  }
  $('camera').click();
}
$('file').onchange = event => { const chosen = [...event.target.files]; event.target.value = ''; if (chosen.length) { selectFiles(chosen); files.filter(file => !isPhoto(file)).forEach(countDocumentSections); } };
$('camera').onchange = addPhotos;
$('gallery').onchange = addPhotos;
$('cameraButton').onclick = () => openPhoneCamera();
$('galleryButton').onclick = () => $('gallery').click();
$('directFollowup').addEventListener('input', () => { $('askFollowup').disabled = !$('directFollowup').value.trim(); });
$('again').addEventListener('click', () => {
  $('lessonPanel').hidden = true; $('lessonPanel').open = false;
  sessionId = null; selectFiles([]); showView('home');
});
$('voice').onclick = () => {
  voice = !voice; $('voice').textContent = voice ? 'Couper la voix' : 'Activer la voix'; $('voice').setAttribute('aria-pressed', String(voice));
  if (voice) voiceAgent.unlockAudio(); else { voiceAgent.clearAudio(); setVoiceStatus('Voix coupée', 'disconnected'); }
};
$('answerVoice').onclick = async () => {
  try { await voiceAgent.startListening(); }
  catch (error) {
    console.warn('student_audio_unavailable', String(error?.message || error));
    setVoiceStatus(error?.name === 'NotAllowedError' ? 'Autorise l’accès au microphone puis réessaie.' : 'Microphone indisponible dans ce navigateur.', 'error');
  }
};
async function toJpeg(file) {
  const bitmap = await createImageBitmap(file), scale = Math.min(1, 1400 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas'); canvas.width = bitmap.width * scale; canvas.height = bitmap.height * scale;
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.75).split(',')[1];
}
// Une page peut contenir du texte ET des éléments que l'extraction perd :
// formules, tableaux, graphiques, images. Les petits logos sont ignorés.
async function hasVisuals(page, text) {
  if ((text.match(/[=√∫∑≤≥≈±×÷∂Δπλθ→⇌]/g) || []).length >= 3) return true;
  const { fnArray, argsArray } = await page.getOperatorList(), OPS = pdfjsLib.OPS;
  const [x0, y0, x1, y1] = page.view, minimum = Math.abs((x1 - x0) * (y1 - y0)) * 0.03;
  let area = 1, drawings = 0; const stack = [];
  for (let index = 0; index < fnArray.length; index++) {
    const operation = fnArray[index], args = argsArray[index];
    if (operation === OPS.save) stack.push(area);
    else if (operation === OPS.restore) area = stack.pop() ?? 1;
    else if (operation === OPS.transform) area *= Math.abs(args[0] * args[3] - args[1] * args[2]);
    else if ([OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintJpegXObject, OPS.paintImageMaskXObject].includes(operation) && area >= minimum) return true;
    else if (operation === OPS.constructPath && ++drawings >= 12) return true;
  }
  return false;
}
async function renderPage(page) {
  const viewport = page.getViewport({ scale: 1.6 }), canvas = document.createElement('canvas');
  canvas.width = viewport.width; canvas.height = viewport.height;
  await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
  return new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
}
// Transcriptions déjà faites : si une page échoue, réessayer ne relit pas les autres.
const photoTranscripts = new WeakMap(), pageImages = new WeakMap();
const MAX_IMAGES = 12;
let readingLimits = [];
async function readCourse(userId = signedInUser?.id) {
  if (!userId || signedInUser?.id !== userId) return '';
  const pages = [];
  let photoCount = 0, scanCount = 0, skippedPages = 0, skippedVisuals = 0;
  const visuals = [];
  for (const file of files) {
    if (signedInUser?.id !== userId) return '';
    if (isPhoto(file)) { pages.push({ label: `Page ${++photoCount}`, page: '', image: file }); continue; }
    if (!isPdf(file)) {
      // Word / PowerPoint : même pipeline que le PDF, sections textuelles sans image.
      let sections = [];
      try { sections = await readOfficeSections(file); }
      catch (error) { console.warn('office_unreadable', String(error?.message || error)); }
      skippedPages += Math.max(0, sections.length - 40);
      for (const section of sections.slice(0, 40)) {
        if (section.text.trim()) pages.push({ label: section.label, page: '', text: section.text });
      }
      continue;
    }
    const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
    skippedPages += Math.max(0, pdf.numPages - 40);
    for (let pageNumber = 1; pageNumber <= Math.min(pdf.numPages, 40); pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const pageText = (await page.getTextContent()).items.map(item => item.str + (item.hasEOL ? '\n' : ' ')).join('').trim();
      const label = `Page ${pageNumber}`;
      const cached = pageImages.get(file) || new Map(); pageImages.set(file, cached);
      const image = async () => { if (!cached.has(pageNumber)) cached.set(pageNumber, await renderPage(page)); return cached.get(pageNumber); };
      if (pageText.length > 80) {
        const entry = { label, page: pageNumber, known: pageText, text: pageText };
        pages.push(entry);
        if (await hasVisuals(page, pageText)) visuals.push({ entry, image });
        continue;
      }
      if (scanCount >= MAX_IMAGES) { skippedPages++; continue; }
      const blob = await image();
      if (blob) { scanCount++; pages.push({ label, page: pageNumber, image: blob }); }
    }
  }
  for (const { entry, image } of visuals) {
    if (scanCount + photoCount >= MAX_IMAGES) { skippedVisuals++; continue; }
    entry.image = await image(); if (entry.image) scanCount++;
  }
  const images = pages.filter(page => page.image);
  for (let index = 0; index < images.length; index++) {
    const page = images[index];
    $('readStatus').textContent = `Lecture de la page ${index + 1} sur ${images.length}…`;
    let read = photoTranscripts.get(page.image);
    if (!read) {
      const imageData = await toJpeg(page.image);
      if (signedInUser?.id !== userId) return '';
      read = await ai({ action: 'transcribe', mode: 'photo', image: imageData, page: page.page, known_text: page.known, profile: sessionProfileSnapshot });
      if (signedInUser?.id !== userId) return '';
      photoTranscripts.set(page.image, read);
    }
    if (!page.known) page.text = read;
    else if (!/^aucun\b/i.test(read.trim())) page.text = `${page.known}\n[Formules et éléments visuels de cette page]\n${read}`;
  }
  readingLimits = [
    skippedPages && `Document trop long : ${skippedPages} page${skippedPages > 1 ? 's' : ''} non lue${skippedPages > 1 ? 's' : ''}.`,
    skippedVisuals && `Les schémas de ${skippedVisuals} page${skippedVisuals > 1 ? 's' : ''} n’ont pas été analysés ; leur texte a été lu.`
  ].filter(Boolean);
  $('readStatus').textContent = readingLimits.join(' ');
  return pages.map(page => `[${page.label}]\n${page.text}\n\n`).join('').slice(0, 300000);
}
// Une leçon qui commence au milieu d'une page garde la référence de cette page.
function lessonText(fullCourse, lesson) {
  const text = fullCourse.slice(lesson.start, lesson.end);
  const label = /^\s*\[(?:Page|Partie|Diapositive) \d+\]/.test(text) ? '' : (fullCourse.slice(0, lesson.start).match(/\[(?:Page|Partie|Diapositive) \d+\]/g) || []).pop();
  return `${label ? `${label}\n` : ''}${text}`.trim().slice(0, 60000);
}
function setHomeBusy(busy) {
  for (const element of [document.querySelector('.mode-grid'), $('photoPages'), $('lessonChoice')]) element.inert = busy;
  if (busy) $('go').disabled = true; else updateCourseInputs();
}
async function startLesson(fullCourse, chosen, userId) {
  course = lessonText(fullCourse, chosen);
  const title = (chosen.title || files.map(file => file.name).join(', ') || 'Révision').slice(0, 120);
  $('readStatus').textContent = 'Tata Prof prépare ton cours…';
  const plan = parse(await ai({ action: 'plan', mode: sessionMode, title, course, level, profile: sessionProfileSnapshot }));
  if (signedInUser?.id !== userId) return;
  if (!Array.isArray(plan.parts) || !plan.parts.length) throw new Error('empty_plan');
  lessonOptions = null; $('readStatus').textContent = '';
  const lessonPlan = { ...plan, title, unreadable: [...readingLimits, ...(plan.unreadable || [])], phase: 'lesson', current: -1, focus: null, past: [] };
  await prepareAndStartSession({ title, level, course, questions: [], mode: sessionMode, profile: sessionProfileSnapshot, lessonPlan, userId });
}
function showLessonChoice(fullCourse, lessons, userId) {
  lessonOptions = lessons;
  $('lessonOptions').replaceChildren(...lessons.map(lesson => {
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'sec'; button.textContent = lesson.title;
    button.onclick = async () => {
      if (signedInUser?.id !== userId) return;
      if (voice) voiceAgent.unlockAudio();
      setHomeBusy(true);
      try { await startLesson(fullCourse, lesson, userId); }
      catch (error) { if (signedInUser?.id === userId) { $('readStatus').textContent = ''; fail(error); } }
      finally { setHomeBusy(false); }
    };
    return button;
  }));
  updateCourseInputs();
  $('lessonChoice').scrollIntoView({ block: 'center' });
  say(`J’ai trouvé ${lessons.length} leçons différentes. Un crédit, c’est une seule leçon. Choisis celle que tu veux réviser.`);
}

function updateDirectQuota() {
  const el = $('directQuota'); if (!el) return;
  if ((directRemaining === null || directRemaining === undefined) && accountWallet) directRemaining = Number(accountWallet.direct_questions_remaining) || 0;
  if (directRemaining === null || directRemaining === undefined) { el.textContent = ''; return; }
  const n = Number(directRemaining);
  el.textContent = n > 0 ? `Plus que ${n} question${n > 1 ? 's' : ''} libre${n > 1 ? 's' : ''} offerte${n > 1 ? 's' : ''} (3 par crédit acheté, additionnées à ton solde). Les précisions sur une réponse ne comptent pas.` : 'Tes questions libres offertes sont épuisées. Les précisions sur la dernière réponse restent possibles.';
}
function updateDirectPdfButton() {
  const button = $('directPdf'); if (!button) return;
  const hasTurns = directTurns.some(turn => turn.question?.trim() && turn.answer?.trim());
  button.hidden = !hasTurns;
  button.disabled = !hasTurns;
}
// PDF de la série questions-réponses posées à Tata Prof sur cette carte,
// dans le même style que la fiche de révision (en-tête bordeaux). C'est
// l'unique endroit où le texte complet des échanges est visible : le fil
// écrit de la carte est masqué, seul le texte défilant (#cap) s'affiche.
function downloadDirectPdf() {
  const turns = directTurns.filter(turn => turn.question?.trim() && turn.answer?.trim());
  const jsPDF = window.jspdf?.jsPDF;
  if (!turns.length || !jsPDF) {
    $('directStatus').textContent = !jsPDF ? 'La génération PDF nécessite la bibliothèque jsPDF, absente de cette page.' : 'Pose d’abord une question à Tata Prof pour pouvoir télécharger le PDF.';
    return;
  }
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const margin = 48, width = doc.internal.pageSize.getWidth() - margin * 2;
  let y = margin;
  const wrap = (text, size, style = 'normal') => {
    doc.setFont('helvetica', style); doc.setFontSize(size);
    doc.splitTextToSize(pdfText(text), width).forEach(line => {
      if (y > doc.internal.pageSize.getHeight() - margin) { doc.addPage(); y = margin; }
      doc.text(line, margin, y); y += size * 1.35;
    });
    y += 4;
  };
  doc.setFillColor(75, 23, 44); doc.rect(0, 0, doc.internal.pageSize.getWidth(), 64, 'F');
  doc.setTextColor(255, 250, 242); doc.setFont('helvetica', 'bold'); doc.setFontSize(20);
  doc.text('Tata Prof — Mes questions et réponses', margin, 40);
  doc.setTextColor(30, 30, 30); y = 96;
  wrap(new Date().toLocaleDateString('fr-FR'), 11);
  turns.forEach((turn, index) => {
    wrap(`${index + 1}. ${turn.question}`, 12, 'bold');
    wrap(turn.answer, 11);
  });
  doc.save(`tata-prof-mes-questions-${new Date().toISOString().slice(0, 10)}.pdf`);
  $('directStatus').textContent = 'PDF téléchargé : tes questions et les réponses de Tata Prof.';
}
function renderDirectTurn(turn) {
  // Le tour est ajouté au fil masqué (#directThread hidden) : il reste en
  // mémoire pour le PDF et les précisions, mais n'est jamais visible à
  // l'écran. Pendant la dictée, seul le texte défilant (#cap) s'affiche.
  const card = document.createElement('article'); card.className = 'direct-turn';
  const kind = document.createElement('span'); kind.className = 'direct-kind';
  kind.textContent = turn.kind === 'clarification' ? 'Précision — hors pack' : 'Question indépendante';
  const q = document.createElement('p'); q.className = 'direct-q'; q.textContent = turn.question;
  const a = document.createElement('p'); a.className = 'direct-a'; a.textContent = turn.answer;
  card.append(kind, q, a); $('directThread').append(card);
}
async function askDirectQuestion(question, { clarification = false } = {}) {
  const userId = signedInUser?.id;
  if (!userId || !question.trim()) return;
  if (voice) voiceAgent.unlockAudio();
  $('directStatus').textContent = 'Tata Prof réfléchit à ta question…';
  try {
    // Fil verrouillé : en précision, on transmet uniquement le DERNIER tour
    // (question + réponse immédiatement précédentes). Aucune ancienne question
    // n'est envoyée, donc Tata Prof ne peut pas repartir sur un ancien sujet.
    const lastTurn = clarification && directTurns.length ? directTurns[directTurns.length - 1] : null;
    const result = parse(await ai({ action: 'direct', question: question.trim(), clarification, last_turn: lastTurn ? { question: lastTurn.question, answer: lastTurn.answer } : null, profile: currentProfile() }));
    if (signedInUser?.id !== userId) return;
    if (!result || typeof result.answer !== 'string' || !result.answer.trim()) throw new Error('direct_response');
    const turn = { question: question.trim(), answer: result.answer, kind: result.kind === 'clarification' ? 'clarification' : 'question' };
    directTurns.push(turn); renderDirectTurn(turn);
    if (result.remaining !== undefined && result.remaining !== null) directRemaining = result.remaining;
    updateDirectQuota();
    updateDirectPdfButton();
    $('directStatus').textContent = '';
    say(result.answer, VOICE_EMOTIONS.includes(result.emotion) ? result.emotion : 'encouragement');
  } catch (error) {
    if (signedInUser?.id !== userId) return;
    if (error?.code === 'insufficient_credits' || error?.code === 'quota') { $('directStatus').textContent = 'Tes questions libres offertes sont épuisées. Chaque crédit (300 FCFA) offre 1 cours complet + 3 questions libres.'; showInsufficientCredits(); }
    else if (error?.code === 'insufficient_direct_questions') { $('directStatus').textContent = 'Tes questions libres offertes sont épuisées. Les demandes de précision sur la dernière réponse restent gratuites.'; }
    else { $('directStatus').textContent = 'Impossible de répondre pour le moment. Réessaie dans quelques instants.'; console.error('direct_question_failed', String(error?.code || error)); }
  }
}
function showDirectWelcome() {
  // Bienvenue PARLÉE (phrase validée par l'utilisateur), pas un texte
  // fixe : Tata Prof la prononce à l'ouverture de la carte, le texte
  // défile dans le bandeau parlé (#cap) au rythme de la voix, puis
  // s'efface tout seul (voir showSpokenText). Aucun paragraphe écrit
  // ne reste sur la carte. On ne la redit pas à chaque retour sur la
  // carte si des questions ont déjà été posées dans la session.
  if (directTurns.length) return;
  say('Bonjour, et bienvenue ! Aujourd’hui, qu’as-tu envie de comprendre ou d’apprendre ? Pose ta question avec tes propres mots : je t’explique calmement, pas à pas, jusqu’à ce que ce soit clair pour toi.', 'encouragement');
}
if ($('openDirect')) $('openDirect').onclick = () => {
  showView('direct');
  showDirectWelcome();
  updateDirectQuota();
  $('directFollowup')?.focus();
};
$('askFollowup').onclick = async () => {
  const question = $('directFollowup').value.trim();
  if (!question) return;
  $('directFollowup').value = ''; $('askFollowup').disabled = true;
  await askDirectQuestion(question, { clarification: true });
};
$('directPdf').onclick = () => downloadDirectPdf();
$('directBack').onclick = () => showView('home');
async function dictateTo(buttonId, labelId, fieldId, doneMessage) {
  try { await voiceAgent.startListening({ buttonId, labelId, fieldId, idleLabel: 'Dicter', doneMessage }); }
  catch (error) {
    console.warn('dictation_unavailable', String(error?.message || error));
    setVoiceStatus(error?.name === 'NotAllowedError' ? 'Autorise l’accès au microphone puis réessaie.' : 'Microphone indisponible dans ce navigateur.', 'error');
  }
}
$('directFollowupVoice').onclick = () => dictateTo('directFollowupVoice', 'directFollowupVoiceLabel', 'directFollowup', 'Relis ta demande puis appuie sur « Envoyer ».');

$('go').onclick = async () => {
  const userId = signedInUser?.id;
  if (!userId) return;
  if (voice) voiceAgent.unlockAudio();
  const savedProfile = await saveRequiredProfile(userId);
  if (!savedProfile || signedInUser?.id !== userId) return;
  if (pendingStart) {
    $('go').disabled = true;
    try { await launchPendingStart(); } catch (error) { if (signedInUser?.id === userId) fail(error); }
    finally { $('go').disabled = !pendingStart && !files.length; }
    return;
  }
  if (!files.length) return;
  if (accountWallet && accountWallet.free_experience_used && Number(accountWallet.credits_balance) <= 0) return showInsufficientCredits();
  level = savedProfile.level;
  sessionMode = files.every(isPhoto) ? 'photo' : 'document';
  sessionProfileSnapshot = { ...savedProfile, level };
  setHomeBusy(true);
  try {
    $('lessonPanel').hidden = true; $('lessonPanel').open = false;
    say('Je lis ton cours. Je n’utiliserai que les éléments visibles ou lisibles.');
    const fullCourse = await readCourse(userId); if (signedInUser?.id !== userId) return;
    if (!fullCourse.trim()) throw new Error('empty_course');
    const { lessons } = parse(await ai({ action: 'lessons', course: fullCourse, profile: sessionProfileSnapshot }));
    if (signedInUser?.id !== userId) return;
    if (!Array.isArray(lessons) || !lessons.length) throw new Error('empty_lessons');
    if (lessons.length > 1) return showLessonChoice(fullCourse, lessons, userId);
    await startLesson(fullCourse, lessons[0], userId);
  } catch (error) { if (signedInUser?.id === userId) { $('readStatus').textContent = ''; fail(error); } }
  finally { setHomeBusy(false); }
};
function lock(locked) { $('send').disabled = $('idk').disabled = locked; }
function ask() {
  tries = Number(qs[i]?.tries) || 0; lock(false); $('send').hidden = $('idk').hidden = $('ans').hidden = $('answerVoice').hidden = false; $('next').hidden = true; $('ans').value = '';
  $('quizCounter').textContent = lesson ? `Question ${i + 1}` : `Question ${i + 1} sur ${qs.length}`;
  $('questionText').textContent = qs[i].q;
  const feedback = qs[i].corrections?.at(-1) || ''; $('quizFeedback').textContent = feedback; $('quizFeedback').hidden = !feedback;
  const source = String(qs[i].source || '').trim(); $('questionSource').textContent = source ? `Référence : ${source}` : ''; $('questionSource').hidden = !source;
  say(qs[i].q);
}
function courseSummaryText() {
  if (lesson) {
    const report = lessonReport();
    return [
      `Parties étudiées : ${lesson.parts.filter(part => part.explanation).map(part => part.title).join(' / ')}`,
      report.mastered.length && `Notions maîtrisées : ${report.mastered.join(' / ')}`,
      report.review.length && `Notions à revoir : ${report.review.join(' / ')}`,
      report.untested.length && `Notions non évaluées : ${report.untested.join(' / ')}`
    ].filter(Boolean).join('\n\n').slice(0, 4000);
  }
  const lines = [];
  if (course) lines.push(String(course).slice(0, 1500));
  if (weak.length) lines.push(`Notions à revoir : ${weak.join(' / ')}`);
  const mastered = qs.filter(q => q.correct && !q.tries).map(q => q.q).filter(Boolean);
  if (mastered.length) lines.push(`Notions maîtrisées : ${mastered.slice(0, 5).join(' / ')}`);
  return lines.join('\n\n').slice(0, 4000);
}
async function saveSessionProgress(status = 'active') {
  const userId = signedInUser?.id;
  if (!sessionId || !userId) return;
  const payload = {
    questions: qs, current_question: status === 'completed' ? qs.length : i,
    score_points: points, weak_topics: weak, session_status: status, updated_at: new Date().toISOString()
  };
  if (status === 'completed') {
    payload.final_score = qs.length ? Math.round(points / qs.length * 100) : null;
    payload.summary = courseSummaryText();
    payload.subject = String(sessionProfileSnapshot?.track || '').trim();
  }
  if (lesson) payload.lesson = lesson;
  const { data, error } = await db.from('study_sessions').update(payload).eq('id', sessionId).eq('user_id', userId).select('final_score').maybeSingle();
  if (error) console.warn('session_progress_save_failed', error.message);
  return error ? null : data;
}
async function grade(answer) {
  const userId = signedInUser?.id, gradedSessionId = sessionId;
  if (!userId || !gradedSessionId) return;
  lock(true); const question = qs[i]; say('Hmm… je vérifie ta réponse avec le cours.');
  try {
    const result = parse(await ai({ action: 'grade', mode: sessionMode, course: lesson ? questionSourceText(question) : course, level, q: question.q, a: question.a, source: question.source || '', answer, last: tries > 0, profile: sessionProfileSnapshot }));
    if (signedInUser?.id !== userId || sessionId !== gradedSessionId) return;
    const correct = result.correct === true;
    const emotion = VOICE_EMOTIONS.includes(result.emotion) ? result.emotion : (correct ? (tries ? 'encouragement' : 'fierte') : (tries > 0 ? 'colere' : 'surprise'));
    say(String(result.message), emotion);
    if (correct) points += tries ? 0.5 : 1; else tries++;
    qs[i] = { ...question, last_answer: answer, correct, tries, ...(lesson ? { corrections: [...(question.corrections || []), String(result.message)] } : {}) };
    if (lesson) weak = lessonReport().review;
    $('quizFeedback').textContent = String(result.message); $('quizFeedback').hidden = false;
    if (correct || tries > 1) {
      if (!lesson && (!correct || tries) && !weak.includes(question.q)) weak.push(question.q);
      $('send').hidden = $('idk').hidden = $('ans').hidden = true; $('next').hidden = false;
      $('next').textContent = lesson ? 'Continuer' : i + 1 < qs.length ? 'Question suivante' : 'Voir mon résultat';
    } else { lock(false); $('idk').disabled = true; $('ans').value = ''; }
    await saveSessionProgress();
  } catch (error) { if (signedInUser?.id === userId && sessionId === gradedSessionId) { fail(error); lock(false); } }
}
// ---- Séance avec le professeur : explication partie par partie, puis évaluation ----
function partText(part) { return lessonText(course, part); }
function allNotions(plan) { return [...new Set(plan.parts.flatMap(part => part.notions))]; }
function resolved(question) { return question.correct === true || question.tries > 1; }
function lessonReport(plan = lesson, questions = qs) {
  const report = { mastered: [], review: [], untested: [] };
  for (const notion of allNotions(plan)) {
    const last = questions.filter(question => resolved(question) && question.notions?.includes(notion)).pop();
    report[!last ? 'untested' : last.correct && !last.tries ? 'mastered' : 'review'].push(notion);
  }
  return report;
}
// Nouvelle évaluation du même cours, sans crédit. S'il reste des notions
// faibles, seules leurs parties et leurs questions sont reprises.
function reviewRound(plan, questions) {
  const { review } = lessonReport(plan, questions), focus = review.length ? review : null;
  const replaced = question => !focus || question.notions?.some(notion => focus.includes(notion));
  const kept = questions.filter(question => !replaced(question));
  const next = { ...plan, focus, past: [...(plan.past || []), ...questions.filter(replaced)], phase: focus ? 'lesson' : 'quiz', current: -1 };
  if (focus) next.current = nextPart(next);
  return { lesson: next, questions: kept, current: kept.length };
}
function nextPart(plan = lesson) {
  return plan.parts.findIndex((part, index) => index > plan.current && (!plan.focus || part.notions.some(notion => plan.focus.includes(notion))));
}
function setTutorBusy(busy, message = '') {
  tutorBusy = busy;
  for (const id of ['lessonSimpler', 'lessonExample', 'lessonContinue', 'lessonReplay']) $(id).disabled = busy;
  $('tutorAsk').disabled = busy || !$('tutorQuestion').value.trim();
  $('tutorStatus').textContent = message;
}
function speakLesson(text, emotion = 'encouragement') {
  mood(emotionMood(emotion));
  speechView = activeSpeechView();
  showSpokenText(text, emotion, { syncToSpeech: true });
  if (voice) voiceAgent.speak(text, emotion).catch(error => console.error('voice_speech_failed', String(error?.message || error)));
}
function openLesson() {
  if (lesson.phase === 'quiz') {
    showView('quiz'); $('quiz').append($('tutorTools')); $('tutorThread').replaceChildren(); setTutorBusy(false);
    return advanceQuiz();
  }
  showView('lesson'); $('lesson').append($('tutorTools')); setTutorBusy(false); renderLesson(true);
}
function tutorTurn(turn) {
  const box = textElement('div', '', 'direct-turn');
  box.append(textElement('p', turn.question || { simpler: 'Explique-moi autrement', example: 'Un autre exemple' }[turn.kind], 'direct-q'), textElement('p', turn.answer, 'direct-a'));
  return box;
}
function renderLesson(speak = false) {
  const part = lesson.parts[lesson.current], content = $('lessonContent');
  $('lessonChoices').hidden = !part?.explanation; $('tutorTools').hidden = false;
  $('lessonHeading').textContent = part ? part.title : lesson.title;
  if (!part) {
    $('lessonStep').textContent = 'Présentation du cours';
    const plan = document.createElement('ol'); plan.append(...lesson.parts.map(item => textElement('li', item.title)));
    content.replaceChildren(textElement('p', lesson.overview), textElement('h3', 'Au programme'), plan);
    if (lesson.unreadable?.length) content.append(textElement('p', `À vérifier dans ton document :\n${lesson.unreadable.join('\n')}`, 'lesson-note'));
    $('tutorThread').replaceChildren();
    $('lessonContinue').textContent = 'Commencer le cours';
    if (speak) speakLesson(lesson.overview);
    return;
  }
  $('lessonStep').textContent = `Partie ${lesson.current + 1} sur ${lesson.parts.length}`;
  $('tutorThread').replaceChildren(...(part.turns || []).map(tutorTurn));
  if (!part.explanation) { content.replaceChildren(); return explainPart('first'); }
  content.replaceChildren(textElement('p', part.explanation));
  $('lessonContinue').textContent = nextPart() < 0 ? 'J’ai compris, passer aux questions' : 'J’ai compris, continuer';
  if (speak) speakLesson(part.explanation);
}
function partOfQuestion(question) { return lesson.parts.find(part => part.notions.some(notion => question?.notions?.includes(notion))) || lesson.parts[0]; }
function questionSourceText(question) {
  return lesson.parts.filter(part => part.notions.some(notion => question.notions?.includes(notion))).map(partText).join('\n\n') || course;
}
async function explainPart(kind, question = '') {
  if (tutorBusy || !lesson) return false;
  const userId = signedInUser?.id, activeSession = sessionId, plan = lesson, inQuiz = plan.phase === 'quiz';
  const part = inQuiz ? partOfQuestion(qs[i]) : plan.parts[plan.current] || plan.parts[0];
  const overview = !inQuiz && plan.current < 0;
  const pending = inQuiz && qs[i] && !resolved(qs[i]) ? qs[i].q : '';
  voiceAgent.clearAudio();
  setTutorBusy(true, kind === 'first' ? 'Tata Prof prépare son explication…' : 'Tata Prof réfléchit…');
  const stale = () => signedInUser?.id !== userId || sessionId !== activeSession || lesson !== plan;
  try {
    const result = parse(await ai({
      action: 'explain', request: kind, question, pending_question: pending, mode: sessionMode, title: plan.title, plan: plan.parts.map(item => item.title),
      part_title: overview ? 'Présentation générale' : part.title, notions: part.notions, part_text: overview ? course.slice(0, 20000) : partText(part),
      previous: [part.explanation, ...(part.turns || []).slice(-2).map(turn => turn.answer)].filter(Boolean).join('\n\n'), profile: sessionProfileSnapshot
    }));
    if (stale()) return false;
    if (kind === 'first') part.explanation = result.answer;
    else {
      const turn = { kind, question, answer: result.answer };
      part.turns = [...(part.turns || []), turn];
      $('tutorThread').append(tutorTurn(turn)); $('tutorThread').lastChild.scrollIntoView({ block: 'nearest' });
    }
    setTutorBusy(false);
    if (kind === 'first') renderLesson();
    speakLesson(result.answer, result.emotion);
    await saveSessionProgress();
    return true;
  } catch (error) {
    if (!stale()) {
      fail(error); setTutorBusy(false, 'La réponse n’est pas arrivée. Ton avancement est gardé.');
      if (kind === 'first') $('lessonContinue').textContent = 'Réessayer l’explication';
    }
    return false;
  }
}
$('lessonContinue').onclick = async () => {
  if (!lesson || tutorBusy) return;
  if (voice) voiceAgent.unlockAudio();
  if (lesson.parts[lesson.current] && !lesson.parts[lesson.current].explanation) return renderLesson();
  const next = nextPart();
  voiceAgent.clearAudio();
  if (next < 0) lesson.phase = 'quiz'; else lesson.current = next;
  saveSessionProgress();
  openLesson(); window.scrollTo({ top: 0, behavior: 'smooth' });
};
$('lessonSimpler').onclick = () => explainPart('simpler');
$('lessonExample').onclick = () => explainPart('example');
$('lessonReplay').onclick = () => { if (!voice) $('voice').click(); voiceAgent.unlockAudio(); const part = lesson?.parts[lesson.current]; if (part?.explanation) speakLesson(part.explanation); };
$('tutorQuestion').oninput = () => { $('tutorAsk').disabled = tutorBusy || !$('tutorQuestion').value.trim(); };
$('tutorAsk').onclick = async () => {
  const question = $('tutorQuestion').value.trim();
  if (!question) return;
  if (voice) voiceAgent.unlockAudio();
  if (await explainPart('question', question)) { $('tutorQuestion').value = ''; $('tutorAsk').disabled = true; }
};
$('tutorVoice').onclick = () => { voiceAgent.clearAudio(); dictateTo('tutorVoice', 'tutorVoiceLabel', 'tutorQuestion', 'Relis ta question puis appuie sur « Poser ma question ».'); };
$('tutorLeave').onclick = async () => {
  voiceAgent.cancelListening(); voiceAgent.clearAudio();
  await saveSessionProgress();
  lesson = null; sessionId = null; setTutorBusy(false); selectFiles([]);
  showView('courses');
};
async function advanceQuiz() {
  const userId = signedInUser?.id, activeSession = sessionId, plan = lesson;
  while (qs[i] && resolved(qs[i])) i++;
  if (qs[i]) return ask();
  $('send').hidden = $('idk').hidden = $('ans').hidden = $('next').hidden = true; $('answerVoice').hidden = true;
  $('quizFeedback').hidden = true; $('quizCounter').textContent = 'Évaluation'; $('questionSource').hidden = true; $('questionText').textContent = 'Tata Prof choisit la suite…';
  $('tutorThread').replaceChildren();
  const notions = plan.focus || allNotions(plan);
  const stale = () => signedInUser?.id !== userId || sessionId !== activeSession || lesson !== plan;
  try {
    const result = parse(await ai({
      action: 'next_question', mode: sessionMode, notions, profile: sessionProfileSnapshot,
      parts: plan.parts.filter(part => part.explanation).map(part => ({ title: part.title, explanation: part.explanation, text: partText(part).slice(0, 20000) })),
      asked: qs.filter(question => question.notions?.some(notion => notions.includes(notion))).map(({ q, correct, tries, notions: covered }) => ({ q, correct, tries, notions: covered })),
      earlier: (plan.past || []).map(question => question.q)
    }));
    if (stale()) return;
    if (result.done) return finishLesson();
    qs.push({ q: result.q, a: result.a, source: result.source, notions: result.notions });
    await saveSessionProgress();
    if (!stale()) ask();
  } catch (error) {
    if (stale()) return;
    fail(error); $('questionText').textContent = 'La question n’est pas arrivée. Ton avancement est gardé.';
    $('next').hidden = false; $('next').textContent = 'Réessayer';
  }
}
function reportList(title, items) {
  if (!items.length) return [];
  const listing = document.createElement('ul'); listing.append(...items.map(item => textElement('li', item)));
  return [textElement('h3', title), listing];
}
async function finishLesson() {
  const userId = signedInUser?.id, finishedId = sessionId, plan = lesson;
  const saved = await saveSessionProgress('completed');
  if (signedInUser?.id !== userId || sessionId !== finishedId) return;
  if (typeof saved?.final_score !== 'number') {
    $('questionText').textContent = 'Ton résultat n’a pas pu être enregistré. Vérifie ta connexion.';
    $('next').hidden = false; $('next').textContent = 'Réessayer'; return;
  }
  const percent = saved.final_score, valid = percent >= 70, report = lessonReport(), right = qs.filter(question => question.correct).length;
  showView('end');
  $('score').textContent = `${percent} %`;
  $('bilan').textContent = `${valid ? 'Cours validé' : 'Cours à améliorer'} — ${qs.length} question${qs.length > 1 ? 's' : ''} : ${right} juste${right > 1 ? 's' : ''}, ${qs.length - right} fausse${qs.length - right > 1 ? 's' : ''}.`;
  const advice = plan.parts.filter(part => part.notions.some(notion => report.review.includes(notion))).map(part => {
    const refs = [...new Set(partText(part).match(/\[(?:Page|Partie|Diapositive) \d+\]/g) || [])];
    return `Relis « ${part.title} »${refs.length ? ` (${refs.join(', ')})` : ''}, puis refais les questions sur ce point.`;
  });
  $('report').replaceChildren(...reportList('Notions maîtrisées', report.mastered), ...reportList('Notions à retravailler', report.review), ...reportList('Notions non évaluées', report.untested), ...reportList('Conseils pour progresser', advice));
  $('reviewWeak').hidden = !report.review.length; $('reviewWeak').onclick = () => restartCourse(finishedId);
  const item = { id: finishedId, title: plan.title, level, subject: sessionProfileSnapshot?.track, created_at: new Date().toISOString(), summary: courseSummaryText(), course_text: course, lesson: plan, questions: [...qs], weak_topics: [...weak], final_score: percent, session_status: 'completed' };
  $('endPdf').hidden = false; $('endPdf').onclick = () => downloadCoursePdf(item);
  db.from('results').insert({ user_id: userId, score: percent, weak: weak.join(' / ') }).then(({ error }) => error && console.error('result_save_failed', error.message));
  say(`Ta compréhension est de ${percent} pour cent. ${valid ? 'Ton cours est validé. Je suis fière de toi !' : 'On va reprendre ensemble les notions à retravailler.'}`, valid ? 'fierte' : 'encouragement');
}
$('send').onclick = () => { const answer = $('ans').value.trim(); if (answer) grade(answer); };
$('idk').onclick = () => grade('Je ne sais pas');
$('next').onclick = async () => {
  const userId = signedInUser?.id, completedSessionId = sessionId;
  if (!userId || !completedSessionId) return;
  if (lesson) return advanceQuiz();
  if (++i < qs.length) {
    await saveSessionProgress();
    if (signedInUser?.id === userId && sessionId === completedSessionId) ask();
    return;
  }
  const percent = Math.round(points / qs.length * 100);
  await saveSessionProgress('completed');
  if (signedInUser?.id !== userId || sessionId !== completedSessionId) return;
  $('quiz').hidden = true; $('end').hidden = false; setNavVisible(false); $('quizCounter').textContent = 'Chapitre terminé';
  $('report').replaceChildren(); $('reviewWeak').hidden = $('endPdf').hidden = true;
  $('score').textContent = `${percent} %`;
  $('bilan').textContent = weak.length ? `À revoir : ${weak.join(' / ')}` : 'Aucune question à revoir.';
  db.from('results').insert({ user_id: userId, score: percent, weak: weak.join(' / ') }).then(({ error }) => error && console.error('result_save_failed', error.message));
  const finishedItem = { id: completedSessionId, summary: courseSummaryText(), course_text: course, weak_topics: [...weak], session_status: 'completed' };
  generateFinishedCourseAudio(finishedItem, userId).then(info => {
    if (!info || signedInUser?.id !== userId) return;
    const cached = courseCache.get(completedSessionId) || myCourses.find(x => x.id === completedSessionId);
    if (cached) { cached.audio_info = info; courseCache.set(completedSessionId, cached); cacheCourses(myCourses.map(x => x.id === completedSessionId ? { ...x, audio_info: info } : x), userId); }
  });
  say(`Ta compréhension est de ${percent} pour cent. ${percent >= 80 ? 'Je suis fière de toi !' : percent >= 50 ? 'C’est un bon début, continuons.' : 'On reprend les notions ensemble.'}`, percent >= 80 ? 'fierte' : 'encouragement');
};
