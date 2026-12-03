import { z } from "zod";
import {
  accountSchema,
  debtSchema,
  entrySchema,
  occurrenceDates,
  scheduleSchema,
} from "./finance";
import type { FinanceState } from "./types";

const amount = z.number().int().nonnegative().max(999_999_999_999);
const stateSchema = z.object({
  accounts: z.array(accountSchema).min(1).max(1000),
  entries: z
    .array(
      entrySchema.extend({
        id: z.uuid(),
        lines: z
          .array(
            z.object({ accountId: z.uuid(), debit: amount, credit: amount }),
          )
          .length(2),
      }),
    )
    .max(50000),
  debts: z.array(debtSchema).max(10000),
  schedules: z.array(scheduleSchema).max(2000),
});
function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

/** Validate both the file shape and the relationships used by the ledger. */
export function validateState(input: unknown): FinanceState {
  const result = stateSchema.safeParse(input);
  if (!result.success)
    throw new Error(
      "This file contains invalid or unsupported finance records.",
    );
  const state = result.data;
  for (const rows of [
    state.accounts,
    state.entries,
    state.debts,
    state.schedules,
  ])
    ensure(
      new Set(rows.map((row) => row.id)).size === rows.length,
      "The backup contains duplicate record IDs.",
    );
  ensure(
    new Set(state.accounts.map((a) => a.code.toLowerCase())).size ===
      state.accounts.length,
    "The backup contains duplicate account codes.",
  );
  const accounts = new Map(state.accounts.map((a) => [a.id, a])),
    debts = new Map(state.debts.map((d) => [d.id, d])),
    schedules = new Map(state.schedules.map((s) => [s.id, s]));
  const paymentTotals = new Map<string, number>(),
    principal = new Map<string, number>(),
    repayments = new Map<string, number>(),
    repaymentEntries = new Map<string, FinanceState["entries"]>(),
    origins = new Map<string, FinanceState["entries"][number]>();
  const occurrenceLimits = new Map<string, string>(),
    dateCache = new Map<string, Set<string>>();
  for (const entry of state.entries)
    if (entry.scheduleId && entry.occurrenceDate) {
      const previous = occurrenceLimits.get(entry.scheduleId);
      if (!previous || entry.occurrenceDate > previous)
        occurrenceLimits.set(entry.scheduleId, entry.occurrenceDate);
    }
  const hasOccurrence = (
    schedule: FinanceState["schedules"][number],
    date: string,
  ) => {
    let dates = dateCache.get(schedule.id);
    if (!dates) {
      dates = new Set(
        occurrenceDates(schedule, occurrenceLimits.get(schedule.id) ?? date),
      );
      dateCache.set(schedule.id, dates);
    }
    return dates.has(date);
  };
  let totalAmount = 0;
  for (const a of state.accounts) {
    ensure(
      !["cash", "bank", "receivable"].includes(a.kind) || a.type === "asset",
      "An asset account has an invalid type.",
    );
    ensure(
      !["credit_card", "payable"].includes(a.kind) || a.type === "liability",
      "A liability account has an invalid type.",
    );
  }
  for (const s of state.schedules) {
    const target = accounts.get(s.targetAccountId);
    ensure(
      target &&
        (s.kind === "bill"
          ? target.type === "expense"
          : s.kind === "income"
            ? target.type === "income"
            : target.kind === "credit_card"),
      "A payment schedule references an invalid account.",
    );
    if (s.kind === "income") {
      const destination = s.destinationAccountId
        ? accounts.get(s.destinationAccountId)
        : undefined;
      ensure(
        destination &&
          (destination.kind === "cash" || destination.kind === "bank"),
        "An income schedule needs a valid receiving account.",
      );
    }
    ensure(
      !s.endDate || s.endDate >= s.startDate,
      "A payment schedule has an invalid end date.",
    );
  }
  for (const e of state.entries) {
    totalAmount += e.amount;
    ensure(
      Number.isSafeInteger(totalAmount),
      "The ledger is too large for exact centavo calculations.",
    );
    const a = accounts.get(e.accountId),
      b = accounts.get(e.offsetAccountId);
    ensure(
      a && b && a.id !== b.id,
      "A transaction references a missing or invalid account.",
    );
    ensure(
      e.lines.every(
        (l) =>
          accounts.has(l.accountId) &&
          ((l.debit > 0 && l.credit === 0) || (l.credit > 0 && l.debit === 0)),
      ),
      "A journal line is invalid.",
    );
    ensure(
      e.lines.reduce((n, l) => n + l.debit, 0) === e.amount &&
        e.lines.reduce((n, l) => n + l.credit, 0) === e.amount,
      "The backup contains an unbalanced transaction.",
    );
    let debitId = b.id,
      creditId = a.id;
    const cash = a.kind === "cash" || a.kind === "bank";
    if (e.kind === "income") {
      ensure(
        cash && b.type === "income",
        "An income transaction has invalid accounts.",
      );
      debitId = a.id;
      creditId = b.id;
      if (e.scheduleId) {
        const schedule = schedules.get(e.scheduleId);
        ensure(
          schedule?.kind === "income" &&
            schedule.targetAccountId === b.id &&
            e.occurrenceDate,
          "An income receipt references an invalid schedule.",
        );
        ensure(
          hasOccurrence(schedule, e.occurrenceDate),
          "An income receipt references a nonexistent expected date.",
        );
      }
    } else if (e.kind === "expense")
      ensure(
        (cash || a.kind === "credit_card") && b.type === "expense",
        "An expense transaction has invalid accounts.",
      );
    else if (e.kind === "transfer")
      ensure(
        cash && (b.kind === "cash" || b.kind === "bank"),
        "A transfer has invalid accounts.",
      );
    else if (e.kind === "opening") {
      ensure(
        (cash || a.kind === "credit_card") && b.type === "equity",
        "An opening balance has invalid accounts.",
      );
      if (a.type === "asset") {
        debitId = a.id;
        creditId = b.id;
      }
    } else if (
      e.kind === "lend" ||
      e.kind === "borrow" ||
      e.kind === "repayment"
    ) {
      const debt = e.debtId ? debts.get(e.debtId) : undefined;
      ensure(
        debt && b.kind === debt.direction,
        "An owing transaction references an invalid debt account.",
      );
      if (e.kind === "repayment") {
        ensure(cash, "A repayment needs a cash or bank account.");
        repayments.set(debt.id, (repayments.get(debt.id) ?? 0) + e.amount);
        const rows = repaymentEntries.get(debt.id) ?? [];
        rows.push(e);
        repaymentEntries.set(debt.id, rows);
        if (debt.direction === "receivable") {
          debitId = a.id;
          creditId = b.id;
        }
      } else {
        ensure(
          (cash || a.type === "equity") &&
            e.kind === (debt.direction === "receivable" ? "lend" : "borrow"),
          "An owing has invalid accounts or direction.",
        );
        ensure(
          !origins.has(debt.id),
          "An owing has more than one original entry.",
        );
        origins.set(debt.id, e);
        principal.set(debt.id, e.amount);
        if (e.kind === "borrow") {
          debitId = a.id;
          creditId = b.id;
        }
      }
    } else {
      const schedule = e.scheduleId ? schedules.get(e.scheduleId) : undefined;
      ensure(
        schedule &&
          schedule.kind !== "income" &&
          cash &&
          schedule.targetAccountId === b.id &&
          e.occurrenceDate,
        "A payment references an invalid schedule.",
      );
      ensure(
        e.kind === (schedule.kind === "bill" ? "bill_payment" : "card_payment"),
        "A payment has an invalid type.",
      );
      ensure(
        hasOccurrence(schedule, e.occurrenceDate),
        "A payment references a nonexistent due date.",
      );
    }
    ensure(
      !e.debtId || ["lend", "borrow", "repayment"].includes(e.kind),
      "An unrelated transaction references an owing.",
    );
    ensure(
      !e.scheduleId ||
        ["bill_payment", "card_payment", "income"].includes(e.kind),
      "An unrelated transaction references a schedule.",
    );
    if (e.scheduleId) {
      const schedule = schedules.get(e.scheduleId)!;
      const key = `${schedule.id}:${e.occurrenceDate}`,
        total = (paymentTotals.get(key) ?? 0) + e.amount;
      ensure(
        total <= schedule.amount,
        "A scheduled payment or receipt exceeds its total amount.",
      );
      paymentTotals.set(key, total);
    }
    ensure(
      Boolean(e.scheduleId) === Boolean(e.occurrenceDate),
      "A payment is missing its due date.",
    );
    ensure(
      e.lines.some((l) => l.accountId === debitId && l.debit === e.amount) &&
        e.lines.some((l) => l.accountId === creditId && l.credit === e.amount),
      "A journal does not match its transaction.",
    );
  }
  for (const d of state.debts) {
    const origin = origins.get(d.id);
    ensure(
      origin && (repayments.get(d.id) ?? 0) <= (principal.get(d.id) ?? 0),
      "An owing is missing its original entry or has been overpaid.",
    );
    ensure(
      (repaymentEntries.get(d.id) ?? []).every(
        (e) =>
          e.date >= origin.date && e.offsetAccountId === origin.offsetAccountId,
      ),
      "A repayment does not match its original owing.",
    );
  }
  return state;
}
export type Backup = {
  app: "slate-finance";
  formatVersion: 1;
  exportedAt: string;
  state: FinanceState;
};
export function createBackup(state: FinanceState): Backup {
  return {
    app: "slate-finance",
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    state: validateState(state),
  };
}
export function parseBackup(text: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("Choose a valid Slate JSON backup file.");
  }
  const envelope = z
    .object({
      app: z.literal("slate-finance"),
      formatVersion: z.literal(1),
      exportedAt: z.iso.datetime(),
      state: z.unknown(),
    })
    .safeParse(data);
  if (!envelope.success)
    throw new Error(
      "This is not a supported Slate backup. Choose a backup exported from Backups.",
    );
  return { ...envelope.data, state: validateState(envelope.data.state) };
}
export function downloadBackup(state: FinanceState) {
  const backup = createBackup(state),
    url = URL.createObjectURL(
      new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }),
    );
  const link = document.createElement("a");
  link.href = url;
  link.download = `slate-backup-${backup.exportedAt.replaceAll(":", "-").slice(0, 19)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
