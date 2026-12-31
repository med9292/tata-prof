# Architecture et design — Tata Prof

## Architecture actuelle

Tata Prof est une PWA JavaScript sans bundler, servie depuis la racine du dépôt. `index.html`, `app.js` et `style.css` portent l’interface; Vercel héberge les fichiers statiques et les routes serveur de `api/`.

`api/ai.js` authentifie l’utilisateur auprès de Supabase, consomme le quota existant, charge un historique limité au compte et appelle **Groq Chat Completions** côté serveur. Le modèle texte par défaut est `openai/gpt-oss-120b`; l’API exige une sortie structurée pour les mini-cours/quiz/corrections et valide les résultats avant de les transmettre au navigateur. Les images et pages scannées utilisent le modèle configurable `GROQ_VISION_MODEL` (par défaut `qwen/qwen3.8-27b`); la disponibilité de ce modèle doit être vérifiée pour la clé du déploiement.

Le navigateur utilise la clé publique Supabase de `config.js`, jamais la clé API Groq. La clé Groq doit être configurée en variable serveur `GROQ_API_KEY`. Les variables `GROQ_MODEL`, `GROQ_VISION_MODEL` et `GROQ_REASONING_EFFORT` permettent d’ajuster les modèles sans modification du code. Les détails sont dans `LISEZMOI.md`.

Supabase conserve les comptes, quotas, séances, messages et résultats avec les politiques RLS déjà présentes dans `supabase.sql`. L’application charge les cours et résultats à partir de ces tables. Les préférences du profil sont temporairement stockées dans `localStorage`, sous une clé associée à l’identifiant du compte; elles ne sont pas synchronisées entre appareils. Les champs dédiés et la reprise au point exact nécessitent une migration Supabase et des tests sur le projet actif.

Le microphone et le dialogue audio temps réel utilisent encore `Gemini Live` via `api/live-token.js`. La clé Gemini demeure nécessaire pour cette fonction seulement. Le dialogue vocal en direct n’est donc pas encore migré vers Groq; la synthèse de texte des réponses affichées conserve aussi le service vocal existant.

## Déploiement

Vercel sert la racine du dépôt, sans étape de compilation. `vercel.json` règle le temps d’exécution de `api/ai.js`. Avant de déployer, configurer les variables d’environnement serveur, confirmer l’accès au projet Supabase actif, puis tester une connexion, une séance par thème, un PDF texte, une page scannée, l’enregistrement d’un résultat et la voix sur un déploiement Preview.

Aucun scénario Make ni aucune connexion Make n’est déclaré dans les fichiers du dépôt inspectés. La configuration de Make n’a pas été modifiée.

## Design

L’interface est mobile-first, avec fond clair chaud, bordeaux profond, touches dorées et avatar Tata Prof réduit. L’accueil présente les trois modes en cartes libellées. La navigation fixe propose Accueil, Mes cours, Progression et Profil; elle inclut des indicateurs d’état de voix et respecte les préférences de réduction des animations.
