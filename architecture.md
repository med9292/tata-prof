# Architecture et design — Tata Prof

## Architecture actuelle

Tata Prof est une PWA JavaScript sans bundler, servie depuis la racine du dépôt. `index.html`, `app.js` et `style.css` portent l’interface; Vercel héberge les fichiers statiques et les routes serveur de `api/`.

`api/ai.js` authentifie l’utilisateur auprès de Supabase, consomme le quota existant et charge un historique limité au compte. **Groq est le fournisseur principal; Gemini est le secours** si Groq est limité, indisponible ou produit une réponse non exploitable. Les images passent d’abord par Groq Vision puis, en cas d’échec, par Gemini multimodal. Pour un thème, l’API tente la recherche Groq; en cas d’échec, Gemini Google Search grounding fournit le texte et les citations, puis Gemini génère le mini-cours et le quiz JSON structuré de 10 questions. Les résultats structurés sont validés côté serveur. Les PDF texte sont extraits localement avec PDF.js.

Le navigateur utilise la clé publique Supabase de `config.js`, jamais les clés API Groq, Gemini ou Deepgram. `GROQ_API_KEY`, `GEMINI_API_KEY` et `DEEPGRAM_API_KEY` doivent être configurées comme variables serveur protégées dans les environnements utilisés. `GROQ_MODEL`, `GROQ_VISION_MODEL`, `GROQ_SEARCH_MODEL`, `GROQ_REASONING_EFFORT` et `GEMINI_MODEL` permettent d’ajuster les modèles. Les détails sont dans `LISEZMOI.md`.

Supabase conserve les comptes, quotas, séances, messages, profils et résultats avec les politiques RLS déjà présentes dans `supabase.sql`. Le profil est synchronisé dans la table `profiles`; `localStorage` n’en conserve qu’un cache associé à l’identifiant du compte. La progression enregistre la séance et permet sa reprise.

La dictée s’effectue pendant le quiz par enregistrement du navigateur puis envoi sécurisé à `api/deepgram-transcribe.js`; Deepgram Nova-3 tente de détecter automatiquement la langue. La synthèse vocale passe par `api/deepgram-speak.js` et l’endpoint Flux TTS `/v2/speak`, avec la voix `flux-yasmine-fr` en français et `flux-hannah-en` en anglais. Pour les autres langues du profil, le navigateur est utilisé en repli lorsqu’il dispose d’une voix. Les clés restent côté serveur. L’ancienne route Gemini Live n’est plus utilisée par le navigateur.

## Déploiement

Vercel sert la racine du dépôt, sans étape de compilation. `vercel.json` règle le temps d’exécution de `api/ai.js` et des deux routes Deepgram. Avant publication, configurer et tester en Preview une clé Groq valide, la clé Gemini de secours et `DEEPGRAM_API_KEY`, puis vérifier une connexion, une réponse texte, un thème avec recherche/citations, un PDF texte, une page scannée, la dictée et la voix Yasmine. Ne jamais publier avec une clé Groq temporaire ni avec une configuration Production incomplète. Après publication, tester les mêmes scénarios sur l’URL Production; si Groq ou Deepgram n’a pas sa clé Production, ne pas présenter l’application comme entièrement configurée.

Aucun scénario Make ni aucune connexion Make n’est déclaré dans les fichiers du dépôt inspectés. La configuration de Make n’a pas été modifiée.

## Design

L’interface est mobile-first, avec fond clair chaud, bordeaux profond, touches dorées et avatar Tata Prof réduit. L’accueil présente les trois modes en cartes libellées. La navigation fixe propose Accueil, Mes cours, Progression et Profil; elle inclut des indicateurs d’état de voix et respecte les préférences de réduction des animations.
