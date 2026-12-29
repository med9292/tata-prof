# Tata Prof (Vercel + Supabase + Gemini Live)
1. Supabase : `supabase.sql` contient les tables de résultats, sessions et mémoire, avec RLS par compte.
2. `config.js` contient uniquement l’URL et la clé publique Supabase.
3. Le secret `GEMINI_API_KEY` est configuré côté serveur dans les variables protégées de l’environnement.
4. Gemini Live utilise un token éphémère ; la clé Gemini ne part jamais dans le navigateur.
5. La détection de parole conserve un pré-roll court, transmet uniquement les segments parlés et clôture après 650 ms de silence.
