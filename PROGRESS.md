# PaySplit – progress log

## Done (backend)
- Express API + Supabase Postgres; 15-table schema (`server/src/db/migrations/`)
- Split engine (`core/splitEngine.js`) + double-entry ledger (`core/ledger.js`), dates in Lagos time; 18 tests (`npm test`)
- Auth: Supabase Auth, 6-digit email code (Brevo SMTP), resend, refresh tokens, rate limiting, audit log
- Guards: requireAuth (401), requireKyc (403)
- Wallets, beneficiaries (masked account numbers), split rules (one per destination, KYC-gated activation)
- Split execution in one transaction (salary recorded once, row lock, unique execution per salary)
- Run Now (review + confirm), split history + detail, transactions (filters, pages), dashboard summary
- Simulation script: `node scripts/simulateSalary.js <email> <naira> [ref] [record-only]`

## Decisions and why
- Paystack → Monnify: Paystack DVAs unavailable in test mode (support confirmed 8 Dec 2026); Monnify sandbox supports reserved accounts
- Monnify transfer simulator blocked (firewall); support contacted
- Email code instead of link: matches Figma; PRD allows "link or code"
- Email-only verification (no SMS): PRD FR-01; SMS needs a paid provider; Scope says free tools only
- Sign-up keeps password + confirm (PRD FR-01) although the Figma modal omits them
- Wallet category "Travel" (PRD) used where the Figma says "Vacation"
- Sender is a Gmail address via Brevo; production would use a custom domain (DKIM/DMARC)

## Next
- Frontend: landing + auth modals, dashboard, wallets, beneficiaries, rules, splits, transactions
- Monnify: reserved account on KYC approval, webhook → recordSalary + executeSplit, transfers
- Dojah KYC, scheduler + reconciliation job, Brevo emails, notifications, admin pay-in
- Deploy (Render + Vercel), README, OpenAPI, tool-choice writeup, demo video

## Start of every session
1. `cd ~/Paysplit-for-TalentNation && git pull`
2. Install Node: nvm line
3. `cd server && npm install` and `cd ../client && npm install`
4. Recreate `server/.env` (PORT, DATABASE_URL, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY) and `client/.env` (VITE_API_URL)
5. `npm test` (server); `npm run dev` in server AND client
6. Push after every new file