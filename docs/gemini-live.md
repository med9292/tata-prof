# Notes d’intégration Gemini Live

Sources officielles consultées le 29 décembre 2026 :

- https://ai.google.dev/gemini-api/docs/live-api/ephemeral-tokens
- https://ai.google.dev/gemini-api/docs/live-api/capabilities
- https://ai.google.dev/gemini-api/docs/live-api/best-practices
- https://ai.google.dev/gemini-api/docs/live-api/get-started-websocket
- https://ai.google.dev/gemini-api/docs/speech-generation

Décisions d’implémentation :

- La clé longue durée reste côté serveur ; le navigateur reçoit seulement un token éphémère limité à une session.
- Le microphone est converti en PCM 16 kHz et transmis en petits chunks.
- La VAD navigateur conserve un pré-roll court, commence sur un seuil RMS de 0,018, poursuit au-dessus de 0,012 et clôture après 650 ms de silence.
- Aucun chunk de silence prolongé n’est envoyé. Le flux utilise `activityStart` et `activityEnd`.
- Gemini Live est configuré en sortie audio, avec transcription des entrées/sorties, compression du contexte et voix `Aoede`.
- Les recommandations Google indiquent de conserver au moins environ 500 ms de silence pour éviter de couper les pauses naturelles ; Tata Prof utilise 650 ms.
