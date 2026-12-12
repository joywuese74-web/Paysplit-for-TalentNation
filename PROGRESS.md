# PaySplit – progress log

## Done (backend)
- Express API + Supabase Postgres; 15-table schema (`server/src/db/migrations/`)
- Split engine (`core/splitEngine.js`) + double-entry ledger (`core/ledger.js`), dates in Lagos time; 36 tests (`npm test`)
- Auth: Supabase Auth, 6-digit email code (Brevo SMTP), resend, refresh tokens, rate limiting, audit log
- Guards: requireAuth (401), requireKyc (403)
- Wallets, beneficiaries (masked account numbers), split rules (one per destination, KYC-gated activation)
- Split execution in one transaction (salary recorded once, row lock, unique execution per salary)
- Run Now (review + confirm), split history + detail, transactions (filters, pages), dashboard summary
- Simulation script: `node scripts/simulateSalary.js <email> <naira> [ref] [record-only]`
- KYC with Dojah: BVN/NIN lookup + selfie match; name mismatch goes to admin review (in_review); only last 4 digits stored (`003_kyc_checks.sql`)
- Ports/adapters + region router (NG -> Dojah, Monnify); salary account = Monnify reserved account, opened on KYC approval
- Monnify webhook: HMAC-SHA512 signature check, each event processed once, salary recorded + split automatically
- Admin page: signed salary-payment simulator, KYC reviews, recent webhooks
- Forgot / reset password with a 6-digit email code (Supabase recovery code; template must show {{ .Token }})
- Move to salary account (FR-11): wallet -> salary account, two steps, free and instant, one move per confirmation
- Send money out (`004_wallet_transfers.sql`): send from wallet (account name check, OTP step), split payouts sent automatically, transfer webhooks, reversal on failure or bank reversal

## Done (frontend)
- Landing page (Figma hero), sign-up/verify/login modals, dashboard, wallets, beneficiaries, split rules, Run Now, split history, transactions (CSV/PDF), identity verification (camera selfie or upload), admin page

## Deployed
- Frontend: Vercel, https://paysplit-for-talent-nation.vercel.app (root directory `client`, `VITE_API_URL` as Config)
- API: Render, https://paysplit-for-talentnation.onrender.com (root directory `server`, `CLIENT_URL` for CORS)
- Database: Supabase Session pooler connection string (Render has no IPv6, so the Direct connection fails there)

## Decisions and why
- Paystack → Monnify: Paystack DVAs unavailable in test mode (support confirmed 8 Dec 2026); Monnify sandbox supports reserved accounts
- Monnify transfer simulator blocked (firewall); admin simulator signs the same message and uses the same webhook code instead
- Email code instead of link: matches Figma; PRD allows "link or code"
- Email-only verification (no SMS): PRD FR-01; SMS needs a paid provider; Scope says free tools only
- Sign-up keeps password + confirm (PRD FR-01) although the Figma modal omits them
- Wallet category "Travel" (PRD) used where the Figma says "Vacation"
- Sender is a Gmail address via Brevo; production would use a custom domain (DKIM/DMARC)

## Next
- Demo video (3-5 min)
- Later: scheduler (reminders, missed salary), notifications/emails, profile page, OpenAPI

## Start of every session
1. `cd ~/Paysplit-for-TalentNation && git pull`
2. Install Node: nvm line
3. `cd server && npm install` and `cd ../client && npm install`
4. Recreate `server/.env` (see `.env.example`; DATABASE_URL = Session pooler string) and `client/.env` (VITE_API_URL)
5. `npm test` (server); `npm run dev` in server AND client
6. Push after every new file