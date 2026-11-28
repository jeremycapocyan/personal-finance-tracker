"use client";
import { useState } from "react";
import {
  cents,
  today,
  uid,
  cashAccounts,
  money,
  debtRemaining,
} from "@/lib/finance";
import type {
  Account,
  Command,
  Debt,
  Entry,
  FinanceState,
  Occurrence,
  Schedule,
} from "@/lib/types";
import { Field } from "./ui";
export type FormSpec = {
  type:
    | "transaction"
    | "transfer"
    | "account"
    | "debt"
    | "repay"
    | "schedule"
    | "incomeSchedule"
    | "receive"
    | "pay";
  entry?: Entry;
  account?: Account;
  debt?: Debt;
  schedule?: Schedule;
  occurrence?: Occurrence;
  defaultDate?: string;
};
export const formTitle = (spec: FormSpec) =>
  ({
    transaction: spec.entry ? "Edit transaction" : "Add transaction",
    transfer: "Move your money",
    account: spec.account ? "Edit account" : "Add an account",
    debt: spec.debt ? "Edit owing" : "Add an owing",
    repay: "Record a repayment",
    schedule: spec.schedule ? "Edit payment schedule" : "Schedule a payment",
    pay: "Record a payment",
    incomeSchedule: spec.schedule
      ? "Edit expected income"
      : "Plan expected income",
    receive: "Record income received",
  })[spec.type];

