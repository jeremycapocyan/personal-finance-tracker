export type AccountType =
  "asset" | "liability" | "equity" | "income" | "expense";
export type AccountKind =
  "cash" | "bank" | "credit_card" | "receivable" | "payable" | "general";
export type Account = {
  id: string;
  code: string;
  name: string;
  type: AccountType;
  kind: AccountKind;
  archived: boolean;
};
export type EntryKind =
  | "income"
  | "expense"
  | "transfer"
  | "opening"
  | "lend"
  | "borrow"
  | "repayment"
  | "bill_payment"
  | "card_payment";
export type Line = { accountId: string; debit: number; credit: number };
export type Entry = {
  id: string;
  kind: EntryKind;
  date: string;
  amount: number;
  description: string;
  payee: string;
  accountId: string;
  offsetAccountId: string;
  debtId?: string;
  scheduleId?: string;
  occurrenceDate?: string;
  lines: Line[];
};
export type Debt = {
  id: string;
  person: string;
  direction: "receivable" | "payable";
  dueDate: string;
  notes: string;
};
export type Schedule = {
  id: string;
  name: string;
  kind: "bill" | "card" | "income";
  amount: number;
  startDate: string;
  endDate: string;
  frequency: "once" | "weekly" | "monthly" | "yearly";
  targetAccountId: string;
  destinationAccountId?: string;
  archived: boolean;
};
export type FinanceState = {
  accounts: Account[];
  entries: Entry[];
  debts: Debt[];
  schedules: Schedule[];
};
export type Occurrence = {
  schedule: Schedule;
  date: string;
  paid: number;
  remaining: number;
  status: "paid" | "partial" | "overdue" | "upcoming";
};
export type EntryInput = Omit<Entry, "id" | "lines"> & { id?: string };
export type Command =
  | {
      type: "account.save";
      account: Account;
      openingBalance?: number;
      date?: string;
    }
  | { type: "entry.save"; entry: EntryInput }
  | { type: "entry.delete"; id: string }
  | {
      type: "debt.create" | "debt.update";
      debt: Debt;
      amount: number;
      date: string;
      accountId: string;
      existing: boolean;
    }
  | {
      type: "debt.repay";
      debtId: string;
      amount: number;
      date: string;
      accountId: string;
      description: string;
    }
  | { type: "schedule.save"; schedule: Schedule }
  | {
      type: "schedule.pay" | "schedule.receive";
      scheduleId: string;
      occurrenceDate: string;
      amount: number;
      date: string;
      accountId: string;
    };
