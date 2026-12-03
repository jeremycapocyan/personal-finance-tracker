import { z } from "zod";
import type {
  Account,
  AccountType,
  Command,
  Debt,
  Entry,
  EntryInput,
  FinanceState,
  Occurrence,
  Schedule,
} from "./types";

const manilaDateFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Manila",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
export const today = () => manilaDateFormat.format(new Date());
const currencyFormat = (compact: boolean) =>
  new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: compact ? 0 : 2,
    maximumFractionDigits: compact ? 0 : 2,
  });
const pesoFormat = currencyFormat(false),
  compactPesoFormat = currencyFormat(true);
export const money = (centavos: number, compact = false) =>
  (compact ? compactPesoFormat : pesoFormat).format(centavos / 100);
export function cents(input: string) {
  if (!/^\d+(\.\d{1,2})?$/.test(input.trim()))
    throw new Error("Enter an amount with no more than two decimal places.");
  const [whole, fraction = ""] = input.trim().split(".");
  const value = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
  if (!Number.isSafeInteger(value) || value > 999_999_999_999)
    throw new Error("Amount is too large.");
  return value;
}
export const uid = () => crypto.randomUUID();
const labelFormat = (long: boolean) =>
  new Intl.DateTimeFormat("en-PH", {
    month: long ? "long" : "short",
    day: "numeric",
    ...(long ? { year: "numeric" } : {}),
    timeZone: "Asia/Manila",
  });
const shortDateFormat = labelFormat(false),
  longDateFormat = labelFormat(true);
export const dateLabel = (date: string, long = false) =>
  (long ? longDateFormat : shortDateFormat).format(
    new Date(`${date}T12:00:00+08:00`),
  );
export function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    Number.isFinite(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value &&
    value >= "1900-01-01" &&
    value <= "2200-12-31"
  );
}
export const normalDebit = (type: AccountType) =>
  type === "asset" || type === "expense";
/** Calculate all account balances in one ledger pass, in integer centavos. */
export function accountBalances(
  state: FinanceState,
  asOf = today(),
  from = "1900-01-01",
) {
  const amounts = new Map(state.accounts.map((a) => [a.id, 0]));
  for (const entry of state.entries) {
    if (entry.date > asOf || entry.date < from) continue;
    for (const line of entry.lines)
      amounts.set(
        line.accountId,
        (amounts.get(line.accountId) ?? 0) + line.debit - line.credit,
      );
  }
  for (const account of state.accounts)
    if (!normalDebit(account.type))
      amounts.set(account.id, -(amounts.get(account.id) ?? 0) || 0);
  return amounts;
}
export function balance(state: FinanceState, id: string, asOf = today()) {
  const account = state.accounts.find((a) => a.id === id);
  if (!account) return 0;
  return state.entries
    .filter((e) => e.date <= asOf)
    .flatMap((e) => e.lines)
    .filter((l) => l.accountId === id)
    .reduce(
      (sum, l) =>
        sum +
        (normalDebit(account.type) ? l.debit - l.credit : l.credit - l.debit),
      0,
    );
}
export const cashAccounts = (state: FinanceState) =>
  state.accounts.filter(
    (a) => !a.archived && (a.kind === "cash" || a.kind === "bank"),
  );
