# Architecture et design — Tata Prof

## Architecture actuelle

Tata Prof est une PWA JavaScript sans bundler, servie depuis la racine du dépôt. `index.html`, `app.js` et `style.css` portent l’interface; Vercel héberge les fichiers statiques et les routes serveur de `api/`.

`api/ai.js` authentifie l’utilisateur auprès de Supabase, consomme le quota existant, charge un historique limité au compte et appelle **Groq Chat Completions** côté serveur. Les images de photos et les pages PDF scannées utilisent `qwen/qwen3.8-27b`. Pour un thème, l’API fait d’abord une recherche Web avec l’outil `browser_search` de GPT-OSS 120B (incompatible avec les sorties structurées), puis génère dans un second appel un mini-cours sourcé et un quiz JSON de 10 questions. Les PDF texte sont extraits localement avec PDF.js; les pages scannées et photos passent par Groq Vision.

Le navigateur utilise la clé publique Supabase de `config.js`, jamais les clés API Groq ou Deepgram. `GROQ_API_KEY` et `DEEPGRAM_API_KEY` doivent être configurées dans les variables protégées Vercel pour chacun des environnements utilisés. `GROQ_MODEL`, `GROQ_VISION_MODEL`, `GROQ_SEARCH_MODEL` et `GROQ_REASONING_EFFORT` permettent d’ajuster les modèles. Les détails sont dans `LISEZMOI.md`.

Supabase conserve les comptes, quotas, séances, messages et résultats avec les politiques RLS déjà présentes dans `supabase.sql`. L’application charge les cours et résultats à partir de ces tables. Les préférences du profil sont temporairement stockées dans `localStorage`, sous une clé associée à l’identifiant du compte; elles ne sont pas synchronisées entre appareils. Les champs dédiés et la reprise au point exact nécessitent une migration Supabase et des tests sur le projet actif.

La dictée s’effectue pendant le quiz par enregistrement du navigateur puis envoi sécurisé à `api/deepgram-transcribe.js`; Deepgram Nova-3 tente de détecter automatiquement la langue. La synthèse vocale passe par `api/deepgram-speak.js` et l’endpoint Flux TTS `/v2/speak`, avec la voix `flux-yasmine-fr` en français et `flux-hannah-en` en anglais. Pour les autres langues du profil, le navigateur est utilisé en repli lorsqu’il dispose d’une voix. Les clés restent côté serveur. L’ancienne route Gemini Live n’est plus utilisée par le navigateur.

## Déploiement

Vercel sert la racine du dépôt, sans étape de compilation. `vercel.json` règle le temps d’exécution de `api/ai.js` et des deux routes Deepgram. Avant publication, configurer `GROQ_API_KEY` et `DEEPGRAM_API_KEY` au minimum en Preview, puis tester une connexion, un thème avec recherche Web, un PDF texte, une page scannée, la dictée et la voix Yasmine sur un déploiement Preview.

Aucun scénario Make ni aucune connexion Make n’est déclaré dans les fichiers du dépôt inspectés. La configuration de Make n’a pas été modifiée.

## Design

L’interface est mobile-first, avec fond clair chaud, bordeaux profond, touches dorées et avatar Tata Prof réduit. L’accueil présente les trois modes en cartes libellées. La navigation fixe propose Accueil, Mes cours, Progression et Profil; elle inclut des indicateurs d’état de voix et respecte les préférences de réduction des animations.
