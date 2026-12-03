# Slate — personal finance tracker

A Next.js finance tracker with a graphite-gray interface, PHP amounts, and Asia/Manila dates. **No login, Supabase project, or API keys are needed.** Your tracker is saved in this browser using IndexedDB.

## Run locally

Requires Node.js 22 or newer and pnpm 11.

```powershell
pnpm install
pnpm dev
```

Open http://localhost:3000. A new browser starts with an empty ledger and a starter chart of accounts. Your records remain when you refresh, close the tab, or reopen the same website in the same browser profile.

The `/demo` page remains a separate sample workspace stored in session storage. Its sample records never enter your personal tracker. Old login and password-reset URLs redirect to the tracker.

## Backups and moving devices

1. Open **Backups & restore** in the sidebar, or use the backup icon at the top.
2. Choose **Download backup** to save all accounts, transactions, schedules, and owings in a portable JSON file.
3. To restore or move devices, open the tracker in the destination browser, choose the JSON backup, and review the record counts.
4. Download a backup of the destination tracker if you want to keep its records. Choose **Replace my tracker with this backup** to confirm replacement.

Imports are validated before any records change: supported format, account references, duplicate IDs, balanced journal lines, correct posting direction, owing balances, recurrence dates, and payment amounts. A failed import leaves existing records intact. Restores replace the workspace atomically.

Browser storage is tied to the exact website origin and browser profile. Localhost, a Vercel preview URL, and the production domain each have separate trackers. Use the same production address when returning to your records. Records do not automatically sync between devices. Clearing site data or deleting a browser profile removes its tracker. Private browsing may discard records when the session ends.

There is no account password: anyone using the same browser profile can open its tracker. Backups are unencrypted JSON files containing financial records; keep them somewhere private. Neither the ledger nor imported files are uploaded to an application server. Download backups regularly rather than relying on browser storage alone.

## Deploy to Vercel

1. Import the GitHub repository into Vercel, or use its existing connected project.
2. Use Node.js 22 or 24 and the default Next.js build, `pnpm build`.
3. No environment variables or database integration are required.
4. Push to `main` to deploy updates, then open the production domain.
5. Verify that a test transaction survives a refresh and that a full backup can be downloaded and restored.

Deployments update the application code without replacing the browser's IndexedDB records. Retain the database/store identifiers when changing the app; future data format changes require explicit migration rather than silently starting a new tracker.

## Features

- Dashboard: current cash/bank balances, net worth, monthly income/expenses, cash flow, spending breakdown, recent activity, due payments, and chart-of-accounts summary.
- Income, expenses, credit card purchases, opening balances, editing/deletion, search, monthly/account/type filters, pagination, and CSV export.
- Multiple cash, bank, and card accounts; transfers between cash and bank accounts.
- One-time, weekly, monthly, and yearly scheduled bills, manual card statements, overdue indicators, and partial payments.
- Future cash flow projections up to five years ahead, recurring expected income, partial income receipts, monthly forecasts, and dated funding-gap warnings.
- Money borrowed and lent, existing owings, and partial repayments.
- Edit an owing’s person, notes, due date, original amount, transaction date, and source account. Its original ledger entry and balances update together. Direction can change before repayments; afterward, amounts cannot fall below total repayments and the owing cannot move after a repayment date.
- Editable Assets, Liabilities, Equity, Income, and Expenses accounts, with account type protection and archiving.
- Persistent browser storage, cross-tab refresh, conflict detection, and full JSON backup export/import.
- Ledger health checks, a complete trial balance, and dated cash/bank/card statement comparisons without automatic adjustments.

CSV exports contain the filtered transaction list. Use the full JSON backup to restore the complete tracker.

## Accounting

### Checking that balances are accurate

Overview shows a ledger check with matching debit/credit balances, their difference, negative cash/bank warnings, and archived cash/bank balances that need review. Chart of accounts includes a trial balance and the accounting equation: assets = liabilities + opening equity + income − expenses. These checks establish internal consistency; they cannot confirm that every real transaction was entered.

In **Accounts**, choose an account and a date under **Compare with your real balance**, then enter counted cash or the closing balance from a bank/card statement for that same date. The tool shows the tracker balance and the difference in exact centavos. A card amount owed is positive; a card credit balance is negative. Comparisons are temporary and are not saved. They never insert an automatic adjustment. Investigate missing/duplicate transactions, incorrect dates, transfers, and opening balances before correcting the ledger.

Available money consistently includes active cash/bank accounts in Overview, bill coverage, and projections. Archived funds remain in net worth and accounting reports. Future owings are marked Planned and have zero current outstanding balance until their transaction date. Open tabs refresh dated reports when the Manila date changes or the tab becomes visible.

All account balances are aggregated in one pass, report lookups use account maps, and charts/filters are memoized. Backup validation reuses schedule occurrence dates and repayment groups. New writes validate the complete resulting workspace before committing, preventing a malformed link or an oversized ledger from being saved and failing at the next opening. Aggregate values must stay within JavaScript's exact integer range.

Recommended tracking routine:

