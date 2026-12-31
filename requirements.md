# Exigences produit — Tata Prof

- Fournir une Progressive Web App éducative en français, utilisable sur mobile et ordinateur.
- Conserver l’authentification Supabase, le quota par compte, les résultats, les séances enregistrées, la mémoire et les politiques RLS existantes.
- Proposer trois modes clairement identifiés : cours PDF, photo de cours et révision par thème.
- Utiliser Groq côté serveur pour les mini-cours, la génération structurée de questions, les corrections et l’analyse multimodale configurable des images; ne jamais exposer la clé Groq au navigateur.
- Adopter le profil de l’élève (langue, pays/programme, niveau, classe et filière) pour personnaliser les explications; les préférences sont pour le moment mémorisées localement par compte et appareil.
- Conserver l’avatar Tata Prof et les couleurs bordeaux/doré, avec une interface mobile lisible et accessible.
- Fournir les rubriques Accueil, Mes cours, Progression et Profil avec navigation basse sur mobile.
- Conserver le flux vocal Gemini Live existant jusqu’à l’intégration d’un service vocal dédié, afficher l’état réel de la connexion et permettre d’interrompre l’écoute.
- Préserver le manifeste, le service worker, les icônes et la compatibilité de déploiement Vercel.
- Ajouter la synchronisation complète des profils, la reprise exacte des séances et la migration du flux vocal après rétablissement de l’accès au projet Supabase et validation des fournisseurs choisis.
