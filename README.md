# PitchOdds — Cloudflare Workers + D1

PitchOdds is a responsive football predictions website. Cloudflare Workers serves the site and API, D1 stores user accounts and sessions, and football-data.org supplies match fixtures and results.

## Deploy on Cloudflare

1. Open Cloudflare Dashboard → Workers & Pages and choose **Create application**.
2. Choose **Connect to Git** and connect GitHub repository `PROSPER-TECH-dot/PitchOdds`.
3. Name the Worker `pitchodds`. Use the repository root as the project root. Cloudflare should detect `wrangler.jsonc`.
4. Deploy the Worker. Static files are served from `public/`.

## Create and connect D1

1. In Cloudflare Dashboard, open **Workers & Pages → D1 SQL Database** (or Storage & databases → D1).
2. Create a database named `pitchodds-db`.
3. Open its **Console** and run the SQL in `migrations/0001_init.sql`.
4. Open **Workers & Pages → pitchodds → Settings / Bindings**.
5. Add a **D1 database** binding. Set the variable name to exactly `DB`, then select `pitchodds-db`.
6. Save and deploy the Worker.

## Add the football-data.org token

1. Open **Workers & Pages → pitchodds → Settings → Variables and Secrets**.
2. Choose **Add**, select **Secret**, and enter the variable name `FOOTBALL_DATA_TOKEN`.
3. Paste your football-data.org API token as the value and save.
4. Deploy the new Worker version.

The API token is read only by the Worker as `env.FOOTBALL_DATA_TOKEN`. It is never included in browser code or returned by the API.

## API endpoints

- `GET /api/health` — reports whether D1 and the football token are connected, without revealing either secret.
- `GET /api/matches?league=PL` — retrieves fixtures and results from football-data.org.
- `POST /api/auth/register` — creates an account in D1 and a secure session.
- `POST /api/auth/login` — authenticates an account.
- `GET /api/auth/me` — returns the signed-in account.
- `POST /api/auth/logout` — revokes the session.

## Security and notes

- Passwords use PBKDF2-SHA-256 with a unique random salt.
- Session tokens are random, stored only as SHA-256 hashes in D1, and delivered in HttpOnly, Secure, SameSite=Lax cookies.
- D1 is required for registration and login. Guest preview and public match data work without D1.
- Predictions use completed competition matches and are statistical estimates, not guarantees or betting advice.
- Corner predictions are disabled because the football-data.org match feed used here does not provide corner counts.
- football-data.org plan limits and competition availability apply.

## Local development

Install Node.js, then run `npm install`, `npx wrangler login`, and `npm run dev`. For a local D1 database, create and bind a local database in `wrangler.jsonc`; use a local-only secret file that is never committed.
