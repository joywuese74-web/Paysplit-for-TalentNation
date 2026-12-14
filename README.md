# PaySplit

**Split your salary automatically, the moment it arrives.**

PaySplit gives each user a dedicated salary account. When their salary lands, PaySplit splits it by the user's own rules: some into savings wallets, some to the people and bills they pay every month (family, rent, school fees). The user doesn't have to move money by hand each month.

Built for the **Talent Nation Build Practical (Full Stack)** by **Ayande Wuese Joy**, from the PaySplit PRD (v1.2), the Scope document and the Figma designs.

| | Link |
|---|---|
| **Live app** | https://paysplit-for-talent-nation.vercel.app |
| **Admin sign-in** | https://paysplit-for-talent-nation.vercel.app/admin/login |
|**  Paysplit demo link** | https://drive.google.com/file/d/1JhMOIQQNWr2W3rryGIDsGNP_FIkCIYMD/view?usp=drive_link |
| **Live API** | https://paysplit-for-talentnation.onrender.com ([health check](https://paysplit-for-talentnation.onrender.com/health)) |
| **Repository** | https://github.com/joywuese74-web/Paysplit-for-TalentNation |
| **Work history** | [Closed issues](https://github.com/joywuese74-web/Paysplit-for-TalentNation/issues?q=is%3Aissue+is%3Aclosed): one issue per piece of work, each closed by the commit that did it |


> The API runs on Render's free plan, which sleeps after 15 minutes without visitors. The **first** request after a quiet period can take 30 to 50 seconds; after that it's fast.

---

## Try it

Everything runs in **sandbox (test) mode**: no real money moves. These are test accounts only.

| Role | Email | Password | Where to sign in |
|---|---|---|---|
| Admin | `joywuese74+test1@gmail.com` | `Test1234` | `/admin/login` |
| Admin | `joywuese74+test2@gmail.com` | `Test12345` | `/admin/login` |
| User | `joywuese74+test3@gmail.com` | `Test12345` | Home page → **Login** |

**A 5-minute walkthrough**
1. **Landing page.** The two Figma designs (cards and laptop) take turns every 15 seconds; the dots switch them by hand and the ☀️/🌙 button switches light and dark.
2. **As the user:** the dashboard shows the salary account, salary received, money split, wallets and recent activity. Open **Split Rules** (rules, the next expected salary and split, Run Now, history), **My Wallet** (wallets and beneficiaries) and **Transactions** (filters, details, receipts, CSV/PDF).
3. **As an admin** (`/admin/login`): **Manage Users → Pay salary** to the user. The pop-up shows their active rules and the expected split before you confirm. The payment goes through the same code as a real Monnify payment, so the user's rules run straight away.
4. **Salary Payments** shows every payment, and the **Admin pay-in runs** tab shows who sent each test, to whom, and the result.
5. Back as the user: the new salary has arrived and been split, an email ("Salary received") has gone to the user's inbox, and the bell shows the notification.
6. **Send money:** open a wallet → **Send money** → **New account** → Monnify's sandbox test account **GTBank (058) 0111946768**. To see a failure (and the money coming back automatically), use **Access Bank (044) 0035785417**.

To see onboarding, **create a new account**: email code → profile → identity verification (test BVN `22222222222` or NIN `70123456789`; the page has a "Fill it in" button) → selfie → salary account.

---

## What's built

**Landing page and design**
- Built from the Figma file: two first-screen designs that swap every 15 seconds, light and dark themes (the visitor's choice is remembered), and About, Blog and Contact sections.
- Every page works on phones (390 px wide); transaction tables become a compact list on small screens.

**Onboarding and security** (FR-01 to FR-06, FR-26)
- Sign up with first name, last name, email, password and confirm password; the email is confirmed with a **6-digit code** (Supabase Auth, sent through Brevo).
- After verifying, the user lands on the dashboard with a welcome pop-up and an onboarding checklist, and can configure wallets, beneficiaries and draft rules **before** KYC. Money actions stay blocked until KYC is approved, **checked on the server** for every request.
- Forgot password with a 6-digit code (users and admins), change password, "Remember for 30 days", automatic token refresh.
- Rate limits, secure headers (Helmet), CORS limited to the live site, audit log for sensitive actions, masked account numbers and IDs.
- Sign-ups that **never verify their email** are removed automatically after 7 days, so unused accounts don't take up space (customers only, and never anyone with money, rules or KYC).

**Identity verification** (FR-04, FR-05)
- **BVN or NIN** lookup through **Dojah**, then a **selfie** (webcam or upload) matched to the ID photo.
- A name mismatch goes **to a person to review** instead of being rejected outright; an admin can Allow or Reject it.
- Only the **last 4 digits** of the BVN/NIN are ever stored.

**Salary account and payday** (FR-07, FR-08)
- On approval PaySplit opens a **dedicated salary account** (a Monnify reserved account, e.g. Wema Bank) that the user can copy and give to their employer. Pending and failed openings show the right status and a "Try again".
- The user sets their payday (1 to 31; a day missing from a month uses its last day). The dashboard and Split Rules page show the **next expected salary and split**, clearly labelled as estimates, and whether this month's salary is still awaited. A date never triggers a split on its own.

**Wallets and beneficiaries** (FR-09 to FR-13)
- **Wallets**: categories, optional target with progress (informational, never locks money), "Save" or "Save & Create Rule", detail page with balance, total allocated, total moved back, linked rule and activity.
- **Move to salary account** (FR-11): two steps with a confirmation (from, to, amount, ₦0 fee, balance after); free and instant; a double click can never move money twice.
- **Beneficiaries**: bank + account number, with the **account name looked up from the bank on the server** (on creation and whenever the bank or number changes); masked numbers; detail page with linked rule and transfers.
- **Removing** a wallet or beneficiary archives it and deletes its rule, but keeps all history. A wallet with money in it, or a transfer still in progress, can't be removed.

**Split rules and splitting** (FR-14 to FR-20)
- Fixed amount or percentage of the **original** salary, one rule per destination, priority 1 (first) to 10; ties go to the older rule.
- Rules start as drafts; a review step shows exactly what a salary would do before saving. Activate, pause, edit, delete, and **History** (every split the rule ran in).
- When Monnify reports a salary, PaySplit **checks the signature**, records the salary **once**, and **splits it automatically**. **Run Now** (also offered on the dashboard when salary is waiting) splits a received salary after a review.
- If the money runs out, the rule is **skipped with its requested and available amounts**, never paid partly. Results: Successful, Partially completed, Pending or Failed. What's left **stays in the salary account**.

**Sending money out**
- Send from a wallet to a saved beneficiary or a new account; the account name is checked with the bank first, then sent through Monnify's Transfers API. Beneficiary payouts from a split are sent automatically.
- Live statuses: **Success**, **Pending**, **Needs code** (Monnify's one-time code) or **Failed**. A failed or reversed transfer **returns the money automatically** with a reversal entry.

**Dashboard, transactions and receipts** (FR-21 to FR-23)
- Dashboard: salary account and balance, salary this month, allocated and pending, wallets total, next expected split, 6/12-month cash-flow chart, salary partition, recent activity.
- Transactions: every movement from the ledger, with search and filters (type, status, **wallet or beneficiary**, dates), a detail drawer, **receipts**, and **CSV and PDF** statements.

**Notifications and settings** (FR-24, FR-25)
- In-app notifications (bell, dashboard card) and **emails** through Brevo:

  | Email | Can the user turn it off? |
  |---|---|
  | Identity verified / unsuccessful | No (service message) |
  | Salary received | Yes |
  | Receipt for each successful transfer | Yes |
  | Transfer failed, money returned | No (service message) |
  | Monthly split summary (sent from the admin area) | Yes |

  The same event is never emailed twice, and an email problem never changes a salary, split or transfer.
- Profile & Settings: **profile photo** (upload, change or remove; shrunk to a small square in the browser before upload, shown in the top bar, profile card and admin pages, initials otherwise), personal details (a name verified with BVN/NIN is locked), salary income and payday, salary account, notification switches, password.

**Admin area** (FR-29 to FR-33), separate sign-in at `/admin/login`
- **Overview**: total, verified and pending users, and total confirmed salary.
- **Manage Users**: search, verification status, and **Pay salary** only for verified users with a salary account (others are disabled, with the reason). User detail tabs: transactions, split history, wallets, beneficiaries (masked), rules, profile and verification checks.
- **Pay salary**: review the user's active rules and the **expected split** before confirming.
- **Salary Payments**: every salary on the platform with search and filters (user, status, dates), each openable with its Monnify reference and split breakdown; **Admin pay-in runs** lists every test with the admin who sent it.
- **Reviews & Tools**: identity reviews, the payment simulator, the Monnify webhook log, and **monthly split summaries**.
- **Admins**: an admin can give admin access to any user by email (the person is notified straight away) or remove it. Nobody can remove their own access, and PaySplit always keeps at least one admin.
- **Settings**: edit name and phone, change password, sign out of admin (back to the personal dashboard) or log out.

---

## PRD coverage

| PRD | Where |
|---|---|
| FR-01 – FR-03 Sign-up, email code, dashboard before KYC, country and phone | Landing pop-ups, dashboard onboarding, KYC step 1 |
| FR-04 – FR-06 BVN/NIN + selfie, statuses, restrictions on the server | Verification page; `requireKyc` on every money route |
| FR-07 – FR-08 Salary account, payday, next expected dates | Dashboard, Profile, Split Rules |
| FR-09 – FR-13 Wallets, move to salary, beneficiaries, detail pages, removal | My Wallet and its detail pages |
| FR-14 – FR-20 Rules, priority, review, history, automatic split, Run Now, skipping, split history | Split Rules, split detail |
| FR-21 – FR-23 Dashboard, transactions, filters, receipts, CSV/PDF | Dashboard, Transactions |
| FR-24 – FR-25 Emails and preferences, profile and settings | Profile & Settings; email worker |
| FR-26 – FR-28 Access control, double-entry ledger, no duplicates, safe failures | Every route; `core/`, database constraints |
| FR-29 – FR-33 Admin sign-in and reset, users, salary transactions, pay-ins and runs, admin settings | Admin area |
| 11.3 Phone layouts, accessible forms and statuses | Every page |

### Decisions for v1 (where the PRD leaves a choice)
- **Nigeria only.** International identity checks need a separate provider and approval per country, and the PRD lists the launch countries as an open decision. The **region router** already chooses providers by country, so adding one later means writing one adapter. The verification page shows "International: coming soon".
- **Verification statuses.** PaySplit uses *Not started, Pending, In review, Approved* and *Rejected*. "Action required" and "Re-verification required" are covered by *Pending* (finish the next step) and *Rejected* (try again) in this flow.
- **Account closure** (FR-25) follows a policy that doesn't exist yet, so it isn't offered; all records are kept.
- **SMS and push** (FR-24) depend on launch capabilities; email and in-app are built. SMS needs a paid provider, and the Scope asks for free tools.
- **Salary identification** (open decision 14): every payment into the salary account is treated as salary.
- **The last Definition of Done lines** (compliance reviews, success-metric owners, production reliability thresholds) belong to a real launch, not this build.

---

## How it works

```
 Browser (React + Vite, on Vercel)
        │  HTTPS + Bearer token
        ▼
 PaySplit API (Node + Express, on Render)
   routes/      HTTP: validate input (zod), check login/KYC/admin
   services/    the steps of each use case (KYC, split, transfers, webhook, emails, clean-up)
   core/        PURE logic, no database or internet: split engine, ledger rules, dates, name matching
   ports/       what PaySplit needs from any provider
   adapters/    Dojah (identity), Monnify (accounts, transfers, webhooks), Brevo (email) + region router
   db/          Postgres access, transactions, ledger repository
        │
        ├── Supabase Postgres (data) + Supabase Auth (users)
        ├── Dojah (BVN/NIN lookup, selfie match)
        ├── Monnify (salary accounts, transfers out, webhooks)
        └── Brevo (emails)
```

**Ports and adapters.** The app never calls Dojah or Monnify directly. It calls a *port* (for example "look up this ID" or "open a salary account"), and a **region router** chooses the *adapter* for the user's country.

**Background jobs** (inside the API): an **email worker** every 15 seconds (each in-app notification is also an email "outbox" row, marked once sent), and the **unverified sign-up clean-up** every 6 hours.

### Rules that keep the money correct
- **Money is stored as whole kobo** (₦1 = 100 kobo), never as decimals. Percentages are basis points (20% = 2000).
- **Double-entry ledger.** Every movement is an entry whose lines **add up to zero**. Balances are **always calculated from the ledger, never stored**.
- **Nothing happens twice.** The database refuses duplicates: one record per Monnify payment, one split per salary, one processing per webhook, a unique key per transfer, one move per confirmation, one summary per user per month.
- **All or nothing.** Each split runs in one database transaction, with row locks so two runs can't race.
- **Snapshots.** Each split stores the rule as it was, so history stays true after a rule is edited or deleted.
- **Signed webhooks.** Monnify messages are checked with HMAC-SHA512; anything unsigned or altered is refused.
- **Lagos time** for dates, months and paydays.

---

## Run it locally

**You need:** Node 20+, a Supabase project, sandbox keys from Dojah and Monnify, and a Brevo account for emails.

```bash
git clone https://github.com/joywuese74-web/Paysplit-for-TalentNation.git
cd Paysplit-for-TalentNation
```

**1. Database.** In the Supabase SQL Editor, run every file in `server/src/db/migrations/` in order, `001` to `008`:
`001_init`, `002_new_user_trigger`, `003_kyc_checks`, `004_wallet_transfers`, `005_onboarding`, `006_profile_settings`, `007_emails`, `008_profile_photo`. Each later file is safe to run twice.

**2. API.**
```bash
cd server
cp ../.env.example .env      # then fill in the values (see below)
npm install
npm test                     # 43 tests
npm run dev                  # http://localhost:4000/health
```

**3. Frontend** (in a second terminal):
```bash
cd client
echo "VITE_API_URL=http://localhost:4000" > .env
npm install
npm run dev                  # http://localhost:5173
```

**Environment variables** (`server/.env` locally, **Environment** on Render; never commit them):

| Variable | What it is |
|---|---|
| `PORT` | API port (4000 locally; Render sets its own) |
| `DATABASE_URL` | Supabase **Session pooler** connection string (works on IPv4 networks such as Render) |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Supabase project URL and publishable key |
| `KYC_PROVIDER`, `DOJAH_BASE_URL`, `DOJAH_APP_ID`, `DOJAH_SECRET` | Dojah sandbox identity checks |
| `MONNIFY_BASE_URL`, `MONNIFY_API_KEY`, `MONNIFY_SECRET`, `MONNIFY_CONTRACT` | Monnify sandbox: salary accounts and webhook signatures |
| `MONNIFY_WALLET_ACCOUNT` | Your Monnify wallet account number: transfers are sent from it |
| `BREVO_API_KEY`, `EMAIL_FROM`, `EMAIL_FROM_NAME` | Brevo API key and a **verified** sender address for transactional emails. Without them, emails are skipped (marked `not_configured`) and nothing else changes |
| `CLIENT_URL` | Live server only: the frontend address(es) allowed by CORS, comma-separated |

**Brevo tip:** Brevo blocks API calls from IP addresses it hasn't seen, and Render's address can change. If the Render log says *"unrecognised IP address"*, turn off IP blocking in Brevo → Settings → Security → Authorised IPs.

**The first admin.** Sign up as a normal user, then run once in the SQL Editor:
`UPDATE profiles SET role = 'admin' WHERE email = 'you@example.com';`
From then on, admins give or remove admin access themselves on the **Admins** page.

**Monthly summaries** can also be sent from the command line (for example as a Render Cron Job on the 1st of each month): `node scripts/monthlySummary.js` (last month) or `node scripts/monthlySummary.js 2026-11`.

---

## Tests

`npm test` in `server/` runs **43 tests** with Node's built-in test runner, on the parts where a mistake would cost money or trust:

| File | What it proves |
|---|---|
| `splitEngine.test.js` | Fixed and percentage rules, priority order, skipping when money runs out, no rules |
| `ledger.test.js` | Entries must balance to zero; balances are calculated correctly |
| `dates.test.js` | Next salary date in Lagos time, including short months and year rollover |
| `nameMatch.test.js` | Name matching ignores case and order and allows middle names, but catches a different surname |
| `monnifyWebhook.test.js` | Genuine signatures pass; edited bodies and fake signatures fail; naira converts to kobo exactly |
| `monnifyTransfer.test.js` | Monnify transfer statuses map to ours (unknown is never success); transfer webhooks, including reversals |
| `emails.test.js` | Which emails can be turned off, HTML escaping, receipt details, "last month" in Lagos time |

Every feature was also run end to end against a real Postgres database with test stand-ins for Dojah, Monnify and Brevo: failed, refused, code-required and slow transfers, double clicks, two sends racing for the same money, two admins removing each other, late and repeated webhooks, reversals, repeated emails and summaries, and removal rules. After all of them, the ledger still adds up to exactly zero.

---

## API overview

All routes except auth and webhooks need `Authorization: Bearer <token>`. Admin routes also need the admin role.

| Area | Routes |
|---|---|
| Auth | `POST /api/auth/signup`, `/verify-email`, `/resend-code`, `/login`, `/refresh`, `/forgot-password`, `/reset-password`, `/change-password` |
| Me | `GET /api/me`, `PUT /api/me/profile`, `/details`, `/income`, `/notifications`, `PUT/DELETE /api/me/avatar` |
| Notifications | `GET /api/notifications`, `POST /api/notifications/:id/read`, `/read-all` |
| KYC | `GET /api/kyc`, `POST /api/kyc/identity`, `/selfie`, `/salary-account` |
| Wallets | `GET/POST /api/wallets`, `GET/PUT/DELETE /api/wallets/:id`, `POST /api/wallets/:id/move` |
| Beneficiaries | `GET/POST /api/beneficiaries`, `GET/PUT/DELETE /api/beneficiaries/:id`, `GET /api/beneficiaries/:id/account-number` |
| Split rules | `GET/POST /api/rules`, `GET /api/rules/preview`, `GET/PUT/DELETE /api/rules/:id`, `GET /api/rules/:id/history`, `POST /api/rules/:id/activate`, `/pause` |
| Splits | `GET/POST /api/splits/run-now`, `GET /api/splits`, `GET /api/splits/:id` |
| Transfers | `GET /api/transfers`, `POST /api/transfers/check-account`, `POST /api/transfers`, `POST /api/transfers/:id/authorize`, `/refresh` |
| Transactions | `GET /api/transactions` (type, status, walletId, beneficiaryId, from, to, search, pages) |
| Dashboard | `GET /api/dashboard`, `GET /api/dashboard/cashflow?months=6\|12` |
| Webhooks | `POST /api/webhooks/monnify` (public, signature-checked) |
| Admin | `GET /api/admin/overview`, `/users`, `/users/:id`, `/salary-payments`, `/salary-payments/:id`, `/pay-in-preview`, `/pay-in-runs`, `/webhook-events`, `/kyc-reviews`, `/admins`, `/admins/lookup`; `POST /api/admin/simulate-payment`, `/monthly-summaries`, `/kyc-reviews/:userId`, `/admins`; `DELETE /api/admin/admins/:id` |

---

## Decisions and trade-offs

- **Monnify instead of Paystack.** Paystack's dedicated virtual accounts are not available in test mode (Paystack support confirmed this), so salary accounts use Monnify reserved accounts.
- **Dojah for identity**, behind a port, with Prembly and Smile ID as possible replacements.
- **Name check in sandbox.** Sandbox test IDs belong to made-up people, so the name check is skipped in sandbox and enforced in live mode (where a mismatch goes to review).
- **Admin payment simulator.** Monnify's own simulator was blocked on our network, so the admin tool builds the same message Monnify sends, **signs it with the Monnify secret**, and passes it through the **same webhook code** as a real payment. These are saved as `admin_test`, never as real money, and no money leaves the admin; on a live account, salary comes from the employer's bank.
- **Wallet allocations complete instantly** (the money stays inside PaySplit). **Transfers out** take the money from the ledger first, then ask Monnify to send it; a failure or later reversal posts a **reversal entry**.
- **One-time codes.** Monnify asks for an OTP on transfers by default, even in sandbox; the code goes to the PaySplit business email, so the app has a **Needs code** step. In production this would be switched off with Monnify.
- **Email code instead of a link** (the PRD allows either; it matches the Figma). The sign-up form keeps password **and** confirm password (PRD FR-01), although the Figma pop-up shows one.
- **Wallet category "Travel"** (PRD) where the Figma says "Vacation".
- **Emails** go from a verified Gmail sender through Brevo; production would use a custom domain with DKIM/DMARC.
- **Hosting:** API on Render and frontend on Vercel (both free). The database uses Supabase's Session pooler, because Render has no IPv6.

## Next version

- **Employer codes.** Each employer gets a code; people can only sign up with a valid code and are linked to that employer, whose admin sees and pays only their own staff. This keeps out sign-ups that never use the platform and turns PaySplit into a tool companies roll out to their employees. It needs an `employers` table, a code on sign-up and admin pages filtered by employer.
- **Going live:** Monnify business activation, transfer OTP switched off, and a fixed IP address for transfers (Monnify only accepts live transfers from whitelisted IPs).
- More countries through the region router, SMS alerts, and CBN-style **tiered accounts** with limits that rise as more identity is verified.

---

## Tech stack

**Frontend:** React 19, Vite, React Router, Recharts · **Backend:** Node.js, Express 5, zod, pg, Helmet, express-rate-limit · **Data and auth:** Supabase (Postgres + Auth, row-level security on) · **Providers:** Dojah (KYC), Monnify (accounts, transfers and webhooks), Brevo (email) · **Hosting:** Vercel + Render · **Tests:** Node test runner

## Use of AI

I built PaySplit with **Claude (Anthropic)** as a coding assistant and tutor. Claude helped plan the architecture from the Scope, wrote and explained code that I reviewed, ran and tested, and helped debug setup and deployment problems. I made the product decisions (for example, which providers to use, the review step for name mismatches, the swapping landing page, who can give admin access, and what to build first), tested every feature myself in the browser and with the sandboxes, and can explain how each part works.
