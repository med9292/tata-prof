# Tata Prof (Vercel + Supabase + Groq/Gemini)

## Services utilisés

1. **Groq principal, Gemini secours — mini-cours, quiz, corrections, lecture des photos/pages scannées et thèmes** : `api/ai.js` essaie Groq en premier et passe à Gemini si Groq est indisponible, limité ou renvoie une réponse inutilisable. Gemini peut aussi lire les images et utiliser Google Search grounding avec citations quand la recherche Groq échoue. Les sorties JSON sont validées côté serveur, notamment le quiz de 10 questions. Les clés ne sont jamais envoyées au navigateur.
2. **Supabase — comptes, quota, séances, résultats, profils et crédits** : `supabase.sql` contient le schéma complet; les migrations versionnées dans `supabase/migrations/` sont la source de suivi des changements appliqués.
3. **Deepgram — uniquement les fonctions audio** : `api/deepgram-transcribe.js` utilise Nova-3 avec détection automatique de langue; `api/deepgram-speak.js` utilise Flux Yasmine (`flux-yasmine-fr`) en français et Flux Hannah en anglais. La dictée est proposée pendant le quiz; l’élève peut relire sa transcription avant de l’envoyer. Deepgram ne remplace pas Groq/Gemini pour le raisonnement, les photos ou les cours.
4. L’URL et la clé publique Supabase du navigateur restent dans `config.js`; ne jamais y mettre une clé secrète Supabase, Groq ou Deepgram.

## Variables serveur à configurer dans Vercel

- `GROQ_API_KEY` : clé secrète Groq, uniquement dans les variables d’environnement serveur protégées.
- `GROQ_MODEL` : facultatif; par défaut `openai/gpt-oss-120b` pour les mini-cours, questions et corrections.
- `GROQ_VISION_MODEL` : facultatif; par défaut `qwen/qwen3.8-27b` pour les photos et les pages scannées. Vérifier l’accès à ce modèle avant utilisation; la documentation Groq peut le signaler en aperçu.
- `GROQ_REASONING_EFFORT` : facultatif (`low`, `medium` ou `high`); par défaut `medium`.
- `GROQ_SEARCH_MODEL` : facultatif; par défaut `openai/gpt-oss-120b`, qui prend en charge l’outil `browser_search`.
- `GEMINI_API_KEY` : clé secrète Gemini côté serveur, nécessaire au secours lorsque Groq échoue.
- `GEMINI_MODEL` : facultatif; par défaut `gemini-2.5-flash`.
- `DEEPGRAM_API_KEY` : clé secrète Deepgram utilisée uniquement par les fonctions Vercel serveur.
- `SUPABASE_URL` et `SUPABASE_PUBLISHABLE_KEY` : paramètres serveur existants.

Ne jamais ajouter de valeur de clé dans Git, dans `config.js`, dans le navigateur ou dans un fichier de documentation. Avant publication en Production, configurer une clé Groq renouvelée/valide et `DEEPGRAM_API_KEY` pour Production; ne pas promouvoir une clé Groq temporaire. Vérifier sur Preview les réponses texte, les quiz, la recherche avec citations, la lecture d’image, la dictée et la voix, puis contrôler les mêmes fonctions sur l’URL Production après déploiement. Si Groq échoue, Gemini doit rester opérationnel; si Deepgram manque, l’audio n’est pas entièrement configuré.

## État de la feuille de route

L’accueil propose les modes PDF, photo et thème, avec une navigation mobile pour Accueil, Mes cours, Progression et Profil. Le profil et les préférences sont synchronisés avec Supabase; le Profil affiche l’essai gratuit, le solde, le prix fixe de 300 FCFA, les achats et les mouvements de crédits. Le démarrage des cours appelle `start_course` avec une clé idempotente, et la progression sauvegarde l’étape, les réponses, le score et les notions à revoir.

Les migrations `20261231140452_profiles_credits_and_results` et `20261231140743_add_results_and_ledger_indexes` sont appliquées sur le projet Supabase `nxqswbolglqqqyhqmgjw`. Les commandes d’achat restent en attente : aucun prestataire de paiement n’a été choisi et les crédits ne sont jamais ajoutés sans confirmation serveur vérifiée. Les diagnostics signalent encore la protection des mots de passe compromis désactivée; `create_course_order` et `start_course` sont des RPC `SECURITY DEFINER` intentionnelles, limitées à l’utilisateur authentifié et à ses propres lignes. Un test fonctionnel complet doit encore être fait avec un compte élève authentifié sur le déploiement de test.

## Une leçon par crédit

L’élève peut photographier jusqu’à 12 pages d’une même leçon pour un seul crédit. Avant le cours, l’action `lessons` de `api/ai.js` repère les leçons du document (PDF ou photos). S’il y en a plusieurs, l’élève en choisit une et seul le texte de cette leçon est utilisé. Le crédit n’est débité qu’au démarrage du cours par `start_course`.

## Séance avec le professeur

Un PDF ou des photos suivent le même parcours, enregistré dans `study_sessions.lesson` :

1. `plan` découpe la leçon en parties et liste leurs notions. Le crédit est débité ensuite par `start_course`.
2. `explain` enseigne une partie, la reformule, donne un exemple ou répond à une question de l’élève.
3. `next_question` choisit la question suivante ou termine l’évaluation. Aucun nombre de questions n’est imposé.
4. Le déclencheur `score_lesson_session` calcule le score dans la base. Le cours est validé à partir de 70 %.

Revoir les notions faibles reprend la même séance, sans nouveau crédit. Les cours créés avant ce parcours (`lesson` vide) gardent leur quiz.

## Modèles Groq et documentation

Les modèles par défaut sont configurables afin de pouvoir remplacer un modèle retiré, indisponible ou non autorisé sur la clé du projet. Vérifier la liste actuelle avant déploiement : [modèles Groq](https://console.groq.com/docs/models), [vision Groq](https://console.groq.com/docs/vision), [recherche navigateur Groq](https://console.groq.com/docs/tool-use/built-in-tools/browser-search), [voix Flux Yasmine](https://developers.deepgram.com/docs/flux-tts/voices), [détection de langue Deepgram](https://developers.deepgram.com/docs/language-detection).
