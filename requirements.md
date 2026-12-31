# Exigences produit — Tata Prof

- Fournir une Progressive Web App éducative en français, utilisable sur mobile et ordinateur.
- Conserver l’authentification Supabase, le quota par compte, les résultats, les séances enregistrées, la mémoire et les politiques RLS existantes.
- Proposer trois modes clairement identifiés : cours PDF, photo de cours et révision par thème.
- Utiliser Groq côté serveur pour les mini-cours, la génération structurée de questions, les corrections et l’analyse multimodale configurable des images; ne jamais exposer la clé Groq au navigateur.
- Adopter le profil de l’élève (langue, pays/programme, niveau, classe et filière) pour personnaliser les explications; les préférences sont pour le moment mémorisées localement par compte et appareil.
- Conserver l’avatar Tata Prof et les couleurs bordeaux/doré, avec une interface mobile lisible et accessible.
- Fournir les rubriques Accueil, Mes cours, Progression et Profil avec navigation basse sur mobile.
- Utiliser Deepgram côté serveur pour transcrire la réponse orale de l’élève dans le quiz avec détection automatique de langue; laisser l’élève relire la transcription avant l’envoi.
- Lire les réponses de Tata Prof via Deepgram Flux, notamment la voix française `flux-yasmine-fr`; conserver un repli vocal du navigateur pour les langues non couvertes par une voix Deepgram sélectionnée.
- Préserver le manifeste, le service worker, les icônes et la compatibilité de déploiement Vercel.
- Utiliser Groq Vision pour les photos et pages PDF scannées, et la recherche Web Groq pour les séances par thème; garder les clés Groq et Deepgram exclusivement dans les variables protégées serveur.
