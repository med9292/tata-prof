# Exigences produit — Tata Prof

- Fournir une application éducative en français, utilisable sur mobile et ordinateur.
- Utiliser Deepgram pour générer des cours, des questions, des corrections et des réponses de chat, et pour la reconnaissance vocale (STT) ainsi que la synthèse vocale Flux (TTS).
- Effectuer les appels Deepgram au moyen des fonctions API serveur fournies par l’environnement de déploiement. La clé Deepgram doit rester côté serveur ; la clé Supabase utilisée par le client est publique.
- Effectuer l’OCR dans le navigateur avec Tesseract.js exécuté dans un Web Worker. PDF.js extrait le texte des PDF numériques et rend les pages numérisées en canvas avant l’OCR.
- Garder les images sources locales et n’envoyer à Deepgram que le texte extrait par OCR, jamais les images pour l’OCR.
- Limiter les PDF à une taille raisonnable, recommandée à 40 pages maximum. L’écriture manuscrite et l’interprétation des schémas ne sont pas garanties.
- Conserver la connexion Supabase et le schéma de données nécessaires à l’application.
- Conserver les éléments PWA utiles, notamment le manifeste, le service worker et les icônes.
