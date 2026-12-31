# Tata Prof

Tata Prof est une application éducative en français qui s’appuie sur Deepgram pour générer des cours, des questions, des corrections et des réponses de chat. Deepgram fournit également la reconnaissance vocale (STT) et la synthèse vocale Flux (TTS).

- Les appels à Deepgram passent par les fonctions API servies par l’environnement de déploiement. La clé Deepgram reste côté serveur ; elle n’est jamais exposée au navigateur.
- La clé Supabase utilisée par le client est une clé publique. Les données sont protégées par les règles d’accès Supabase prévues à cet effet.
- Pour les PDF, PDF.js extrait le texte des documents numériques et rend les pages numérisées en canvas. Tesseract.js effectue l’OCR localement dans un Web Worker du navigateur. Les images sources restent locales ; seul le texte extrait par OCR est envoyé à Deepgram.
- Limite conseillée : 40 pages PDF au maximum. La reconnaissance de l’écriture manuscrite et l’interprétation des schémas ne sont pas garanties.