export function debtRemaining(state: FinanceState, debt: Debt, asOf = today()) {
  return state.entries
    .filter((e) => e.debtId === debt.id && e.date <= asOf)
    .reduce(
      (sum, e) => sum + (e.kind === "repayment" ? -e.amount : e.amount),
      0,
    );
}
export function emptyState(): FinanceState {
  const rows: [string, string, AccountType, Account["kind"]][] = [
    ["1000", "Cash on hand", "asset", "cash"],
    ["1010", "Bank account", "asset", "bank"],
    ["1100", "Money owed to me", "asset", "receivable"],
    ["2000", "Credit card", "liability", "credit_card"],
    ["2100", "Money I owe", "liability", "payable"],
    ["3000", "Opening equity", "equity", "general"],
    ["4000", "Salary", "income", "general"],
    ["4010", "Freelance & business", "income", "general"],
    ["4020", "Other income", "income", "general"],
    ["5000", "Food & dining", "expense", "general"],
    ["5010", "Shopping", "expense", "general"],
    ["5020", "Transport", "expense", "general"],
    ["5030", "Bills & utilities", "expense", "general"],
    ["5040", "Health & wellness", "expense", "general"],
    ["5050", "Entertainment", "expense", "general"],
    ["5060", "Other expenses", "expense", "general"],
  ];
  return {
    accounts: rows.map(([code, name, type, kind]) => ({
      id: uid(),
      code,
      name,
      type,
      kind,
      archived: false,
    })),
    entries: [],
    debts: [],
    schedules: [],
  };
}

export function occurrenceDates(schedule: Schedule, through: string): string[] {
  const dates: string[] = [];
  const limit =
    schedule.endDate && schedule.endDate < through ? schedule.endDate : through;
  const [year, month, day] = schedule.startDate.split("-").map(Number);
  for (let i = 0; i < 16000; i++) {
    let date: Date;
    if (schedule.frequency === "weekly")
      date = new Date(Date.UTC(year, month - 1, day + i * 7));
    else if (
      schedule.frequency === "monthly" ||
      schedule.frequency === "yearly"
    ) {
      const targetMonth =
        month - 1 + (schedule.frequency === "monthly" ? i : i * 12);
      const last = new Date(Date.UTC(year, targetMonth + 1, 0)).getUTCDate();
      date = new Date(Date.UTC(year, targetMonth, Math.min(day, last)));
    } else date = new Date(Date.UTC(year, month - 1, day));
    const iso = date.toISOString().slice(0, 10);
    if (iso > limit) break;
    dates.push(iso);
    if (schedule.frequency === "once") break;
  }
  return dates;
}
export function occurrences(
  state: FinanceState,
  through?: string,
  asOf = today(),
  flow: "payments" | "income" = "payments",
): Occurrence[] {
  const now = asOf;
  const horizon =
    through ??
    new Date(Date.parse(`${now}T00:00:00Z`) + 60 * 86400000)
      .toISOString()
      .slice(0, 10);
  const allocations = new Map<string, number>();
  for (const e of state.entries) {
    if (e.scheduleId && e.occurrenceDate && e.date <= asOf) {
      const key = `${e.scheduleId}:${e.occurrenceDate}`;
      allocations.set(key, (allocations.get(key) ?? 0) + e.amount);
    }
  }
  return state.schedules
    .filter((s) => (s.kind === "income") === (flow === "income"))
    .flatMap((schedule) =>
      occurrenceDates(schedule, horizon)
        .map((date) => {
          const paid = allocations.get(`${schedule.id}:${date}`) ?? 0;
          const remaining = Math.max(0, schedule.amount - paid);
          return {
            schedule,
            date,
            paid,
            remaining,
            status:
              remaining === 0
                ? "paid"
                : date < now
                  ? "overdue"
                  : paid > 0
                    ? "partial"
                    : "upcoming",
          } as Occurrence;
        })
        .filter((o) => !o.schedule.archived || o.paid > 0),
    )
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function incomeOccurrences(
  state: FinanceState,
  through?: string,
  asOf = today(),
) {
  return occurrences(state, through, asOf, "income");
}

const idSchema = z.uuid();
const dateSchema = z
  .string()
  .refine(validDate, "Enter a valid date between 1900 and 2200.");
const amountSchema = z
  .number()
  .int()
  .positive("Amount must be greater than zero.")
  .max(999_999_999_999);
const textSchema = z.string().trim().max(200);
export const accountSchema = z.object({
  id: idSchema,
  code: z.string().trim().min(1).max(20),
  name: textSchema.min(1),
  type: z.enum(["asset", "liability", "equity", "income", "expense"]),
  kind: z.enum([
    "cash",
    "bank",
    "credit_card",
    "receivable",
    "payable",
    "general",
  ]),
  archived: z.boolean(),
});
export const entrySchema = z.object({
  id: idSchema.optional(),
  kind: z.enum([
    "income",
    "expense",
    "transfer",
    "opening",
    "lend",
    "borrow",
    "repayment",
    "bill_payment",
    "card_payment",
  ]),
  date: dateSchema,
  amount: amountSchema,
  description: textSchema.min(1),
  payee: textSchema,
  accountId: idSchema,
  offsetAccountId: idSchema,
  debtId: idSchema.optional(),
  scheduleId: idSchema.optional(),
  occurrenceDate: dateSchema.optional(),
});
export const debtSchema = z.object({
  id: idSchema,
  person: textSchema.min(1),
  direction: z.enum(["receivable", "payable"]),
  dueDate: z.union([z.literal(""), dateSchema]),
  notes: z.string().max(1000),
});
export const scheduleSchema = z.object({
  id: idSchema,
  name: textSchema.min(1),
  kind: z.enum(["bill", "card", "income"]),
  amount: amountSchema,
  startDate: dateSchema,
  endDate: z.union([z.literal(""), dateSchema]),
  frequency: z.enum(["once", "weekly", "monthly", "yearly"]),
  targetAccountId: idSchema,
  destinationAccountId: idSchema.optional(),
  archived: z.boolean(),
});
export const commandSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("account.save"),
    account: accountSchema,
    openingBalance: z
      .number()
      .int()
      .nonnegative()
      .max(999_999_999_999)
      .optional(),
    date: dateSchema.optional(),
  }),
  z.object({ type: z.literal("entry.save"), entry: entrySchema }),
  z.object({ type: z.literal("entry.delete"), id: idSchema }),
  z.object({
    type: z.enum(["debt.create", "debt.update"]),
    debt: debtSchema,
    amount: amountSchema,
    date: dateSchema,
    accountId: z.union([z.literal(""), idSchema]),
    existing: z.boolean(),
  }),
  z.object({
    type: z.literal("debt.repay"),
    debtId: idSchema,
    amount: amountSchema,
    date: dateSchema,
    accountId: idSchema,
    description: textSchema,
  }),
  z.object({ type: z.literal("schedule.save"), schedule: scheduleSchema }),
  z.object({
    type: z.enum(["schedule.pay", "schedule.receive"]),
    scheduleId: idSchema,
    occurrenceDate: dateSchema,
    amount: amountSchema,
    date: dateSchema,
    accountId: idSchema,
  }),
]);

