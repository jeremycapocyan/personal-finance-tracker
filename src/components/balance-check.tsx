"use client";
import { useMemo, useState } from "react";
import { Check, ListChecks, TriangleAlert } from "lucide-react";
import { dateLabel, money } from "@/lib/finance";
import {
  compareBalance,
  signedCents,
  type LedgerHealth,
} from "@/lib/reconciliation";
import type { FinanceState } from "@/lib/types";
import { Badge, Field } from "./ui";
import { useToday } from "./use-today";

export function LedgerCheck({
  health: h,
  onReview,
}: {
  health: LedgerHealth;
  onReview: () => void;
}) {
  return (
    <section
      className="panel ledger-check"
      aria-labelledby="ledger-check-title"
    >
      <div className="ledger-check-heading">
        <span className="payment-icon">
          {h.balanced ? <Check size={20} /> : <TriangleAlert size={20} />}
        </span>
        <div>
          <h2 id="ledger-check-title">
            {h.balanced
              ? "Your ledger is balanced"
              : "Your ledger needs review"}
          </h2>
          <p>
            Checked through {dateLabel(h.asOf, true)} ·{" "}
            {h.balanced
              ? "Debit and credit balances match."
              : `${money(Math.abs(h.difference))} difference; ${h.unbalancedEntries} invalid journal entries.`}
          </p>
        </div>
        <button className="button secondary" onClick={onReview}>
          <ListChecks size={16} />
          Check account balances
        </button>
      </div>
      <div className="ledger-check-totals">
        <span>
          Total debits<strong>{money(h.debit)}</strong>
        </span>
        <span>
          Total credits<strong>{money(h.credit)}</strong>
        </span>
        <span>
          Difference<strong>{money(h.difference)}</strong>
        </span>
      </div>
      {(h.negativeWallets.length > 0 || h.archivedFunds.length > 0) && (
        <p className="ledger-attention">
          {h.negativeWallets.length > 0 &&
            `${h.negativeWallets.length} cash/bank account(s) have negative balances. `}
          {h.archivedFunds.length > 0 &&
            `${h.archivedFunds.length} archived cash/bank account(s) still hold balances; those funds stay in net worth but are excluded from available money and payment coverage.`}
        </p>
      )}
      <p className="projection-note">
        Balanced books confirm the entries add up. Compare each account with a
        bank/card statement or counted cash to check that your records match
        real money.
      </p>
    </section>
  );
}

export default function BalanceCheck({ state }: { state: FinanceState }) {
  const asOf = useToday(),
    wallets = state.accounts.filter((a) =>
      ["cash", "bank", "credit_card"].includes(a.kind),
    );
  const [accountId, setAccountId] = useState(wallets[0]?.id ?? ""),
    [date, setDate] = useState(asOf),
    [value, setValue] = useState("");
  const selected = wallets.find((a) => a.id === accountId);
  const result = useMemo(() => {
    if (!value.trim()) return { comparison: null, error: "" };
    try {
      return {
        comparison: compareBalance(
          state,
          accountId,
          date,
          signedCents(value),
          asOf,
        ),
        error: "",
      };
    } catch (error) {
      return {
        comparison: null,
        error: error instanceof Error ? error.message : "Check your balance.",
      };
    }
  }, [state, accountId, date, value, asOf]);
  return (
    <section
      className="panel account-comparison"
      aria-labelledby="comparison-title"
    >
      <div className="panel-heading">
        <div>
          <h2 id="comparison-title">Compare with your real balance</h2>
          <p>
            Use a closing statement balance, or count your cash for the selected
            date.
          </p>
        </div>
        <ListChecks size={21} />
      </div>
      <div className="comparison-fields">
        <Field label="Account to check">
          <select
            value={accountId}
            onChange={(e) => {
              setAccountId(e.target.value);
              setValue("");
            }}
          >
            <option value="" disabled>
              Select an account
            </option>
            {wallets.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
                {a.archived ? " (archived)" : ""}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Balance as of">
          <input
            type="date"
            value={date}
            min="1900-01-01"
            max={asOf}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
        <Field
          label={
            selected?.kind === "cash"
              ? "Counted cash (PHP)"
              : selected?.kind === "credit_card"
                ? "Statement amount owed (PHP)"
                : "Statement closing balance (PHP)"
          }
        >
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            inputMode="decimal"
            placeholder="0.00"
          />
        </Field>
      </div>
      {result.error && (
        <p className="form-error comparison-message" role="alert">
          {result.error}
        </p>
      )}
      {result.comparison && (
        <div className="comparison-result" aria-live="polite">
          <div>
            <span>Tracker balance</span>
            <strong>{money(result.comparison.ledger)}</strong>
          </div>
          <div>
            <span>Your statement / count</span>
            <strong>{money(result.comparison.actual)}</strong>
          </div>
          <div>
            <span>Statement / count minus tracker</span>
            <strong>{money(result.comparison.difference)}</strong>
          </div>
          <Badge tone={result.comparison.matched ? "green" : "amber"}>
            {result.comparison.matched ? "Balances match" : "Review difference"}
          </Badge>
        </div>
      )}
      <p className="projection-note">
        Compare the same date and account. For cards, enter the amount owed as
        positive and a credit balance as negative. Review missing transactions,
        duplicate entries, transfers, and opening balances when there is a
        difference. This comparison is not saved and never changes your ledger
        automatically.
      </p>
    </section>
  );
}

export function TrialBalance({ health: h }: { health: LedgerHealth }) {
  return (
    <section className="panel trial-balance">
      <div className="panel-heading">
        <div>
          <h2>Trial balance</h2>
          <p>
            All accounts, including archived · through {dateLabel(h.asOf, true)}
          </p>
        </div>
        <Badge tone={h.balanced ? "green" : "red"}>
          {h.balanced ? "Balanced" : "Review needed"}
        </Badge>
      </div>
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Account</th>
              <th>Type</th>
              <th className="align-right">Debit balance</th>
              <th className="align-right">Credit balance</th>
            </tr>
          </thead>
          <tbody>
            {h.rows
              .filter((r) => r.debit !== 0 || r.credit !== 0)
              .map((r) => (
                <tr key={r.account.id}>
                  <td>
                    {r.account.code} · {r.account.name}
                    {r.account.archived ? " (archived)" : ""}
                  </td>
                  <td className="capitalize">{r.account.type}</td>
                  <td className="align-right amount">{money(r.debit)}</td>
                  <td className="align-right amount">{money(r.credit)}</td>
                </tr>
              ))}
          </tbody>
          <tfoot>
            <tr>
              <th>Total</th>
              <td />
              <th className="align-right amount">{money(h.debit)}</th>
              <th className="align-right amount">{money(h.credit)}</th>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="projection-note">
        Assets {money(h.assets)} = liabilities {money(h.liabilities)} + opening
        equity {money(h.equity)} + income {money(h.income)} − expenses{" "}
        {money(h.expenses)}. Equation difference: {money(h.equationDifference)}.
      </p>
    </section>
  );
}
