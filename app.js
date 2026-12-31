const $ = id => document.getElementById(id);
const QUESTION_COUNT = 10;
let files = [], course = '', qs = [], i = 0, tries = 0, points = 0, weak = [], voice = true, level = '', sessionId = null, signedInUser = null, sessionMode = 'topic';
const PAGE_VIEWS = ['home', 'courses', 'progress', 'profile'];
const ALL_PAGES = [...PAGE_VIEWS, 'quiz', 'end', 'direct'];
const courseCache = new Map();
let accountWallet = null, pendingStart = null, pendingOrderKey = null, sessionProfileSnapshot = {};
let directTurns = [], directRemaining = null;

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
function say(text, expression = '') {
  if (!signedInUser) {
    const feedback = $('authFeedback');
    if (feedback) { feedback.textContent = String(text); feedback.hidden = false; }
    return;
  }
  const emotion = expressionToEmotion(expression);
  mood(emotionMood(emotion) || expression);
  $('cap').textContent = '';
  String(text).split(' ').forEach((word, index) => {
    const element = document.createElement(index % 4 === 1 ? 'b' : 'span');
    element.textContent = `${word} `; $('cap').append(element);
  });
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
function currentProfile() {
  return {
    display_name: $('profileName').value.trim(),
    gender: ['homme', 'femme'].includes($('profileGender')?.value) ? $('profileGender').value : '',
    language: $('profileLanguage').value || 'Français',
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
async function ai(body) {
  const { data } = await db.auth.getSession();
  const profile = body.profile || currentProfile();
  const requestBody = { ...body, profile, session_id: body.session_id || sessionId };
  const response = await fetch('/api/ai', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader(data.session) },
    body: JSON.stringify(requestBody)
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw { code: result.error || 'ia' };
  return result.text;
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
  $('profileLanguage').value = profile.language || 'Français';
  $('profileCountry').value = profile.country || 'Sénégal';
  $('profileLevel').value = profile.level || 'Lycée';
  $('profileClass').value = profile.class_name || '';
  $('profileTrack').value = profile.track || '';
  $('welcomeTitle').textContent = agreedWelcome(profile);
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
  $('freeTrialStatus').textContent = wallet?.free_experience_used ? 'Ton expérience gratuite a déjà été utilisée.' : 'Ta première séance complète est offerte.';
}
function renderHistory(container, rows, emptyText, titleFor, detailFor) {
  container.replaceChildren();
  if (!rows?.length) {
    const empty = document.createElement('p'); empty.className = 'empty-state'; empty.textContent = emptyText; container.append(empty); return;
  }
  rows.forEach(row => {
    const card = document.createElement('article'); card.className = 'data-card';
    const title = document.createElement('h3'); title.textContent = titleFor(row);
    const detail = document.createElement('p'); detail.textContent = detailFor(row);
    const date = document.createElement('p'); date.textContent = formatDate(row.created_at);
    card.append(title, detail, date); container.append(card);
  });
}
async function loadAccountData() {
  if (!signedInUser) return;
  const userId = signedInUser.id;
  const [walletResult, ordersResult, ledgerResult] = await Promise.all([
    db.from('course_wallets').select('credits_balance,free_experience_used,updated_at').eq('user_id', userId).maybeSingle(),
    db.from('course_orders').select('id,courses_count,amount_fcfa,status,created_at,paid_at').eq('user_id', userId).order('created_at', { ascending: false }).limit(20),
    db.from('course_ledger').select('delta,entry_type,created_at,metadata').eq('user_id', userId).order('created_at', { ascending: false }).limit(30)
  ]);
  if (signedInUser?.id !== userId) return;
  if (walletResult.error) $('walletStatus').textContent = 'Impossible de charger le solde pour le moment.';
  else { renderWallet(walletResult.data || { credits_balance: 0, free_experience_used: false }); $('walletStatus').textContent = ''; }
  const orderStates = { pending: 'En attente de paiement', paid: 'Paiement confirmé', failed: 'Échec du paiement', cancelled: 'Commande annulée', refunded: 'Remboursée' };
  renderHistory($('purchaseHistory'), ordersResult.error ? [] : ordersResult.data, ordersResult.error ? 'Impossible de charger les achats pour le moment.' : 'Aucun achat pour le moment.', row => `${row.courses_count} cours · ${formatMoney(row.amount_fcfa)}`, row => orderStates[row.status] || row.status);
  const ledgerLabels = { free_experience: 'Première expérience gratuite', course_consumption: 'Cours lancé', purchase: 'Crédits achetés', refund: 'Remboursement', adjustment: 'Ajustement du solde' };
  renderHistory($('creditHistory'), ledgerResult.error ? [] : ledgerResult.data, ledgerResult.error ? 'Impossible de charger l’historique pour le moment.' : 'Aucun mouvement de crédits pour le moment.', row => ledgerLabels[row.entry_type] || 'Mouvement de crédits', row => row.delta > 0 ? `+${row.delta} crédit(s)` : row.delta < 0 ? `${row.delta} crédit` : '0 crédit · séance gratuite');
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
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) { $('orderStatus').textContent = 'Choisis une quantité valide, entre 1 et 100 cours.'; return; }
  $('prepareOrder').disabled = true;
  try {
    pendingOrderKey ||= makeIdempotencyKey('order');
    const { data, error } = await db.rpc('create_course_order', { p_courses_count: quantity, p_idempotency_key: pendingOrderKey });
    if (error) throw error;
    if (signedInUser?.id !== userId) return;
    $('orderStatus').textContent = `Commande de ${data.courses_count} cours créée pour ${formatMoney(data.amount_fcfa)}. Paiement non configuré : aucun crédit ne sera ajouté avant une confirmation vérifiée.`;
    await loadAccountData();
  } catch (error) {
    if (signedInUser?.id !== userId) return;
    $('orderStatus').textContent = 'Impossible de préparer la commande. Réessaie avec une connexion stable.';
    console.error('course_order_failed', String(error?.message || error));
  } finally { $('prepareOrder').disabled = false; }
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
  pendingStart = null; showView('quiz'); ask(); return true;
}
async function prepareAndStartSession({ title, level: courseLevel, course: courseText, questions, mode, profile, userId = signedInUser?.id }) {
  if (!userId || signedInUser?.id !== userId) return false;
  const { data, error } = await db.from('study_sessions').insert({
    user_id: userId, title, level: courseLevel, course_text: courseText, session_mode: mode, profile_snapshot: profile,
    question_count: questions.length, questions, current_question: 0, score_points: 0, weak_topics: [], session_status: 'preparing'
  }).select('id').single();
  if (error) throw error;
  if (signedInUser?.id !== userId) return false;
  pendingStart = { id: data.id, title, level: courseLevel, course: courseText, questions, sessionMode: mode, profile, userId, currentQuestion: 0, scorePoints: 0, weakTopics: [] };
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
updateOrderTotal();

function setNavVisible(visible) { $('bottomNav').hidden = !visible; }
function showView(view) {
  if (!signedInUser) {
    $('app').dataset.authState = 'signed-out';
    $('login').hidden = false;
    for (const page of ALL_PAGES) $(page).hidden = true;
    setNavVisible(false);
    return false;
  }
  const target = ALL_PAGES.includes(view) ? view : 'home';
  for (const page of ALL_PAGES) $(page).hidden = page !== target;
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

async function loadCourses() {
  const userId = signedInUser?.id;
  if (!userId) return;
  const list = $('coursesList'); list.replaceChildren(); courseCache.clear();
  const { data, error } = await db.from('study_sessions').select('id,title,level,created_at,session_status').eq('user_id', userId).order('created_at', { ascending: false }).limit(30);
  if (signedInUser?.id !== userId) return;
  if (error) { list.innerHTML = '<p class="empty-state">Impossible de charger tes cours pour le moment.</p>'; return; }
  if (!data?.length) { list.innerHTML = '<p class="empty-state">Tes séances enregistrées apparaîtront ici après ta première révision.</p>'; return; }
  data.forEach(item => {
    courseCache.set(item.id, item);
    const card = document.createElement('article'); card.className = 'data-card';
    const title = document.createElement('h3'); title.textContent = item.title || 'Révision';
    const meta = document.createElement('p'); meta.textContent = `${item.level || 'Niveau non précisé'} · ${item.created_at ? new Date(item.created_at).toLocaleDateString('fr-FR') : 'Date inconnue'}`;
    const action = document.createElement('button'); action.type = 'button'; action.className = 'list-action'; action.textContent = item.session_status === 'active' || item.session_status === 'preparing' ? 'Reprendre la séance' : 'Recommencer le quiz';
    action.addEventListener('click', () => restartCourse(item.id));
    card.append(title, meta, action); list.append(card);
  });
}
async function restartCourse(id) {
  const userId = signedInUser?.id;
  if (!userId) return;
  // Reprise d'une séance déjà commencée : ne jamais redire la salutation d'accueil.
  voiceAgent.clearAudio();
  const { data: item, error } = await db.from('study_sessions').select('id,title,level,course_text,session_mode,profile_snapshot,question_count,questions,current_question,score_points,weak_topics,session_status').eq('id', id).eq('user_id', userId).single();
  if (signedInUser?.id !== userId) return;
  if (error || !item?.course_text) return say('Ce cours ne contient pas encore de texte à réviser.');
  $('coursesList').setAttribute('aria-busy', 'true');
  try {
    const storedQuestions = Array.isArray(item.questions) ? item.questions : [];
    const restoredMode = item.session_mode || 'document', restoredProfile = item.profile_snapshot || currentProfile();
    const restoredLevel = item.level || restoredProfile.level || 'Lycée';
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
class DeepgramVoice {
  constructor() { this.audio = null; this.source = null; this.requestId = 0; this.recorder = null; this.stream = null; this.chunks = []; }
  unlockAudio() {
    try {
      if (!this.audio) this.audio = new (window.AudioContext || window.webkitAudioContext)();
      if (this.audio.state === 'suspended') this.audio.resume().catch(() => {});
    } catch (error) { console.warn('audio_context_unavailable', String(error?.message || error)); }
  }
  stopPlayback() {
    if (this.source) { try { this.source.stop(); } catch {} this.source = null; }
    $('app').classList.remove('talk');
  }
  clearAudio() { this.requestId++; this.stopPlayback(); window.speechSynthesis?.cancel(); }
  async speak(text, emotion = 'neutre') {
    if (!voice || !String(text || '').trim()) return;
    const requestId = ++this.requestId; this.stopPlayback();
    const profile = currentProfile();
    const voiceEmotion = validEmotion(emotion);
    if (!['Français', 'English'].includes(profile.language)) return this.speakWithBrowser(text, profile.language, voiceEmotion);
    try {
      const { data } = await db.auth.getSession(); if (!data.session) throw new Error('auth');
      const response = await fetch('/api/deepgram-speak', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeader(data.session) },
        body: JSON.stringify({ text: String(text).slice(0, 3000), language: profile.language, emotion: voiceEmotion })
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        if (result.error === 'voice_language_unsupported') return this.speakWithBrowser(text, profile.language, voiceEmotion);
        throw new Error(result.error || 'deepgram_tts');
      }
      const buffer = await response.arrayBuffer();
      if (requestId !== this.requestId || !voice) return;
      this.unlockAudio(); if (!this.audio) throw new Error('audio_context_unavailable');
      const decoded = await this.audio.decodeAudioData(buffer);
      if (requestId !== this.requestId || !voice) return;
      const source = this.audio.createBufferSource(); source.buffer = decoded; source.connect(this.audio.destination);
      source.onended = () => { if (this.source === source) this.stopPlayback(); };
      this.source = source; source.start(); $('app').classList.add('talk');
      setVoiceStatus(`Voix Deepgram ${profile.language === 'Français' ? 'Flux · Yasmine' : 'Flux · Hannah'} active`, 'connected');
    } catch (error) {
      if (requestId === this.requestId) {
        console.error('deepgram_tts_failed', String(error?.message || error));
        setVoiceStatus('Voix Deepgram indisponible; le texte reste affiché.', 'error');
      }
    }
  }
  speakWithBrowser(text, language, emotion = 'neutre') {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      setVoiceStatus('La voix Deepgram ne prend pas en charge cette langue.', 'error'); return;
    }
    const utterance = new SpeechSynthesisUtterance(String(text).slice(0, 3000));
    utterance.lang = ({ العربية: 'ar', Wolof: 'wo-SN' })[language] || language;
    const delivery = { neutre: { pitch: 1, rate: 1 }, encouragement: { pitch: 1.08, rate: 1.02 }, fierte: { pitch: 1.18, rate: 1.05 }, surprise: { pitch: 1.32, rate: 1.1 }, colere: { pitch: 0.88, rate: 1.14 } }[validEmotion(emotion)];
    utterance.pitch = delivery.pitch; utterance.rate = delivery.rate;
    utterance.onstart = () => setVoiceStatus('Voix du navigateur · Deepgram ne prend pas encore en charge cette langue.', 'connected');
    utterance.onerror = () => setVoiceStatus('Synthèse vocale indisponible pour cette langue.', 'error');
    window.speechSynthesis.cancel(); window.speechSynthesis.speak(utterance);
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
$('out').onclick = async () => { voiceAgent.cancelListening(); voiceAgent.clearAudio(); await db.auth.signOut(); };
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');

function clearPersonalUi() {
  files = []; course = ''; qs = []; i = 0; tries = 0; points = 0; weak = []; level = '';
  sessionId = null; sessionMode = 'topic'; sessionProfileSnapshot = {}; pendingStart = null; pendingOrderKey = null; accountWallet = null;
  courseCache.clear(); applyProfile({});
  for (const page of ALL_PAGES) $(page).hidden = true;
  setNavVisible(false);
  $('names').textContent = ''; $('file').value = ''; $('camera').value = ''; $('directQuestion').value = ''; $('directFollowup').value = ''; $('directThread').replaceChildren(); directTurns = []; directRemaining = null; updateDirectQuota();
  $('courseQuantity').value = '1'; updateOrderTotal(); updateCourseInputs();
  $('quizCounter').textContent = ''; $('questionText').textContent = ''; $('questionSource').textContent = ''; $('questionSource').hidden = true; $('ans').value = '';
  $('answerVoice').classList.remove('listening'); const micReset = $('answerVoiceLabel'); if (micReset) micReset.textContent = 'Parler à Tata Prof'; $('answerVoice').disabled = false;
  $('lessonText').textContent = ''; $('lessonPanel').open = false; $('lessonPanel').hidden = true;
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
    try { await loadProfile(user.id); await loadAccountData(); }
    catch (error) { console.warn('profile_load_failed', String(error?.message || error)); }
  }, 0);
});

function updateCourseInputs() {
  $('names').textContent = files.map(file => file.name).join(', ');
  $('go').disabled = !files.length;
}
$('file').onchange = event => { files = [...event.target.files]; updateCourseInputs(); event.target.value = ''; };
$('camera').onchange = event => { if (event.target.files?.length) files = [...files, ...event.target.files]; updateCourseInputs(); event.target.value = ''; };
$('cameraButton').onclick = () => $('camera').click();
$('directQuestion').addEventListener('input', () => { $('askDirect').disabled = !$('directQuestion').value.trim(); });
$('directFollowup').addEventListener('input', () => { $('askFollowup').disabled = !$('directFollowup').value.trim(); });
$('again').addEventListener('click', () => {
  files = []; $('camera').value = ''; $('lessonPanel').hidden = true; $('lessonPanel').open = false;
  sessionId = null; $('names').textContent = ''; updateCourseInputs(); showView('home');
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
async function readCourse(userId = signedInUser?.id) {
  if (!userId || signedInUser?.id !== userId) return '';
  let text = '', images = [];
  const topic = '';
  for (const file of files) {
    if (signedInUser?.id !== userId) return '';
    if (file.type === 'application/pdf') {
      const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
      for (let pageNumber = 1; pageNumber <= Math.min(pdf.numPages, 40); pageNumber++) {
        const page = await pdf.getPage(pageNumber), pageText = (await page.getTextContent()).items.map(item => item.str).join(' ').trim();
        if (pageText.length > 80) text += `[Page ${pageNumber}]\n${pageText}\n\n`;
        else if (images.length < 12) {
          const viewport = page.getViewport({ scale: 1.6 }), canvas = document.createElement('canvas');
          canvas.width = viewport.width; canvas.height = viewport.height;
          await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
          const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.85));
          if (blob) images.push({ file: blob, page: pageNumber, label: `Page ${pageNumber}` });
        }
      }
    } else images.push({ file, page: '', label: file.name || 'Photo envoyée' });
  }
  for (let index = 0; index < images.length; index++) {
    if (signedInUser?.id !== userId) return '';
    const image = images[index];
    const imageData = await toJpeg(image.file);
    if (signedInUser?.id !== userId) return '';
    const transcribed = await ai({ action: 'transcribe', mode: 'photo', image: imageData, page: image.page, profile: sessionProfileSnapshot });
    if (signedInUser?.id !== userId) return '';
    text += `[${image.label}]\n${transcribed}\n\n`;
  }
  return text.slice(0, 60000);
}


function updateDirectQuota() {
  const el = $('directQuota'); if (!el) return;
  if (directRemaining === null || directRemaining === undefined) { el.textContent = ''; return; }
  const n = Number(directRemaining);
  el.textContent = n > 0 ? `Plus que ${n} question${n > 1 ? 's' : ''} indépendante${n > 1 ? 's' : ''} dans ce pack de 5. Les précisions sur une réponse ne comptent pas.` : 'Ton pack de 5 questions est épuisé. Les précisions sur la dernière réponse restent possibles.';
}
function renderDirectTurn(turn) {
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
    const result = parse(await ai({ action: 'direct', question: question.trim(), clarification, profile: currentProfile() }));
    if (signedInUser?.id !== userId) return;
    if (!result || typeof result.answer !== 'string' || !result.answer.trim()) throw new Error('direct_response');
    const turn = { question: question.trim(), answer: result.answer, kind: result.kind === 'clarification' ? 'clarification' : 'question' };
    directTurns.push(turn); renderDirectTurn(turn);
    if (result.remaining !== undefined && result.remaining !== null) directRemaining = result.remaining;
    updateDirectQuota();
    $('directStatus').textContent = '';
    say(result.answer, VOICE_EMOTIONS.includes(result.emotion) ? result.emotion : 'encouragement');
  } catch (error) {
    if (signedInUser?.id !== userId) return;
    if (error?.code === 'insufficient_credits' || error?.code === 'quota') { $('directStatus').textContent = 'Ton pack de questions est épuisé. Un crédit = 1 cours complet ou 5 questions indépendantes.'; showInsufficientCredits(); }
    else if (error?.code === 'insufficient_direct_questions') { $('directStatus').textContent = 'Ton pack de 5 questions indépendantes est épuisé. Les demandes de précision sur la dernière réponse restent gratuites.'; }
    else { $('directStatus').textContent = 'Impossible de répondre pour le moment. Réessaie dans quelques instants.'; console.error('direct_question_failed', String(error?.code || error)); }
  }
}
$('askDirect').onclick = async () => {
  const question = $('directQuestion').value.trim();
  if (!question) return;
  $('directQuestion').value = ''; $('askDirect').disabled = true;
  showView('direct');
  await askDirectQuestion(question);
};
$('askFollowup').onclick = async () => {
  const question = $('directFollowup').value.trim();
  if (!question) return;
  $('directFollowup').value = ''; $('askFollowup').disabled = true;
  await askDirectQuestion(question, { clarification: true });
};
$('directBack').onclick = () => showView('home');
async function dictateTo(buttonId, labelId, fieldId, doneMessage) {
  try { await voiceAgent.startListening({ buttonId, labelId, fieldId, idleLabel: 'Dicter', doneMessage }); }
  catch (error) {
    console.warn('dictation_unavailable', String(error?.message || error));
    setVoiceStatus(error?.name === 'NotAllowedError' ? 'Autorise l’accès au microphone puis réessaie.' : 'Microphone indisponible dans ce navigateur.', 'error');
  }
}
$('directQuestionVoice').onclick = () => dictateTo('directQuestionVoice', 'directQuestionVoiceLabel', 'directQuestion', 'Relis ta question puis appuie sur « Obtenir ma réponse ».');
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
  $('go').disabled = true; level = savedProfile.level;
  sessionMode = files.some(file => file.type.startsWith('image/')) && !files.some(file => file.type === 'application/pdf') ? 'photo' : 'document';
  sessionProfileSnapshot = { ...savedProfile, level };
  try {
    $('lessonPanel').hidden = true; $('lessonPanel').open = false;
    say('Je lis ton cours. Je n’utiliserai que les éléments visibles ou lisibles.');
    course = await readCourse(userId); if (signedInUser?.id !== userId) return;
    if (!course.trim()) throw new Error('empty_course');
    qs = parse(await ai({ action: 'questions', mode: sessionMode, course, level, n: QUESTION_COUNT, profile: sessionProfileSnapshot }));
    if (signedInUser?.id !== userId) return;
    const title = (files.map(file => file.name).join(', ') || 'Révision').slice(0, 120);
    if (!Array.isArray(qs) || !qs.length) throw new Error('empty_questions');
    if (signedInUser?.id !== userId) return;
    await prepareAndStartSession({ title, level, course, questions: qs, mode: sessionMode, profile: sessionProfileSnapshot, userId });
  } catch (error) { if (signedInUser?.id === userId) fail(error); }
  finally { $('go').disabled = !pendingStart && !files.length; }
};
function lock(locked) { $('send').disabled = $('idk').disabled = locked; }
function ask() {
  tries = Number(qs[i]?.tries) || 0; lock(false); $('send').hidden = $('idk').hidden = $('ans').hidden = false; $('next').hidden = true; $('ans').value = '';
  $('quizCounter').textContent = `Question ${i + 1} sur ${qs.length}`;
  $('questionText').textContent = qs[i].q;
  const source = String(qs[i].source || '').trim(); $('questionSource').textContent = source ? `Référence : ${source}` : ''; $('questionSource').hidden = !source;
  say(qs[i].q);
}
async function saveSessionProgress(status = 'active') {
  const userId = signedInUser?.id;
  if (!sessionId || !userId) return;
  const { error } = await db.from('study_sessions').update({
    questions: qs, current_question: status === 'completed' ? qs.length : i,
    score_points: points, weak_topics: weak, session_status: status, updated_at: new Date().toISOString()
  }).eq('id', sessionId).eq('user_id', userId);
  if (error) console.warn('session_progress_save_failed', error.message);
}
async function grade(answer) {
  const userId = signedInUser?.id, gradedSessionId = sessionId;
  if (!userId || !gradedSessionId) return;
  lock(true); const question = qs[i]; say('Hmm… je vérifie ta réponse avec le cours.');
  try {
    const result = parse(await ai({ action: 'grade', mode: sessionMode, course, level, q: question.q, a: question.a, source: question.source || '', answer, last: tries > 0, profile: sessionProfileSnapshot }));
    if (signedInUser?.id !== userId || sessionId !== gradedSessionId) return;
    const correct = result.correct === true;
    const emotion = VOICE_EMOTIONS.includes(result.emotion) ? result.emotion : (correct ? (tries ? 'encouragement' : 'fierte') : (tries > 0 ? 'colere' : 'surprise'));
    say(String(result.message), emotion);
    if (correct) points += tries ? 0.5 : 1; else tries++;
    qs[i] = { ...question, last_answer: answer, correct, tries };
    if (correct || tries > 1) {
      if ((!correct || tries) && !weak.includes(question.q)) weak.push(question.q);
      $('send').hidden = $('idk').hidden = $('ans').hidden = true; $('next').hidden = false;
      $('next').textContent = i + 1 < qs.length ? 'Question suivante' : 'Voir mon résultat';
    } else { lock(false); $('idk').disabled = true; $('ans').value = ''; }
    await saveSessionProgress();
  } catch (error) { if (signedInUser?.id === userId && sessionId === gradedSessionId) { fail(error); lock(false); } }
}
$('send').onclick = () => { const answer = $('ans').value.trim(); if (answer) grade(answer); };
$('idk').onclick = () => grade('Je ne sais pas');
$('next').onclick = async () => {
  const userId = signedInUser?.id, completedSessionId = sessionId;
  if (!userId || !completedSessionId) return;
  if (++i < qs.length) {
    await saveSessionProgress();
    if (signedInUser?.id === userId && sessionId === completedSessionId) ask();
    return;
  }
  const percent = Math.round(points / qs.length * 100);
  await saveSessionProgress('completed');
  if (signedInUser?.id !== userId || sessionId !== completedSessionId) return;
  $('quiz').hidden = true; $('end').hidden = false; setNavVisible(false); $('quizCounter').textContent = 'Chapitre terminé';
  $('score').textContent = `${percent} %`;
  $('bilan').textContent = weak.length ? `À revoir : ${weak.join(' / ')}` : 'Aucune question à revoir.';
  db.from('results').insert({ user_id: userId, score: percent, weak: weak.join(' / ') }).then(({ error }) => error && console.error('result_save_failed', error.message));
  say(`Ta compréhension est de ${percent} pour cent. ${percent >= 80 ? 'Je suis fière de toi !' : percent >= 50 ? 'C’est un bon début, continuons.' : 'On reprend les notions ensemble.'}`, percent >= 80 ? 'fierte' : 'encouragement');
};
