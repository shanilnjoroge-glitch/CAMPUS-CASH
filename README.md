# CAMPUS CASH

A mobile-first Kenyan student opportunity marketplace. Initial launch focus: Kenyatta University, designed to expand to other campuses.

## Stack
- Node.js + Express
- PostgreSQL
- Vanilla HTML, CSS and JavaScript
- Render web service and managed PostgreSQL

## Local development
1. Install Node.js 20+ and PostgreSQL.
2. Create a database and copy `.env.example` to `.env`.
3. Set `DATABASE_URL` and a long random `JWT_SECRET`.
4. Run `npm install`, then `npm start`.
5. Open http://localhost:10000.

## Render deployment
- Build command: `npm install`
- Start command: `npm start`
- Health check: `/api/health`
- Set `DATABASE_URL` from the Render PostgreSQL internal connection string.
- Set a unique `JWT_SECRET`, `ADMIN_EMAIL`, and strong `ADMIN_PASSWORD`.

## Important operating rules
- Registration is free.
- The first survey is free to access.
- KSh 50 survey rewards are illustrative listing defaults and must be funded by a real sponsor. Credit rewards only after human review and sponsor funding confirmation.
- Premium membership is KSh 200 for 30 days, optional and non-recurring. Do not activate it until payment confirmation is integrated.
- No withdrawal fee. Payout requests require available, approved wallet funds.
- No pyramid/referral-funded payouts or guaranteed-income promises.
- Do not list academic cheating, impersonation, or graded-work completion services.
- Verify Kenyan privacy, consumer-protection, tax and payment-provider obligations before public launch.

## Payment integration
Daraja credentials are not included in source. Configure verified production credentials and a public callback URL only after merchant approval. Implement signed/verified callback processing and idempotency before accepting live payments or automating payouts.

## Current implementation boundary
This first release provides registration/login, public job browsing, authenticated survey submissions, job applications, wallet ledger, payout requests and admin moderation endpoints. Premium checkout, M-Pesa STK/callbacks, messaging, disputes, referrals, and full admin review screens remain to be completed before production launch. Never treat a client-side success message as proof of payment.
