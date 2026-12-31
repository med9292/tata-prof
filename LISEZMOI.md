# Tata Prof (Vercel + Supabase + Groq)

## Services utilisés

1. **Groq — mini-cours, quiz, corrections, lecture des photos/pages scannées et recherche Web des thèmes** : `api/ai.js` appelle Chat Completions côté serveur. Qwen 3.8 Vision lit les images; GPT-OSS 120B utilise la recherche intégrée du navigateur pour les thèmes, puis produit le quiz structuré lors d’un second appel. La clé n’est jamais envoyée au navigateur.
2. **Supabase — comptes, quota, séances, résultats, profils et crédits** : `supabase.sql` contient le schéma complet; les migrations versionnées dans `supabase/migrations/` sont la source de suivi des changements appliqués.
3. **Deepgram — dictée de l’élève et voix de Tata Prof** : la route `api/deepgram-transcribe.js` utilise Nova-3 avec détection automatique de langue; `api/deepgram-speak.js` utilise Flux Yasmine (`flux-yasmine-fr`) en français et Flux Hannah en anglais. La dictée est proposée pendant le quiz; l’élève peut relire sa transcription avant de l’envoyer.
4. L’URL et la clé publique Supabase du navigateur restent dans `config.js`; ne jamais y mettre une clé secrète Supabase, Groq ou Deepgram.

## Variables serveur à configurer dans Vercel

- `GROQ_API_KEY` : clé secrète Groq, uniquement dans les variables d’environnement serveur protégées.
- `GROQ_MODEL` : facultatif; par défaut `openai/gpt-oss-120b` pour les mini-cours, questions et corrections.
- `GROQ_VISION_MODEL` : facultatif; par défaut `qwen/qwen3.8-27b` pour les photos et les pages scannées. Vérifier l’accès à ce modèle avant utilisation; la documentation Groq peut le signaler en aperçu.
- `GROQ_REASONING_EFFORT` : facultatif (`low`, `medium` ou `high`); par défaut `medium`.
- `GROQ_SEARCH_MODEL` : facultatif; par défaut `openai/gpt-oss-120b`, qui prend en charge l’outil `browser_search`.
- `DEEPGRAM_API_KEY` : clé secrète Deepgram utilisée uniquement par les fonctions Vercel serveur.
- `SUPABASE_URL` et `SUPABASE_PUBLISHABLE_KEY` : paramètres serveur existants.

Ne jamais ajouter de valeur de clé dans Git, dans `config.js`, dans le navigateur ou dans un fichier de documentation. Après configuration de la clé Groq, vérifier une réponse texte, une génération de quiz et une analyse d’image dans un déploiement Preview avant publication.

## État de la feuille de route

L’accueil propose les modes PDF, photo et thème, avec une navigation mobile pour Accueil, Mes cours, Progression et Profil. Le profil et les préférences sont synchronisés avec Supabase; le Profil affiche l’essai gratuit, le solde, le prix fixe de 300 FCFA, les achats et les mouvements de crédits. Le démarrage des cours appelle `start_course` avec une clé idempotente, et la progression sauvegarde l’étape, les réponses, le score et les notions à revoir.

Les migrations `20261231140452_profiles_credits_and_results` et `20261231140743_add_results_and_ledger_indexes` sont appliquées sur le projet Supabase `nxqswbolglqqqyhqmgjw`. Les commandes d’achat restent en attente : aucun prestataire de paiement n’a été choisi et les crédits ne sont jamais ajoutés sans confirmation serveur vérifiée. Les diagnostics signalent encore la protection des mots de passe compromis désactivée; `create_course_order` et `start_course` sont des RPC `SECURITY DEFINER` intentionnelles, limitées à l’utilisateur authentifié et à ses propres lignes. Un test fonctionnel complet doit encore être fait avec un compte élève authentifié sur le déploiement de test.

## Modèles Groq et documentation

Les modèles par défaut sont configurables afin de pouvoir remplacer un modèle retiré, indisponible ou non autorisé sur la clé du projet. Vérifier la liste actuelle avant déploiement : [modèles Groq](https://console.groq.com/docs/models), [vision Groq](https://console.groq.com/docs/vision), [recherche navigateur Groq](https://console.groq.com/docs/tool-use/built-in-tools/browser-search), [voix Flux Yasmine](https://developers.deepgram.com/docs/flux-tts/voices), [détection de langue Deepgram](https://developers.deepgram.com/docs/language-detection).
