# PaySplit

**Split your salary automatically, the moment it arrives.**

PaySplit gives each user a dedicated salary account. When their salary lands, PaySplit splits it by the user's own rules: some into savings wallets, some to the people and bills they pay every month (family, rent, school fees). The user doesn't have to move money by hand each month.

Built for the **Talent Nation Build Practical (Full Stack)** by **Ayande Wuese Joy**.

| | Link |
|---|---|
| **Live app** | https://paysplit-for-talent-nation.vercel.app |
| **Live API** | https://paysplit-for-talentnation.onrender.com ([health check](https://paysplit-for-talentnation.onrender.com/health)) |
| **Repository** | https://github.com/joywuese74-web/Paysplit-for-TalentNation |

> The API runs on Render's free plan, which sleeps after 15 minutes without visitors. The **first** request after a quiet period can take 30 to 50 seconds; after that it's fast.

---

## Try it

Everything runs in **sandbox (test) mode**: no real money moves.

| Role | Email | Password | What to look at |
|---|---|---|---|
| Admin | `joywuese74+test1@gmail.com` | `Test1234` | **Admin** tab: simulate a salary payment, review identity checks, see webhooks |
| User (Ada) | `joywuese74+test2@gmail.com` | `Test1234` | Verified user with a salary account, a wallet, an active split rule and a split salary |

**A 2-minute walkthrough**
1. Log in as **Ada**. The dashboard shows her salary account, ₦250,000 received, and 40% split into her wallet.
2. Open **Split Rules** to see the rule. **Transactions** shows every money movement (filter, search, CSV/PDF export).
3. Log out and log in as the **Admin**. In **Admin → Simulate a salary payment**, send Ada `100000`.
4. Log back in as Ada: the new salary has arrived and been split automatically.
5. Open **My Wallet → Mine → Send money**, choose **New account**, and send to the Monnify sandbox test account **GTBank (058) 0111946768**. To see a failure (and the money coming back), use **Access Bank (044) 0035785417**.

To see onboarding, **Create one** a new account: email code → identity verification (use the test BVN `22222222222` or NIN `70123456789`; the page offers a "Fill it in" button) → selfie → salary account.

---

## Features

**Onboarding and security**
- Sign up with name, email and password; the email is confirmed with a **6-digit code** (Supabase Auth, emails sent through Brevo).
- Log in with "Remember for 30 days"; access tokens refresh automatically.
- **Forgot password**: a 6-digit code is emailed; entering it with a new password resets it and logs you in. The reply never reveals whether an email has an account.
- Rate limits on login, sign-up and identity checks; secure headers (Helmet); CORS limited to the live site.

**Identity verification (KYC)**
- Step 1: **BVN or NIN** lookup through **Dojah**. The name on the ID must match the account name.
- Step 2: **selfie**, taken with the webcam or uploaded, then matched against the ID photo.
- A name mismatch goes **to a person to review** (status *in review*) instead of being rejected outright, as real banks do. An admin can **Allow** or **Reject** it.
- Only the **last 4 digits** of the BVN/NIN are ever stored.

**Salary account**
- On approval, PaySplit opens a **dedicated salary account** (a Monnify reserved account, e.g. Wema Bank) for the user to give their employer.

**Wallets, beneficiaries and split rules**
- **Wallets**: the user's own pots inside PaySplit (Savings, Rent, Emergency…) with optional targets and progress.
- **Move to salary account**: take money out of a wallet and back into the salary account in two steps (amount, then a confirmation showing from, to, amount, fee and balance after). It's free and instant because the money never leaves PaySplit.
- **Beneficiaries**: other people's bank accounts (bank + 10-digit account number, shown masked).
- **Split rules**: a fixed amount or a percentage of salary, to a wallet or a beneficiary, ordered by priority. Rules start as drafts and can be activated, paused, edited or deleted. A review step shows exactly what a salary would do before saving.

