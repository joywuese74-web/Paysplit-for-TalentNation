# PaySplit – progress log

## Done (backend)
- Express API + Supabase Postgres; migrations `001`–`008` in `server/src/db/migrations/`
- Split engine (`core/splitEngine.js`) + double-entry ledger (`core/ledger.js`), dates in Lagos time; 43 tests (`npm test`)
- Auth: Supabase Auth, 6-digit email code (Brevo SMTP), resend, refresh tokens, forgot/reset and change password, rate limiting, audit log
- Guards: requireAuth (401), requireKyc (403), requireAdmin (403); roles re-read on every request
- Wallets (targets, move to salary account, removal), beneficiaries (server-side account-name lookup, masking, removal), split rules (one per destination, KYC-gated activation, history)
- Split execution in one transaction (salary recorded once, row lock, unique execution per salary); Run Now; split history and detail
- KYC with Dojah (BVN/NIN + selfie), name mismatch to admin review, only last 4 digits stored
- Ports/adapters + region router (NG → Dojah, Monnify); salary account = Monnify reserved account
- Monnify webhook (HMAC-SHA512, each event once), transfers out (account check, OTP step, webhooks, reversals)
- Notifications (in-app) + transactional emails through Brevo (outbox worker, preferences, monthly summaries)
- Admin: overview, users, user detail, salary payments, pay-in preview and run history, KYC reviews, webhook log, admins (give/remove by email), settings
- Unverified sign-ups removed after 7 days
- Profile photos (resized in the browser, stored as a small data URL, audit-logged)

## Done (frontend)
- Figma landing page (two designs that swap every 15 s, light/dark), sign-up/verify/login/forgot pop-ups, welcome and onboarding
- Dashboard (summary, Run Now banner, cash flow, partition, activity, wallets), My Wallet, Split Rules (next dates, history), Transactions (filters, drawer, receipts, CSV/PDF), Verification, Profile & Settings
- Admin area with its own sign-in; every page fits a 390 px phone

## Deployed
- Frontend: Vercel, https://paysplit-for-talent-nation.vercel.app (root directory `client`, `VITE_API_URL`)
- API: Render, https://paysplit-for-talentnation.onrender.com (root directory `server`; env in README)
- Database: Supabase Session pooler connection string (Render has no IPv6)

## Decisions and why
See the README, "Decisions for v1" and "Decisions and trade-offs".

## Work history
One GitHub issue per piece of work, closed by the commit that did it (Issues → Closed).

## Next
- Demo video
- Next version: employer codes, going live with Monnify, more countries, SMS, tiered accounts
