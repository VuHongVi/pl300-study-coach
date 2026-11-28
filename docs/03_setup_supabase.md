# Setting up Supabase (database, sign-in, AI backend)

Free plan. Done once, in the owner's own accounts. Secrets (client secret, service role / secret key,
Gemini key) are pasted only into the Supabase dashboard - never into the code or a chat.

## 1. Project
1. supabase.com -> sign in with GitHub -> **New project**: name `pl300-study-coach`, region **Southeast Asia (Singapore)**,
   a generated database password (keep it in a password manager).
2. **Connect** (top bar) or Project Settings -> API Keys: note the **Project URL** and the **publishable key**
   (`sb_publishable_...`, or the legacy `anon` key). Both are public by design: Row Level Security protects the data.

## 2. Database
SQL Editor -> New query -> paste [`supabase/migrations/001_init.sql`](../supabase/migrations/001_init.sql) -> **Run**.
Table Editor should then show `quiz_attempts`, `flags`, `chat_messages`, each marked *RLS enabled*.

## 3. Sign-in
**Anonymous trial** - Authentication -> Sign In / Providers -> turn on **Allow anonymous sign-ins**.

**Google**
1. console.cloud.google.com -> new project `pl300-study-coach`.
2. Google Auth Platform -> **Branding**: app name, support email; Audience **External**; then **Publish app**.
   Data access: scopes `openid`, `email`, `profile` only.
3. **Clients -> Create client -> Web application**
   - Authorized JavaScript origins: `https://vuhongvi.github.io`, `http://localhost:8765`
   - Authorized redirect URI: the *Callback URL* shown on Supabase's Google provider page
     (`https://<project-ref>.supabase.co/auth/v1/callback`)
4. Paste the Client ID and Client secret into Supabase -> Sign In / Providers -> **Google** -> Enable -> Save.

**URLs** - Authentication -> URL Configuration:
- Site URL `https://vuhongvi.github.io/pl300-study-coach/`
- Redirect URLs `https://vuhongvi.github.io/pl300-study-coach/**`, `http://localhost:8765/**`

## 4. Keep the free project awake
Free projects pause after 7 days without activity. A scheduled GitHub Actions workflow (added with the
front-end integration) sends a small query every 3 days. A paused project can be restored from the dashboard
without data loss.

## 5. AI backend (week 2)
The `ask` Edge Function holds the Gemini key as a secret (Edge Functions -> Secrets, `GEMINI_API_KEY`).