**Send money out**
- **Send from a wallet** to a saved beneficiary or a **new account**. PaySplit first **checks the account name with the bank** ("This account belongs to …"), then sends through Monnify's Transfers API.
- Beneficiary payouts from a split are **sent automatically** once the salary is split.
- Every transfer shows a live status: **Success**, **Pending**, **Needs code** (Monnify's one-time code, entered in the app) or **Failed**. If a transfer fails, or the bank sends it back later, **the money returns automatically** to the wallet or salary account it came from.
- You can't send more than a wallet holds, even with two sends at the same moment, and a double click can never send twice.

**Automatic splitting**
- When Monnify reports a salary payment, PaySplit **checks the signature**, records the salary **once**, and **splits it automatically**.
- If the salary can't cover every rule, higher-priority rules are paid in full first and the rest are **skipped with a reason** (never paid partially).
- **Run Now** splits a received salary manually, and split history shows each split's breakdown.

**Dashboard and history**
- Salary balance, this month's salary and change from last month, money allocated and pending, wallets total, next expected salary date (Lagos time), a 6-month cash-flow chart, salary partition, and recent activity.
- **Transactions**: the full ledger with filters (type, status, wallet, dates, search), pagination, and **CSV and PDF export**.

---

## How it works

```
 Browser (React + Vite, on Vercel)
        │  HTTPS + Bearer token
        ▼
 PaySplit API (Node + Express, on Render)
   routes/      HTTP: validate input (zod), check login/KYC/admin
   services/    the steps of each use case (KYC, split, webhook)
   core/        PURE logic, no database or internet: split engine, ledger rules, dates, name matching
   ports/       what PaySplit needs from any provider
   adapters/    Dojah (identity), Monnify (accounts, transfers, webhooks) + region router (NG → Dojah/Monnify)
   db/          Postgres access, transactions, ledger repository
        │
        ├── Supabase Postgres (data) + Supabase Auth (users)
        ├── Dojah (BVN/NIN lookup, selfie match)
        └── Monnify (salary accounts, transfers out, webhooks)
```

**Ports and adapters.** The app never calls Dojah or Monnify directly. It calls a *port* (for example "look up this ID" or "open a salary account"), and a **region router** chooses the *adapter* for the user's country. Adding Prembly, Smile ID or another country means writing one adapter, without changing the rest of the app.

### Rules that keep the money correct
- **Money is stored as whole kobo** (₦1 = 100 kobo), never as decimals, so there are no rounding errors. Percentages are stored in basis points (20% = 2000).
- **Double-entry ledger.** Every money movement is a ledger entry whose lines **add up to zero** (money leaves one account and arrives in another). Balances are **always calculated from the ledger, never stored**, so they can't drift.
- **Nothing happens twice.** The database itself refuses duplicates:
  - the same Monnify payment can only be recorded once (UNIQUE provider reference)
  - a salary can only be split once (UNIQUE salary payment per split)
  - the same webhook is processed once (UNIQUE provider + event id)
  - every outgoing transfer has a UNIQUE idempotency key
- **All or nothing.** Each split runs in one database transaction, so it either completes fully or not at all.
- **Snapshots.** Each split stores a copy of the rule as it was, so history stays true after a rule is edited.
- **Signed webhooks.** Monnify messages are checked with HMAC-SHA512 using the secret key; anything unsigned or altered is refused.
- **Lagos time** (Africa/Lagos) for dates, month boundaries and expected salary days.

---

## Run it locally

**You need:** Node 20+, a Supabase project, and sandbox keys from Dojah and Monnify.

```bash
git clone https://github.com/joywuese74-web/Paysplit-for-TalentNation.git
cd Paysplit-for-TalentNation
```

**1. Database.** In the Supabase SQL Editor, run the files in `server/src/db/migrations/` in order: `001_init.sql`, `002_new_user_trigger.sql`, `003_kyc_checks.sql`, `004_wallet_transfers.sql`.

**2. API.**
```bash
cd server
cp ../.env.example .env      # then fill in the values (see below)
npm install
npm test                     # 36 tests
npm run dev                  # http://localhost:4000/health
```

**3. Frontend** (in a second terminal):
```bash
cd client
echo "VITE_API_URL=http://localhost:4000" > .env
npm install
npm run dev                  # http://localhost:5173
```

**Environment variables** (`server/.env`; never commit this file):

| Variable | What it is |
|---|---|
| `PORT` | API port (4000 locally; Render sets its own) |
| `DATABASE_URL` | Supabase **Session pooler** connection string (works on IPv4 networks) |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Supabase project URL and publishable key |
| `KYC_PROVIDER`, `DOJAH_BASE_URL`, `DOJAH_APP_ID`, `DOJAH_SECRET` | Dojah sandbox identity checks |
| `MONNIFY_BASE_URL`, `MONNIFY_API_KEY`, `MONNIFY_SECRET`, `MONNIFY_CONTRACT` | Monnify sandbox: salary accounts and webhook signatures |
| `MONNIFY_WALLET_ACCOUNT` | Your Monnify wallet account number (Transfers page): transfers are sent from it |
| `CLIENT_URL` | Live server only: the frontend address(es) allowed by CORS, comma-separated |

**Make a user an admin** (SQL Editor): `UPDATE profiles SET role = 'admin' WHERE email = 'you@example.com';`

---

## Tests

`npm test` in `server/` runs **36 tests** with Node's built-in test runner. They cover the parts where a mistake would cost money or trust:

| File | What it proves |
|---|---|
| `splitEngine.test.js` | Fixed and percentage rules, priority order, skipping when money runs out, no rules |
| `ledger.test.js` | Entries must balance to zero; balances are calculated correctly |
| `dates.test.js` | Next salary date in Lagos time, including short months and year rollover |
| `nameMatch.test.js` | Name matching ignores case and order and allows middle names, but catches a different surname |
| `monnifyWebhook.test.js` | Genuine signatures pass; edited bodies and fake signatures fail; naira converts to kobo exactly |
| `monnifyTransfer.test.js` | Monnify transfer statuses map to ours (unknown is never treated as success); transfer webhooks, including reversals |

The KYC, webhook, admin, transfer, move-to-salary and API flows were also run end to end against a real Postgres database, with test stand-ins for Dojah and Monnify: successful, failed, refused, code-required and slow transfers, double clicks, two sends racing for the same money, late and repeated webhooks, and reversals. After all of them, the ledger still adds up to exactly zero.

---

## API overview

All routes except auth and webhooks need `Authorization: Bearer <token>`.

| Area | Routes |
|---|---|
| Auth | `POST /api/auth/signup`, `/verify-email`, `/resend-code`, `/login`, `/refresh`, `/forgot-password`, `/reset-password` |
| Me | `GET /api/me`, `PUT /api/me/profile` |
| KYC | `GET /api/kyc`, `POST /api/kyc/identity`, `/selfie`, `/salary-account` |
| Wallets | `GET/POST /api/wallets`, `GET/PUT /api/wallets/:id`, `POST /api/wallets/:id/move` (move to salary account) |
| Beneficiaries | `GET/POST /api/beneficiaries`, `GET/PUT /api/beneficiaries/:id` |
| Split rules | `GET/POST /api/rules`, `GET /api/rules/preview`, `GET/PUT/DELETE /api/rules/:id`, `POST /api/rules/:id/activate`, `/pause` |
| Splits | `GET/POST /api/splits/run-now`, `GET /api/splits`, `GET /api/splits/:id` |
| Transfers | `GET /api/transfers`, `POST /api/transfers/check-account`, `POST /api/transfers` (send from wallet), `POST /api/transfers/:id/authorize` (one-time code), `POST /api/transfers/:id/refresh` (check status) |
| Transactions | `GET /api/transactions` (filters + pagination) |
| Dashboard | `GET /api/dashboard`, `GET /api/dashboard/cashflow` |
| Webhooks | `POST /api/webhooks/monnify` (public, signature-checked) |
| Admin | `POST /api/admin/simulate-payment`, `GET /api/admin/webhook-events`, `GET/POST /api/admin/kyc-reviews` |

---

## Decisions and trade-offs

- **Monnify instead of Paystack.** Paystack's dedicated virtual accounts are not available in test mode (Paystack support confirmed this), so salary accounts use Monnify reserved accounts.
- **Dojah for identity**, behind a port, with Prembly and Smile ID as possible replacements.
- **Name check in sandbox.** Sandbox test IDs belong to made-up people, so the name check is skipped in sandbox and enforced in live mode (where a mismatch goes to review).
- **Admin payment simulator.** Monnify's own payment simulator was blocked on our network, so the admin tool builds the same message Monnify sends, **signs it with the Monnify secret**, and passes it through the **same webhook code** as a real payment. These payments are saved as `admin_test`, never as real money.
- **Wallet allocations complete instantly** (the money stays inside PaySplit). **Transfers out** take the money from the ledger first, then ask Monnify to send it; a failure or later reversal posts a **reversal entry**, so balances always match what really happened.
- **One-time codes.** Monnify asks for an OTP on transfers by default (even in sandbox); the code goes to the PaySplit business email, so the app has a **Needs code** step. In production this would be switched off with Monnify, since PaySplit sends transfers automatically.
- **Hosting:** API on Render and frontend on Vercel (both free). The database uses Supabase's Session pooler, because Render has no IPv6.

## Not finished yet (next steps)

- A daily scheduled job for reminders and missed salaries; in-app notifications (already saved in the database) and emails; a profile page for phone, country and expected salary day.
- **Going live** would need Monnify business activation, transfer OTP switched off, and a fixed IP address for transfers (Monnify only accepts live transfers from whitelisted IPs).
- Possible later: CBN-style **tiered accounts**, with limits that rise as more identity is verified.

---

## Tech stack

**Frontend:** React, Vite, React Router, Recharts · **Backend:** Node.js, Express 5, zod, pg, Helmet, express-rate-limit · **Data and auth:** Supabase (Postgres + Auth, row-level security on) · **Providers:** Dojah (KYC), Monnify (accounts, transfers and webhooks), Brevo (email) · **Hosting:** Vercel + Render · **Tests:** Node test runner

## Use of AI

I built PaySplit with **Claude (Anthropic)** as a coding assistant and tutor. Claude helped plan the architecture from the Scope, wrote and explained code that I reviewed, ran and tested, and helped debug setup and deployment problems. I made the product decisions (for example, which providers to use, the review step for name mismatches, and what to build first), tested every feature myself in the browser and with the sandboxes, and can explain how each part works.