export default function FinanceForm({
  spec,
  state,
  submit,
  close,
  busy,
}: {
  spec: FormSpec;
  state: FinanceState;
  submit: (command: Command) => Promise<void>;
  close: () => void;
  busy: boolean;
}) {
  const e = spec.entry,
    a = spec.account,
    s = spec.schedule,
    d = spec.debt;
  const debtOrigin =
    spec.type === "debt" && d
      ? state.entries.find((e) => e.debtId === d.id && e.kind !== "repayment")
      : undefined;
  const debtSource = debtOrigin
    ? state.accounts.find((a) => a.id === debtOrigin.accountId)
    : undefined;
  const debtRepayments =
    spec.type === "debt" && d
      ? state.entries.filter((e) => e.debtId === d.id && e.kind === "repayment")
      : [];
  const debtPaid = debtRepayments.reduce((sum, e) => sum + e.amount, 0);
  const [kind, setKind] = useState(
    e?.kind ?? (spec.type === "transfer" ? "transfer" : "expense"),
  );
  const [accountType, setAccountType] = useState<Account["type"]>(
    a?.type ?? "asset",
  );
  const [scheduleKind, setScheduleKind] = useState<Schedule["kind"]>(
    s?.kind ?? (spec.type === "incomeSchedule" ? "income" : "bill"),
  );
  const [existing, setExisting] = useState(debtSource?.type === "equity");
  const [error, setError] = useState("");
  const [selectedAccountId, setSelectedAccountId] = useState(
    e?.accountId ?? "",
  );
  const lockedSchedule = Boolean(
    s && state.entries.some((e) => e.scheduleId === s.id),
  );
  const accountOptions = (accounts: Account[]) =>
    accounts.map((a) => (
      <option key={a.id} value={a.id}>
        {a.name}
        {a.archived ? " (archived)" : ""}
      </option>
    ));
  const active = state.accounts.filter((a) => !a.archived);
  const wallets = cashAccounts(state);
  const debtWallets =
    debtSource &&
    ["cash", "bank"].includes(debtSource.kind) &&
    !wallets.some((a) => a.id === debtSource.id)
      ? [...wallets, debtSource]
      : wallets;
  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    if (busy) return;
    const data = new FormData(event.currentTarget),
      get = (key: string) => String(data.get(key) ?? "").trim();
    try {
      let command: Command;
      if (spec.type === "transaction" || spec.type === "transfer") {
        command = {
          type: "entry.save",
          entry: {
            ...(e ? { id: e.id } : {}),
            kind,
            amount: cents(get("amount")),
            date: get("date"),
            description: get("description"),
            payee: get("payee"),
            accountId: get("accountId"),
            offsetAccountId: get("offsetAccountId"),
          },
        };
      } else if (spec.type === "account") {
        const account: Account = {
          id: a?.id ?? uid(),
          name: get("name"),
          code: get("code"),
          type:
            a &&
            state.entries.some((e) => e.lines.some((l) => l.accountId === a.id))
              ? a.type
              : accountType,
          kind: get("accountKind") as Account["kind"],
          archived: get("archived") === "on",
        };
        command = {
          type: "account.save",
          account,
          ...(!a && get("openingBalance")
            ? {
                openingBalance: cents(get("openingBalance")),
                date: get("date"),
              }
            : {}),
        };
      } else if (spec.type === "debt") {
        command = {
          type: d ? "debt.update" : "debt.create",
          debt: {
            id: d?.id ?? uid(),
            person: get("person"),
            direction: get("direction") as Debt["direction"],
            dueDate: get("dueDate"),
            notes: get("notes"),
          },
          amount: cents(get("amount")),
          date: get("date"),
          accountId: get("accountId"),
          existing,
        };
      } else if (spec.type === "repay") {
        command = {
          type: "debt.repay",
          debtId: spec.debt!.id,
          amount: cents(get("amount")),
          date: get("date"),
          accountId: get("accountId"),
          description: get("description"),
        };
      } else if (spec.type === "schedule" || spec.type === "incomeSchedule") {
        const schedule: Schedule = lockedSchedule
          ? { ...s!, name: get("name"), archived: get("archived") === "on" }
          : {
              id: s?.id ?? uid(),
              name: get("name"),
              kind: scheduleKind,
              amount: cents(get("amount")),
              startDate: get("startDate"),
              endDate: get("endDate"),
              frequency: get("frequency") as Schedule["frequency"],
              targetAccountId: get("targetAccountId"),
              ...(scheduleKind === "income"
                ? { destinationAccountId: get("destinationAccountId") }
                : {}),
              archived: get("archived") === "on",
            };
        command = { type: "schedule.save", schedule };
      } else {
        command = {
          type: spec.type === "receive" ? "schedule.receive" : "schedule.pay",
          scheduleId: spec.occurrence!.schedule.id,
          occurrenceDate: spec.occurrence!.date,
          amount: cents(get("amount")),
          date: get("date"),
          accountId: get("accountId"),
        };
      }
      await submit(command);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Check your entries and try again.",
      );
    }
  }
  const amountField = (value?: number, label = "Amount (PHP)") => (
    <Field label={label}>
      <div className="currency-input">
        <span>₱</span>
        <input
          name="amount"
          inputMode="decimal"
          placeholder="0.00"
          defaultValue={
            value === undefined ? undefined : (value / 100).toFixed(2)
          }
          pattern="[0-9]+(\.[0-9]{1,2})?"
          required
          autoFocus
        />
      </div>
    </Field>
  );
  const dateField = (
    <Field label="Transaction date">
      <input
        type="date"
        name="date"
        defaultValue={e?.date ?? debtOrigin?.date ?? today()}
        min="1900-01-01"
        max={
          ["pay", "repay", "receive"].includes(spec.type)
            ? today()
            : "2200-12-31"
        }
        required
      />
    </Field>
  );
  const cashField = (
    <Field
      label={
        spec.type === "receive" ||
        (spec.type === "repay" && spec.debt?.direction === "receivable")
          ? "Receive into"
          : "Payment account"
      }
    >
      <select
        name="accountId"
        required
        defaultValue={
          debtOrigin && debtSource?.type !== "equity"
            ? debtOrigin.accountId
            : (spec.occurrence?.schedule.destinationAccountId ??
              wallets[0]?.id ??
              "")
        }
      >
        <option value="" disabled>
          Select an account
        </option>
        {accountOptions(spec.type === "debt" ? debtWallets : wallets)}
      </select>
    </Field>
  );
  const accountUsed = Boolean(
    a &&
    (state.entries.some((e) => e.lines.some((l) => l.accountId === a.id)) ||
      state.schedules.some(
        (s) => s.targetAccountId === a.id || s.destinationAccountId === a.id,
      )),
  );
  return (
    <form onSubmit={onSubmit} className="finance-form">
      {(spec.type === "transaction" || spec.type === "transfer") && (
        <>
          {!e && spec.type === "transaction" && (
            <div className="segmented transaction-tabs">
              {(["expense", "income", "opening"] as const).map((k) => (
                <button
                  type="button"
                  key={k}
                  className={kind === k ? "active" : ""}
                  onClick={() => {
                    setKind(k);
                    setSelectedAccountId("");
                  }}
                >
                  {k === "opening"
                    ? "Opening balance"
                    : k === "income"
                      ? "Income"
                      : "Expense"}
                </button>
              ))}
            </div>
          )}
          {amountField(e?.amount)}
          <div className="form-grid">
            <Field
              label={
                kind === "income"
                  ? "Receive into"
                  : kind === "transfer"
                    ? "From account"
                    : "Account"
              }
            >
              <select
                name="accountId"
                required
                value={selectedAccountId}
                onChange={(event) => setSelectedAccountId(event.target.value)}
              >
                <option value="" disabled>
                  Select an account
                </option>
                {accountOptions(
                  kind === "income" || kind === "transfer"
                    ? wallets
                    : active.filter((a) =>
                        ["cash", "bank", "credit_card"].includes(a.kind),
                      ),
                )}
              </select>
            </Field>
            <Field
              label={
                kind === "transfer"
                  ? "To account"
                  : kind === "opening"
                    ? "Equity account"
                    : "Category"
              }
            >
              <select
                name="offsetAccountId"
                required
                key={kind}
                defaultValue={e?.offsetAccountId ?? ""}
              >
                <option value="" disabled>
                  Select {kind === "transfer" ? "destination" : "category"}
                </option>
                {accountOptions(
                  kind === "transfer"
                    ? wallets.filter((a) => a.id !== selectedAccountId)
                    : active.filter(
                        (a) =>
                          a.type === (kind === "opening" ? "equity" : kind),
                      ),
                )}
              </select>
            </Field>
          </div>
          <Field label="Description">
            <input
              name="description"
              required
              maxLength={200}
              placeholder={
                kind === "transfer"
                  ? "e.g. ATM withdrawal"
                  : "What was this for?"
              }
              defaultValue={e?.description}
            />
          </Field>
          <div className="form-grid">
            {dateField}
            <Field label="Payee / source (optional)">
              <input
                name="payee"
                maxLength={200}
                placeholder="Person or business"
                defaultValue={e?.payee}
              />
            </Field>
          </div>
          {kind === "transfer" && (
            <p className="form-hint">
              Both accounts update together. Transfers don’t count as income or
              expenses.
            </p>
          )}
          {kind === "opening" && (
            <p className="form-hint">
              Set an existing cash, bank, or credit card balance against equity.
              This does not affect income or expenses.
            </p>
          )}
        </>
      )}
      {spec.type === "account" && (
        <>
          <div className="form-grid">
            <Field label="Account name">
              <input
                name="name"
                required
                maxLength={200}
                placeholder="e.g. BDO Savings"
                defaultValue={a?.name}
              />
            </Field>
            <Field label="Account code">
              <input
                name="code"
                required
                maxLength={20}
                placeholder="e.g. 1020"
                defaultValue={a?.code}
              />
            </Field>
          </div>
          <div className="form-grid">
            <Field label="Account type">
              <select
                name="accountType"
                value={accountType}
                disabled={accountUsed}
                onChange={(e) =>
                  setAccountType(e.target.value as Account["type"])
                }
              >
                {["asset", "liability", "equity", "income", "expense"].map(
                  (t) => (
                    <option key={t} value={t}>
                      {t.charAt(0).toUpperCase() + t.slice(1)}
                    </option>
                  ),
                )}
              </select>
            </Field>
            <Field label="Account category">
              <select
                key={accountType}
                name="accountKind"
                defaultValue={
                  a?.kind ??
                  (accountType === "asset"
                    ? "bank"
                    : accountType === "liability"
                      ? "credit_card"
                      : "general")
                }
                disabled={accountUsed}
              >
                {(accountType === "asset"
                  ? ["cash", "bank", "receivable", "general"]
                  : accountType === "liability"
                    ? ["credit_card", "payable", "general"]
                    : ["general"]
                ).map((k) => (
                  <option key={k} value={k}>
                    {k.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
              {accountUsed && (
                <input type="hidden" name="accountKind" value={a!.kind} />
              )}
            </Field>
          </div>
          {!a && (
            <div className="form-grid">
              <Field
                label="Opening balance (optional)"
                hint="Cash, bank, and card accounts only."
              >
                <input
                  name="openingBalance"
                  inputMode="decimal"
                  placeholder="0.00"
                />
              </Field>
              <Field label="Opening date">
                <input
                  name="date"
                  type="date"
                  defaultValue={today()}
                  min="1900-01-01"
                  max="2200-12-31"
                />
              </Field>
            </div>
          )}
          {a && (
            <label className="checkbox-field">
              <input
                type="checkbox"
                name="archived"
                defaultChecked={a.archived}
              />{" "}
              Archive this account
            </label>
          )}
          <p className="form-hint">
            Balances come from your ledger. Referenced accounts are kept for an
            accurate history.
          </p>
        </>
      )}
      {spec.type === "debt" && (
        <>
          <Field label="Who owes whom?">
            <select
              name="direction"
              defaultValue={d?.direction ?? "receivable"}
              disabled={debtRepayments.length > 0}
            >
              <option value="receivable">Someone owes me</option>
              <option value="payable">I owe someone</option>
            </select>
            {debtRepayments.length > 0 && (
              <input type="hidden" name="direction" value={d!.direction} />
            )}
          </Field>
          <Field label="Person’s name">
            <input
              name="person"
              maxLength={200}
              placeholder="e.g. Miguel Santos"
              required
              defaultValue={d?.person}
            />
          </Field>
          {amountField(
            debtOrigin?.amount,
            d ? "Original amount (PHP)" : "Amount (PHP)",
          )}
          {d && (
            <div className="form-summary">
              <span>{money(debtPaid)} already repaid</span>
              <strong>{money(debtRemaining(state, d))} outstanding</strong>
            </div>
          )}
          {debtRepayments.length > 0 && (
            <p className="form-hint">
              Repayments stay linked. The original amount must cover what’s
              already been repaid, and direction stays fixed.
            </p>
          )}
          <label className="checkbox-field">
            <input
              type="checkbox"
              checked={existing}
              onChange={(e) => setExisting(e.target.checked)}
            />{" "}
            This is an existing owing (no money moves today)
          </label>
          {!existing && cashField}
          <div className="form-grid">
            {dateField}
            <Field label="Due date (optional)">
              <input
                type="date"
                name="dueDate"
                min="1900-01-01"
                max="2200-12-31"
                defaultValue={d?.dueDate}
              />
            </Field>
          </div>
          <Field label="Notes (optional)">
            <textarea
              name="notes"
              maxLength={1000}
              placeholder="A little context for later"
              rows={2}
              defaultValue={d?.notes}
            />
          </Field>
          {d && (
            <p className="form-hint">
              Changing the original amount, transaction date, or account updates
              the original ledger entry and account balances.
            </p>
          )}
        </>
      )}
      {spec.type === "repay" && (
        <>
          <div className="form-summary">
            <span>
              {spec.debt!.direction === "receivable"
                ? "Receiving from"
                : "Paying back"}{" "}
              {spec.debt!.person}
            </span>
            <strong>{money(debtRemaining(state, spec.debt!))} remaining</strong>
          </div>
          {amountField(debtRemaining(state, spec.debt!))}
          {cashField}
          {dateField}
          <Field label="Notes (optional)">
            <input
              name="description"
              maxLength={200}
              placeholder="Repayment details"
            />
          </Field>
        </>
      )}
      {(spec.type === "schedule" || spec.type === "incomeSchedule") && (
        <>
          <Field
            label={scheduleKind === "income" ? "Income name" : "Payment name"}
          >
            <input
              name="name"
              required
              maxLength={200}
              placeholder={
                scheduleKind === "income"
                  ? "e.g. Monthly salary"
                  : "e.g. Internet subscription"
              }
              defaultValue={s?.name}
            />
          </Field>
          {lockedSchedule ? (
            <div className="notice">
              Payments or receipts have been recorded against this schedule. You
              can rename or archive it. To change the amount or dates, create a
              new schedule.
            </div>
          ) : (
            <>
              {scheduleKind !== "income" && (
                <Field label="Payment type">
                  <select
                    value={scheduleKind}
                    onChange={(e) =>
                      setScheduleKind(e.target.value as "bill" | "card")
                    }
                  >
                    <option value="bill">Bill or subscription</option>
                    <option value="card">Credit card statement</option>
                  </select>
                </Field>
              )}
              {amountField(s?.amount)}
              <Field
                label={
                  scheduleKind === "income"
                    ? "Income category"
                    : scheduleKind === "card"
                      ? "Credit card"
                      : "Expense category"
                }
              >
                <select
                  key={scheduleKind}
                  name="targetAccountId"
                  defaultValue={s?.targetAccountId ?? ""}
                  required
                >
                  <option value="" disabled>
                    Select an account
                  </option>
                  {accountOptions(
                    active.filter((a) =>
                      scheduleKind === "card"
                        ? a.kind === "credit_card"
                        : a.type ===
                          (scheduleKind === "income" ? "income" : "expense"),
                    ),
                  )}
                </select>
              </Field>
              {scheduleKind === "income" && (
                <Field label="Expected receiving account">
                  <select
                    name="destinationAccountId"
                    required
                    defaultValue={
                      s?.destinationAccountId ?? wallets[0]?.id ?? ""
                    }
                  >
                    <option value="" disabled>
                      Select an account
                    </option>
                    {accountOptions(wallets)}
                  </select>
                </Field>
              )}
              <div className="form-grid">
                <Field
                  label={
                    scheduleKind === "income"
                      ? "First expected date"
                      : "First due date"
                  }
                >
                  <input
                    name="startDate"
                    type="date"
                    required
                    defaultValue={s?.startDate ?? spec.defaultDate ?? today()}
                    min="1900-01-01"
                    max="2200-12-31"
                  />
                </Field>
                <Field label="Repeat">
                  <select
                    name="frequency"
                    defaultValue={s?.frequency ?? "once"}
                  >
                    <option value="once">Does not repeat</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                    <option value="yearly">Yearly</option>
                  </select>
                </Field>
              </div>
              <Field label="End date (optional)">
                <input
                  name="endDate"
                  type="date"
                  defaultValue={s?.endDate}
                  min="1900-01-01"
                  max="2200-12-31"
                />
              </Field>
            </>
          )}
          {s && (
            <label className="checkbox-field">
              <input
                type="checkbox"
                name="archived"
                defaultChecked={s.archived}
              />{" "}
              Archive this schedule
            </label>
          )}
          <p className="form-hint">
            {scheduleKind === "income"
              ? "Expected income appears in projections. Your actual balance changes only when you record a receipt."
              : "A due date is a reminder. Your balance changes only when you record a payment."}
          </p>
        </>
      )}
      {(spec.type === "pay" || spec.type === "receive") && (
        <>
          <div className="form-summary">
            <span>{spec.occurrence!.schedule.name}</span>
            <strong>{money(spec.occurrence!.remaining)} remaining</strong>
          </div>
          {amountField(spec.occurrence!.remaining)}
          {cashField}
          {dateField}
          <p className="form-hint">
            {spec.type === "receive"
              ? "Record only money you’ve actually received. Partial receipts reduce the expected amount still to come."
              : "Record only what you’ve paid. You can pay the remaining amount later."}
          </p>
        </>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <footer className="modal-actions">
        <button
          className="button secondary"
          type="button"
          disabled={busy}
          onClick={close}
        >
          Cancel
        </button>
        <button className="button primary" type="submit" disabled={busy}>
          {busy
            ? "Saving…"
            : spec.type === "transfer"
              ? "Confirm transfer"
              : spec.type === "receive"
                ? "Record receipt"
                : spec.type === "pay" || spec.type === "repay"
                  ? "Record payment"
                  : "Save changes"}
        </button>
      </footer>
    </form>
  );
}
