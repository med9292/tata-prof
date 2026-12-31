# Architecture et design — Tata Prof

## Architecture

Tata Prof est une application web éducative en français. Le navigateur utilise Supabase avec une clé client publique. L’environnement de déploiement sert les fichiers de l’application ainsi que les fonctions API serveur. Ces fonctions réalisent les appels à Deepgram en conservant la clé Deepgram exclusivement côté serveur.

Deepgram est utilisé pour la génération de cours, de questions, de corrections et de réponses de chat, ainsi que pour la reconnaissance vocale (STT) et la synthèse vocale Flux (TTS). Les échanges destinés à Deepgram transitent par les fonctions API ; aucune clé Deepgram n’est envoyée au navigateur. La clé Supabase présente côté client est publique et ne constitue pas un secret.

## Documents et OCR

Le traitement des documents est effectué dans le navigateur. PDF.js extrait directement le texte des PDF numériques. Pour les pages numérisées, PDF.js rend les pages en canvas, puis Tesseract.js exécute l’OCR localement dans un Web Worker. Les fichiers image sources restent locaux : Deepgram ne reçoit pas les images. Seul le texte produit par l’OCR est transmis à Deepgram lorsqu’il est nécessaire à une fonction d’IA.

La limite recommandée est de 40 pages par PDF afin de garder un traitement raisonnable dans le navigateur. La reconnaissance de l’écriture manuscrite et l’interprétation des schémas ne sont pas garanties ; les résultats OCR peuvent nécessiter une vérification.

## Design

L’application adopte une esthétique éducative chaleureuse, directe et mobile-first : surfaces claires, accents colorés, blocs d’action lisibles et identité Tata Prof incarnée par la mascotte. Les interactions privilégient des retours immédiats et des textes courts adaptés aux élèves.

- **Principes** : clarté avant décoration, encouragement, densité mobile maîtrisée et actions immédiatement compréhensibles.
- **Palette** : contraste élevé et accents chaleureux pour distinguer les états de cours et d’IA.
- **Typographie** : hiérarchie simple et lisible, adaptée aux écrans mobiles.
- **Voix de marque** : tutoiement, humour bienveillant et explications concrètes, sans rabaisser l’élève.
