# Slate — personal finance tracker

A Next.js personal finance workspace with a graphite-gray interface, PHP amounts, and Asia/Manila dates. Each Supabase login has its own private tracker.

## Run locally

Requires Node.js 22 or newer and pnpm 11 (or npm).

```powershell
pnpm install
pnpm dev
```

Open http://localhost:3000. Without Supabase environment variables, the app opens `/demo`. This is a **separate sample workspace**, saved in the current browser tab’s session storage. Real accounts start with an empty ledger and a starter chart of accounts. Use Help & how it works → Reset demo workspace to restore the sample data.

If using npm instead of pnpm, run `npm install` and `npm run dev`. The checked-in lockfile is for pnpm; use pnpm for reproducible installs.

## Connect Supabase

1. Create a Supabase project.
2. Run `supabase/migrations/001_finance.sql` once in its SQL Editor. Alternatively, link the project using the Supabase CLI and run `supabase db push`. Future migrations must be appended; do not reapply or edit a migration already applied to production.
3. Copy `.env.example` to `.env.local`. Fill in the project URL and **publishable** API key from Supabase Project Settings → API. A legacy anon key can also be used in the publishable-key variable. The app never needs a service-role key.
4. In Authentication → Providers, enable Email and email confirmation. Set a minimum password length of at least 8 characters.
5. In Authentication → URL Configuration, set the Site URL to your application origin. Allow these redirect URLs, replacing the origin with your deployment’s origin:
   - `http://localhost:3000/auth/confirm`
   - `http://localhost:3000/auth/confirm?next=/reset-password`
   - `https://your-domain/auth/confirm`
   - `https://your-domain/auth/confirm?next=/reset-password`
6. The standard Supabase email templates using `{{ .ConfirmationURL }}` work with the PKCE confirmation route. If customizing templates to use token hashes, point them to `/auth/confirm?token_hash={{ .TokenHash }}&type=signup` for signup and `type=recovery` for recovery.
7. Configure production SMTP in Supabase for reliable confirmation and recovery email delivery. No bill reminder emails are sent by this app.
8. Restart the development server and open `/login` to create an account. Confirm your email before signing in.

Environment variables:

| Variable                               | Purpose                                                                                                     |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | Supabase project URL                                                                                        |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public/publishable Supabase key; safe in the browser because database authorization is enforced server-side |

## Deploy to Vercel

1. Push this source to a Git repository and import it into Vercel as a Next.js project, or use the Vercel CLI from this folder.
2. Set Node.js 22 or 24 and add the two environment variables above to the appropriate deployment environments. Authentication redirects use the current browser origin.
3. Deploy with the default Next.js build (`pnpm build`). The project requires the Next.js server runtime; it is not a static export.
4. Add the deployed origin and `/auth/confirm` redirects in Supabase Auth settings before creating accounts on that deployment.
5. Verify signup, confirmation, login, password recovery, and a small test transaction on the deployed app. Confirm a second account cannot see the first account’s records.

Supabase and Vercel resources are not automatically created by this repository. Keep `.env.local`, passwords, and private service keys out of source control.

## What’s included

- Dashboard with current balances, net worth, monthly cash-flow charts, spending breakdown, recent activity, and due payments.
- Income, expenses, credit card purchases, opening balances, transaction editing/deletion, search, account/type/month filters, pagination, and CSV export.
- Multiple cash, bank, and credit card accounts; transfers between cash/bank accounts.
- One-time, weekly, monthly, and yearly bill/payment schedules, manual credit card statements, overdue indicators, and partial payment recording.
- Money borrowed and lent, existing owings, and partial repayments.
- Editable five-type chart of accounts, protected account types after use, and account/schedule archiving.
- Email/password signup, email confirmation, sign-in/out, password reset, and private per-user storage.

## Accounting behavior

Amounts are integer centavos and entries have two balanced journal lines. Balances are derived from the ledger rather than independently mutable totals.

| Action              | Debit                 | Credit           |
| ------------------- | --------------------- | ---------------- |
| Income              | Cash/bank             | Income           |
| Cash/bank expense   | Expense               | Cash/bank        |
| Card purchase       | Expense               | Card liability   |
| Transfer            | Destination cash/bank | Source cash/bank |
| Card repayment      | Card liability        | Cash/bank        |
| Lending             | Receivable            | Cash/bank        |
| Borrowing           | Cash/bank             | Payable          |
| Receive repayment   | Cash/bank             | Receivable       |
| Repay borrowing     | Payable               | Cash/bank        |
| Existing receivable | Receivable            | Opening equity   |
| Existing payable    | Opening equity        | Payable          |

Scheduled bills do not accrue liabilities before payment. Recording a bill payment posts the expense; card repayments settle existing card debt and do not duplicate purchases. Enter the purchases or an opening card balance separately from the statement reminder. Recording a payment is bookkeeping only; the application does not move real money.

- Dashboard balances include entries dated on or before today. Reporting-month filters apply to transaction lists and income/expense charts, not current balance cards.
- Archived account balances remain included in totals. New entries cannot use archived accounts.
- Scheduled amounts and timing lock after any linked payment; paid schedules can still be renamed or archived. Create a new schedule for changed terms.
- To correct a linked debt or schedule payment, delete the payment in Transactions and record it again. The remaining balance recalculates automatically.
- Delete repayments before deleting an original owing. Existing owings use equity, so cash does not move.
- Payment and repayment dates cannot be in the future. Ordinary future-dated entries remain excluded from current balances and reports until their date.
- Recurrence preserves the original day, clamping month ends and leap days. Occurrences through the next 60 days are derived on page load and after changes; no scheduled background job is required.
- Negative cash balances are allowed to reflect records that need reconciliation. Overpayments of individual schedules and owings are rejected. Card credit balances are allowed.

## Data and security

All data tables have row-level security and owner-scoped composite foreign keys. Anonymous access is denied. Authenticated clients have read-only table access; writes go through an atomic database function that checks the authenticated owner, a locked workspace version, balanced entries, linked references, and overpayment limits. The SECURITY DEFINER function uses an empty search path and derives ownership from `auth.uid()`, never from caller-provided ownership fields.

Server actions validate commands and construct postings. Optimistic concurrency prevents one tab from overwriting another. Mutation IDs protect database retries. On save conflicts or uncertain failures, the app reloads the current workspace and asks the user to retry after reviewing it.

This version loads a personal workspace and atomically replaces its normalized records per mutation. It is designed for personal use, with a maximum of 1,000 accounts and 50,000 entries. For much larger workspaces, migrate to incremental command RPCs and server-side pagination. It does not include bank synchronization, multi-currency conversion, automatic interest/statement calculation, email bill reminders, or formal audit-history retention. Apply production database backups through your Supabase plan.

## Checks

```powershell
pnpm test
pnpm typecheck
pnpm build
```

The test suite covers ledger arithmetic, card payments without double counting, owings, recurrence edge cases, corrections, archives, and date validation. PostgreSQL integration tests use PGlite to apply the actual migration and check row isolation, rejected anonymous/direct writes, idempotency, optimistic concurrency, cross-user references, and full rollback of invalid journals. Hosted authentication/email delivery still requires verification against a configured Supabase project.
