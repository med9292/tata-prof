# Architecture et design — Tata Prof

## Architecture

Tata Prof est une PWA sans bundler, servie depuis la racine avec `index.html`, `app.js` et `style.css`. La fonction serveur Vercel `api/ai.js` protège les appels Gemini, applique le quota Supabase via RPC et expose les actions de transcription, de questions, de correction et de mémoire. `api/live-token.js` génère un token éphémère Gemini Live après authentification ; la clé Gemini reste côté serveur. Le navigateur utilise uniquement la clé Supabase publique définie dans `config.js`.

La publication Vercel s’appuie sur la racine du dépôt, sans étape de build, avec `index.html` comme entrée statique et les fichiers `api/` comme fonctions serverless. `supabase.sql` contient la migration additive déjà appliquée au projet Supabase connecté. Les sessions d’étude et les messages portent le `user_id` Supabase ; les policies RLS et les filtres serveur empêchent l’accès croisé entre comptes.

## Design

Le projet existant est la référence visuelle. Il adopte une esthétique éducative chaleureuse, directe et mobile-first : surfaces claires, accents colorés, blocs d’action lisibles et identité Tata Prof incarnée par la mascotte. Les interactions privilégient des retours immédiats et des textes courts adaptés aux élèves.

- **Mouvement** : outil scolaire expressif, inspiré d’un cahier de révision contemporain.
- **Principes** : clarté avant décoration, encouragement, densité mobile maîtrisée, actions immédiatement compréhensibles.
- **Palette** : contraste élevé et accents chaleureux pour rendre les états de cours et d’IA faciles à distinguer.
- **Typographie** : hiérarchie simple et lisible, adaptée aux écrans mobiles.
- **Voix de marque** : tutoiement, humour bienveillant et explications concrètes, sans rabaisser l’élève.

## Voix et coût audio

Gemini Live utilise la voix préconfigurée `Aoede`, une voix féminine chaleureuse, avec sortie audio et transcription. Le microphone est traité par une VAD côté navigateur : pré-roll court pour ne pas couper le début des mots, chunks PCM 16 kHz, seuil de fin de parole à 650 ms et aucun envoi de silence prolongé. Le contexte Live est compressé pour éviter une croissance illimitée des coûts.
