# Architecture et design — Tata Prof

## Architecture

Tata Prof est une PWA sans bundler, servie depuis la racine avec `index.html`, `app.js` et `style.css`. La fonction serveur Vercel `api/ai.js` protège l’appel Anthropic, applique le quota Supabase via RPC et expose les trois actions IA de l’archive. Le navigateur utilise la clé Supabase publique définie dans `config.js`; aucune clé secrète ne doit être ajoutée au dépôt.

La publication Vercel s’appuie sur la racine du dépôt, sans étape de build, avec `index.html` comme entrée statique et `api/ai.js` comme fonction serverless. `supabase.sql` reste la migration fournie à exécuter dans le projet Supabase connecté.

## Design

Le projet existant est la référence visuelle. Il adopte une esthétique éducative chaleureuse, directe et mobile-first : surfaces claires, accents colorés, blocs d’action lisibles et identité Tata Prof incarnée par la mascotte. Les interactions privilégient des retours immédiats et des textes courts adaptés aux élèves.

- **Mouvement** : outil scolaire expressif, inspiré d’un cahier de révision contemporain.
- **Principes** : clarté avant décoration, encouragement, densité mobile maîtrisée, actions immédiatement compréhensibles.
- **Palette** : contraste élevé et accents chaleureux pour rendre les états de cours et d’IA faciles à distinguer.
- **Typographie** : hiérarchie simple et lisible, adaptée aux écrans mobiles.
- **Voix de marque** : tutoiement, humour bienveillant et explications concrètes, sans rabaisser l’élève.
