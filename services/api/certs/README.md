# Certificato CA di Supabase

Qui va `supabase-ca.crt`, la CA che firma il certificato del database Supabase. Il
Dockerfile copia questa cartella in `/app/certs/`, quindi il file finisce in
`/app/certs/supabase-ca.crt`. Serve a `sslmode=verify-full&sslrootcert=/app/certs/supabase-ca.crt`
nell'URL del database (vedi `docs/processo.md`, sezione "Segreti").

Supabase non pubblica un indirizzo stabile da cui scaricarlo senza accedere: lo scarica Enrico
dal pannello, *Database → Settings → SSL Configuration → Download certificate*, e lo salva qui
con il nome `supabase-ca.crt`. È un certificato pubblico, non un segreto: si può committare.
