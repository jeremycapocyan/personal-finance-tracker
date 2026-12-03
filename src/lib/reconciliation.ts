import {
  accountBalances,
  cents,
  normalDebit,
  today,
  validDate,
} from "./finance";
import type { FinanceState } from "./types";

export function signedCents(value: string) {
  const text = value.trim();
  return text.startsWith("-") ? -cents(text.slice(1)) || 0 : cents(text);
}
export function compareBalance(
  state: FinanceState,
  accountId: string,
  date: string,
  actual: number,
  asOf = today(),
) {
  if (!validDate(date) || date > asOf)
    throw new Error("Choose a comparison date on or before today.");
  const account = state.accounts.find(
    (a) =>
      a.id === accountId && ["cash", "bank", "credit_card"].includes(a.kind),
  );
  if (!account) throw new Error("Choose a cash, bank, or credit card account.");
  if (!Number.isSafeInteger(actual) || Math.abs(actual) > 999_999_999_999)
    throw new Error("Enter a valid statement or counted balance.");
  const ledger = accountBalances(state, date).get(accountId) ?? 0;
  return {
    account,
    date,
    ledger,
    actual,
    difference: actual - ledger,
    matched: actual === ledger,
  };
}
export function ledgerHealth(
  state: FinanceState,
  asOf = today(),
  balances = accountBalances(state, asOf),
) {
  const rows = state.accounts.map((account) => {
    const value = balances.get(account.id) ?? 0,
      raw = normalDebit(account.type) ? value : -value;
    return {
      account,
      balance: value,
      debit: Math.max(0, raw),
      credit: Math.max(0, -raw),
    };
  });
  const debit = rows.reduce((n, r) => n + r.debit, 0),
    credit = rows.reduce((n, r) => n + r.credit, 0);
  const totals = (type: string) =>
    rows
      .filter((r) => r.account.type === type)
      .reduce((n, r) => n + r.balance, 0);
  const assets = totals("asset"),
    liabilities = totals("liability"),
    equity = totals("equity"),
    income = totals("income"),
    expenses = totals("expense");
  const unbalancedEntries = state.entries.filter(
    (e) =>
      e.date <= asOf &&
      (e.lines.reduce((n, l) => n + l.debit, 0) !== e.amount ||
        e.lines.reduce((n, l) => n + l.credit, 0) !== e.amount),
  ).length;
  const negativeWallets = rows.filter(
    (r) => ["cash", "bank"].includes(r.account.kind) && r.balance < 0,
  );
  const archivedFunds = rows.filter(
    (r) =>
      r.account.archived &&
      ["cash", "bank"].includes(r.account.kind) &&
      r.balance !== 0,
  );
  return {
    asOf,
    rows,
    debit,
    credit,
    difference: debit - credit,
    balanced: debit === credit && unbalancedEntries === 0,
    unbalancedEntries,
    assets,
    liabilities,
    equity,
    income,
    expenses,
    equationDifference: assets - liabilities - equity - income + expenses,
    negativeWallets,
    archivedFunds,
  };
}
export type LedgerHealth = ReturnType<typeof ledgerHealth>;