export function applyCommand(
  original: FinanceState,
  raw: Command,
): FinanceState {
  const parsed = commandSchema.safeParse(raw);
  if (!parsed.success)
    throw new Error(
      parsed.error.issues[0]?.message ?? "Check the form fields.",
    );
  const command = parsed.data;
  const state = structuredClone(original);
  const account = (id: string) => {
    const a = state.accounts.find((a) => a.id === id);
    if (!a || a.archived) throw new Error("Select an active account.");
    return a;
  };
  const special = (kind: Account["kind"]) => {
    const a = state.accounts.find((a) => a.kind === kind && !a.archived);
    if (!a) throw new Error(`An active ${kind} account is required.`);
    return a;
  };
  const equity = () => {
    const a = state.accounts.find((a) => a.type === "equity" && !a.archived);
    if (!a) throw new Error("An active equity account is required.");
    return a;
  };
  const cash = (id: string) => {
    const a = account(id);
    if (a.kind !== "cash" && a.kind !== "bank")
      throw new Error("Choose a cash or bank account.");
    return a;
  };
  const append = (input: EntryInput, debitId: string, creditId: string) => {
    if (debitId === creditId) throw new Error("Choose two different accounts.");
    const entry: Entry = {
      ...input,
      id: input.id ?? uid(),
      lines: [
        { accountId: debitId, debit: input.amount, credit: 0 },
        { accountId: creditId, debit: 0, credit: input.amount },
      ],
    };
    state.entries = [...state.entries.filter((e) => e.id !== entry.id), entry];
  };
  if (command.type === "account.save") {
    const a = command.account;
    const previous = state.accounts.find((x) => x.id === a.id);
    if (
      state.accounts.some(
        (x) => x.id !== a.id && x.code.toLowerCase() === a.code.toLowerCase(),
      )
    )
      throw new Error("This account code is already in use.");
    const used =
      state.entries.some((e) => e.lines.some((l) => l.accountId === a.id)) ||
      state.schedules.some(
        (s) => s.targetAccountId === a.id || s.destinationAccountId === a.id,
      );
    if (
      used &&
      previous &&
      (previous.type !== a.type || previous.kind !== a.kind)
    )
      throw new Error("Account type cannot change after it has been used.");
    if (
      (["cash", "bank", "receivable"].includes(a.kind) && a.type !== "asset") ||
      (["credit_card", "payable"].includes(a.kind) && a.type !== "liability")
    )
      throw new Error("Account category does not match its type.");
    if (
      a.archived &&
      state.schedules.some(
        (s) =>
          !s.archived &&
          (s.targetAccountId === a.id || s.destinationAccountId === a.id),
      )
    )
      throw new Error("Archive this account’s payment schedules first.");
    if (
      a.archived &&
      previous &&
      (previous.kind === "receivable" || previous.kind === "payable") &&
      state.debts.some(
        (d) =>
          d.direction === previous.kind &&
          debtRemaining(state, d, "2200-12-31") > 0,
      )
    )
      throw new Error(
        "Settle the outstanding owings before archiving this account.",
      );
    state.accounts = [...state.accounts.filter((x) => x.id !== a.id), a];
    if (!previous && command.openingBalance) {
      if (!["cash", "bank", "credit_card"].includes(a.kind))
        throw new Error(
          "Opening balances are supported for cash, bank, and card accounts.",
        );
      const eq = equity();
      append(
        {
          kind: "opening",
          date: command.date ?? today(),
          amount: command.openingBalance,
          description: `${a.name} opening balance`,
          payee: "",
          accountId: a.id,
          offsetAccountId: eq.id,
        },
        a.type === "asset" ? a.id : eq.id,
        a.type === "asset" ? eq.id : a.id,
      );
    }
  } else if (command.type === "entry.save") {
    const e = command.entry;
    const previous = e.id
      ? state.entries.find((x) => x.id === e.id)
      : undefined;
    if (e.id && !previous) throw new Error("Transaction no longer exists.");
    if (previous && (previous.debtId || previous.scheduleId))
      throw new Error(
        "Delete the linked payment and record it again to make a correction.",
      );
    if (
      e.debtId ||
      e.scheduleId ||
      e.occurrenceDate ||
      !["income", "expense", "transfer", "opening"].includes(e.kind)
    )
      throw new Error("Use the dedicated payment or owing form.");
    const a = account(e.accountId),
      b = account(e.offsetAccountId);
    if (e.kind === "income") {
      cash(a.id);
      if (b.type !== "income") throw new Error("Choose an income account.");
      append(e, a.id, b.id);
    }
    if (e.kind === "expense") {
      if (
        !["cash", "bank", "credit_card"].includes(a.kind) ||
        b.type !== "expense"
      )
        throw new Error("Choose a payment account and expense category.");
      append(e, b.id, a.id);
    }
    if (e.kind === "transfer") {
      cash(a.id);
      cash(b.id);
      append(e, b.id, a.id);
    }
    if (e.kind === "opening") {
      if (
        !["cash", "bank", "credit_card"].includes(a.kind) ||
        b.type !== "equity"
      )
        throw new Error("Choose a wallet or card and equity account.");
      append(
        e,
        a.type === "asset" ? a.id : b.id,
        a.type === "asset" ? b.id : a.id,
      );
    }
  } else if (command.type === "entry.delete") {
    const e = state.entries.find((x) => x.id === command.id);
    if (!e) throw new Error("Transaction no longer exists.");
    if (
      e.debtId &&
      e.kind !== "repayment" &&
      state.entries.some((x) => x.debtId === e.debtId && x.kind === "repayment")
    )
      throw new Error(
        "Delete this owing’s repayments before deleting its original transaction.",
      );
    state.entries = state.entries.filter((x) => x.id !== e.id);
    if (e.debtId && e.kind !== "repayment")
      state.debts = state.debts.filter((d) => d.id !== e.debtId);
  } else if (command.type === "debt.create" || command.type === "debt.update") {
    const debt = command.debt;
    const previous = state.debts.find((d) => d.id === debt.id);
    const origin =
      command.type === "debt.update"
        ? state.entries.find(
            (e) => e.debtId === debt.id && e.kind !== "repayment",
          )
        : undefined;
    if (command.type === "debt.create" && previous)
      throw new Error("This owing already exists.");
    if (command.type === "debt.update" && (!previous || !origin))
      throw new Error(
        "Owing no longer exists. Reopen the Owings page and try again.",
      );
    const repayments = state.entries.filter(
      (e) => e.debtId === debt.id && e.kind === "repayment",
    );
    const paid = repayments.reduce((sum, e) => sum + e.amount, 0);
    if (command.amount < paid)
      throw new Error(
        `Original amount cannot be less than the ${money(paid)} already repaid.`,
      );
    if (repayments.length && previous?.direction !== debt.direction)
      throw new Error(
        "Direction cannot change after a repayment. Correct the repayments first.",
      );
    if (repayments.some((e) => e.date < command.date))
      throw new Error(
        "The owing date cannot be later than an existing repayment.",
      );
    // Unchanged archived accounts may keep their historical posting. A newly
    // selected source or debt account must still be active.
    const priorSource = origin
      ? state.accounts.find((a) => a.id === origin.accountId)
      : undefined;
    const source = command.existing
      ? priorSource?.type === "equity"
        ? priorSource
        : equity()
      : priorSource?.id === command.accountId &&
          ["cash", "bank"].includes(priorSource.kind)
        ? priorSource
        : cash(command.accountId);
    const target =
      previous?.direction === debt.direction && origin
        ? state.accounts.find((a) => a.id === origin.offsetAccountId)!
        : special(debt.direction);
    state.debts = previous
      ? state.debts.map((d) => (d.id === debt.id ? debt : d))
      : [...state.debts, debt];
    if (previous)
      state.entries = state.entries.map((e) =>
        e.debtId === debt.id && e.kind === "repayment"
          ? {
              ...e,
              payee: debt.person,
              description:
                e.description === `Repayment · ${previous.person}`
                  ? `Repayment · ${debt.person}`
                  : e.description,
            }
          : e,
      );
    const receivable = debt.direction === "receivable";
    append(
      {
        ...(origin ? { id: origin.id } : {}),
        kind: receivable ? "lend" : "borrow",
        date: command.date,
        amount: command.amount,
        description: command.existing
          ? `Existing owing · ${debt.person}`
          : `${receivable ? "Lent to" : "Borrowed from"} ${debt.person}`,
        payee: debt.person,
        accountId: source.id,
        offsetAccountId: target.id,
        debtId: debt.id,
      },
      receivable ? target.id : source.id,
      receivable ? source.id : target.id,
    );
  } else if (command.type === "debt.repay") {
    const debt = state.debts.find((d) => d.id === command.debtId);
    if (!debt) throw new Error("Owing not found.");
    const origin = state.entries.find(
      (e) => e.debtId === debt.id && e.kind !== "repayment",
    );
    if (!origin || command.date < origin.date)
      throw new Error("Repayment cannot predate the owing.");
    if (command.amount > debtRemaining(state, debt, "2200-12-31"))
      throw new Error("Repayment exceeds the outstanding balance.");
    if (command.date > today())
      throw new Error("Record repayments on or before today.");
    const source = cash(command.accountId),
      target = account(origin.offsetAccountId);
    append(
      {
        kind: "repayment",
        date: command.date,
        amount: command.amount,
        description: command.description || `Repayment · ${debt.person}`,
        payee: debt.person,
        accountId: source.id,
        offsetAccountId: target.id,
        debtId: debt.id,
      },
      debt.direction === "receivable" ? source.id : target.id,
      debt.direction === "receivable" ? target.id : source.id,
    );
  } else if (command.type === "schedule.save") {
    const s = command.schedule,
      target = account(s.targetAccountId);
    if (
      s.kind === "bill"
        ? target.type !== "expense"
        : s.kind === "income"
          ? target.type !== "income"
          : target.kind !== "credit_card"
    )
      throw new Error("Choose an account matching the schedule type.");
    if (s.kind === "income") {
      if (!s.destinationAccountId)
        throw new Error("Choose where you expect to receive this income.");
      cash(s.destinationAccountId);
    }
    if (s.endDate && s.endDate < s.startDate)
      throw new Error("End date must follow the first due date.");
    const used = state.entries.some((e) => e.scheduleId === s.id);
    const previous = state.schedules.find((x) => x.id === s.id);
    if (
      used &&
      previous &&
      (
        [
          "kind",
          "amount",
          "startDate",
          "endDate",
          "frequency",
          "targetAccountId",
          "destinationAccountId",
        ] as const
      ).some((key) => previous[key] !== s[key])
    )
      throw new Error(
        "Schedules with recorded payments or receipts can only be renamed or archived. Create a new schedule for changed terms.",
      );
    state.schedules = [...state.schedules.filter((x) => x.id !== s.id), s];
  } else if (
    command.type === "schedule.pay" ||
    command.type === "schedule.receive"
  ) {
    const receiving = command.type === "schedule.receive";
    if (command.date > today())
      throw new Error(
        receiving
          ? "Record received income on or before today."
          : "Record payments on or before today.",
      );
    const schedule = state.schedules.find(
      (s) => s.id === command.scheduleId && !s.archived,
    );
    if (
      !schedule ||
      !occurrenceDates(schedule, command.occurrenceDate).includes(
        command.occurrenceDate,
      )
    )
      throw new Error("This payment occurrence does not exist.");
    if ((schedule.kind === "income") !== receiving)
      throw new Error(
        "Use Record receipt for expected income and Record payment for bills.",
      );
    const paid = state.entries
      .filter(
        (e) =>
          e.scheduleId === schedule.id &&
          e.occurrenceDate === command.occurrenceDate,
      )
      .reduce((sum, e) => sum + e.amount, 0);
    if (command.amount > schedule.amount - paid)
      throw new Error(
        receiving
          ? "Receipt exceeds the expected income remaining."
          : "Payment exceeds the amount remaining.",
      );
    const source = cash(command.accountId),
      target = account(schedule.targetAccountId);
    append(
      {
        kind: receiving
          ? "income"
          : schedule.kind === "bill"
            ? "bill_payment"
            : "card_payment",
        date: command.date,
        amount: command.amount,
        description: schedule.name,
        payee: schedule.name,
        accountId: source.id,
        offsetAccountId: target.id,
        scheduleId: schedule.id,
        occurrenceDate: command.occurrenceDate,
      },
      receiving ? source.id : target.id,
      receiving ? target.id : source.id,
    );
  }
  for (const e of state.entries) {
    if (e.lines.reduce((n, l) => n + l.debit - l.credit, 0) !== 0)
      throw new Error("Journal is not balanced.");
    if (e.lines.some((l) => !state.accounts.some((a) => a.id === l.accountId)))
      throw new Error("Journal account not found.");
  }
  return state;
}