1. Choose an opening date and enter each cash/bank balance and card amount owed once. Do not also enter transactions already included in that opening balance.
2. Enter actual income/expenses and both ends of a transfer as one Transfer. Record card purchases as expenses; card payments reduce the liability without becoming expenses again.
3. Record bill payments and expected-income receipts from their calendars so their remaining amounts update. Do not enter the same payment a second time as an unrelated transaction.
4. Compare each account against the same date's statement or counted cash. Review differences rather than forcing a balancing entry.
5. Review overdue bills, partial income receipts, owings, and the future cash-flow timeline regularly, then download a full backup.

Useful next improvements are saved reconciliation history, bank CSV import with duplicate review, and a separate everyday-spending budget. Cloud synchronization with protected access is another option if multiple-device access is needed; the current tracker remains browser-only.

### Future projections and expected income

Open **Projections** and choose a 30-day, 90-day, one-year, or custom horizon up to five years ahead. **Plan income** adds one-time, weekly, monthly, or yearly expected income with an income category and receiving cash/bank account. **Plan a bill** adds future bills or card statements. Income plans can be edited before receipts are recorded, and renamed or archived afterward. To change recorded financial terms, archive the old plan and create a new one.

The projection starts with today's funds in active cash/bank accounts. It adds unreceived income on its expected date, subtracts unpaid scheduled bills/card payments, and includes future-dated ledger transactions that change cash/bank funds. Internal transfers and credit-card purchases have no combined cash effect. Older unpaid bills reserve funds today; overdue expected income is excluded until its date is revised or a receipt is recorded. The **Include expected inflows** switch compares a scenario without future positive cash movements.

The dated timeline shows the balance after each event, including a first funding gap, lowest balance, and extra funds needed across the horizon. Outflows are processed before inflows on the same day, so it can flag a timing shortage even when the ending balance is positive. The chart shows daily closing balances; the timeline exposes temporary within-day gaps. Monthly summaries carry balances through quiet months too. Combined funds do not guarantee that a particular payment account is funded; transfer money as needed.

An income plan never changes actual balances. Use **Record receipt** in the expected-income calendar when money actually arrives, including partial receipts. Receipts post actual income and reduce the projected amount still expected, preventing double counting. Use this linked receipt action rather than entering the same income separately in Transactions. Correct a receipt by deleting it from Transactions and recording it again. Backups include income plans and receipts; existing backups remain compatible.

Projections estimate the listed events only. They exclude unplanned daily spending and owings without dated ledger transactions. The Overview monthly payment check remains a separate, conservative check using current funds and scheduled bills/card payments only.

### Monthly payment coverage

Use the reporting-month picker on Overview or Bills & payments to review a complete calendar of scheduled bills and card statements for that month, including months beyond the 60-day dashboard reminder window. Monthly totals show scheduled amounts, amounts already paid toward those items, and what remains.

The coverage check compares **current cash and bank balances in active accounts** with unpaid scheduled payments due by the selected month's end. It reserves funds for older unpaid payments too, and shows either the amount left or the shortfall. Payments already recorded through the calendar reduce both account balances and their linked occurrence's remaining amount, so they are not subtracted twice. On Bills & payments, expand the earlier-unpaid section to review and record those payments.

As selected for this version, this check covers scheduled bills and credit card payments only. Everyday spending budgets, personal owings, credit limits, receivables, and expected future income are not included. Enter every bill and card statement as a schedule, and record payments from the payment calendar. A covered status describes the listed scheduled payments, not all possible spending. The check always uses current balances and recorded payment status, even when viewing an earlier or later month. Archived schedules do not reserve funds.

Amounts are integer centavos. Transactions create two balanced journal lines; balances are calculated from those lines.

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

- Scheduled items are reminders until payment is recorded. A bill payment creates an expense; a card payment settles debt without duplicating purchases.
- Enter card purchases or an opening card balance separately from a statement reminder. The tracker records payments; it does not move real money.
- Dashboard balances include transactions dated on or before today. The reporting month affects charts and transaction lists, not current balance cards.
- Referenced account types cannot change; archived balances remain in totals. New transactions cannot use archived accounts.
- Paid schedules can be renamed or archived. Create a new schedule to change their financial terms.
- Correct linked payments by deleting and re-recording them. Delete repayments before an original owing.
- Repayments cannot exceed outstanding debts or predate their owing. Payment and repayment dates cannot be in the future.
- Recurrence preserves the original day and clamps month ends/leap days. Occurrences through the next 60 days are derived when opening the app.
- Negative cash balances and credit card credit balances are allowed for reconciliation. Individual owings and payment occurrences cannot be overpaid.

## Storage and concurrency

Each save runs in an IndexedDB read/write transaction. The current revision is checked before posting, so a second tab cannot silently overwrite an intervening save. The UI reports success only after the transaction commits. Failed writes keep the previous ledger. BroadcastChannel and visibility refresh keep other tabs up to date.

Imported and stored records are validated before use. Malformed existing data is not replaced with a blank tracker. Browser storage errors appear explicitly. The app supports up to 1,000 accounts and 50,000 entries in a backup; import files are limited to 50 MB.

## Checks

```powershell
pnpm test
pnpm typecheck
pnpm build
```

The tests cover ledger arithmetic, card payments without double counting, owings, recurrence edge cases, corrections, archives, and date validation. IndexedDB integration tests use fake-indexeddb to check reopening, concurrent initialization, competing saves, rejected stale writes, atomic restores, invalid imports, and malformed stored data. Backup tests check all record types and accounting integrity.
