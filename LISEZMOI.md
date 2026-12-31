# Tata Prof (Vercel + Supabase + Groq)

## Services utilisés

1. **Groq — réponses textuelles, mini-cours, quiz, corrections et OCR photo** : la fonction `api/ai.js` appelle l’API Chat Completions depuis le serveur. La clé n’est jamais envoyée au navigateur.
2. **Supabase — comptes, quota, séances, résultats et mémoire** : les tables et protections RLS existantes sont décrites dans `supabase.sql`. Le projet Supabase utilisé par `config.js` doit être actif et accessible.
3. **Gemini Live — microphone et conversation audio en temps réel** : `api/live-token.js` conserve le flux vocal actuel et émet un jeton temporaire. Il utilise toujours `GEMINI_API_KEY`; cette partie n’est pas encore remplacée par Groq.
4. L’URL et la clé publique Supabase du navigateur restent dans `config.js`; ne jamais y mettre une clé secrète Supabase ou Groq.

## Variables serveur à configurer dans Vercel

- `GROQ_API_KEY` : clé secrète Groq, uniquement dans les variables d’environnement serveur protégées.
- `GROQ_MODEL` : facultatif; par défaut `openai/gpt-oss-120b` pour les mini-cours, questions et corrections.
- `GROQ_VISION_MODEL` : facultatif; par défaut `qwen/qwen3.8-27b` pour les photos et les pages scannées. Vérifier l’accès à ce modèle avant utilisation; la documentation Groq peut le signaler en aperçu.
- `GROQ_REASONING_EFFORT` : facultatif (`low`, `medium` ou `high`); par défaut `medium`.
- `SUPABASE_URL` et `SUPABASE_PUBLISHABLE_KEY` : paramètres serveur existants.
- `GEMINI_API_KEY` : requis seulement tant que le flux vocal Gemini Live est conservé.

Ne jamais ajouter de valeur de clé dans Git, dans `config.js`, dans le navigateur ou dans un fichier de documentation. Après configuration de la clé Groq, vérifier une réponse texte, une génération de quiz et une analyse d’image dans un déploiement Preview avant publication.

## État de la feuille de route

L’accueil a été réorganisé en modes PDF, photo et thème, avec une navigation mobile pour Accueil, Mes cours, Progression et Profil. Les listes Mes cours/Progression lisent les tables Supabase existantes. Les préférences du profil sont pour l’instant stockées localement et séparément par identifiant de compte sur l’appareil; elles ne sont pas encore synchronisées entre appareils. Les états vocaux affichés reflètent la connexion réelle au WebSocket.

La base Supabase associée au dépôt n’étant pas visible/active depuis le compte connecté, aucune migration de profil ou de reprise détaillée de séance n’a été appliquée. Le flux vocal temps réel reste Gemini Live jusqu’à une phase dédiée.

## Modèles Groq et documentation

Les modèles par défaut sont configurables afin de pouvoir remplacer un modèle retiré, indisponible ou non autorisé sur la clé du projet. Vérifier la liste actuelle avant déploiement : [modèles Groq](https://console.groq.com/docs/models), [vision Groq](https://console.groq.com/docs/vision), [sorties structurées](https://console.groq.com/docs/structured-outputs).
