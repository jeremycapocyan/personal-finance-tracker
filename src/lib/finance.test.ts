import { describe, expect, it } from "vitest";
import {
  applyCommand,
  balance,
  cents,
  debtRemaining,
  emptyState,
  occurrenceDates,
  occurrences,
  today,
  uid,
} from "./finance";
import { overview, periodTotals } from "./reports";
import type { EntryInput, FinanceState, Schedule } from "./types";

function fixture() {
  let state = emptyState();
  const id = (code: string) => state.accounts.find((a) => a.code === code)!.id;
  const post = (input: Partial<EntryInput> = {}) => {
    state = applyCommand(state, {
      type: "entry.save",
      entry: {
        kind: "income",
        amount: 100000,
        date: today(),
        description: "Test",
        payee: "",
        accountId: id("1010"),
        offsetAccountId: id("4000"),
        ...input,
      },
    });
    return state;
  };
  const command = (c: Parameters<typeof applyCommand>[1]) => {
    state = applyCommand(state, c);
    return state;
  };
  const schedule = (overrides: Partial<Schedule> = {}) => ({
    id: uid(),
    name: "Internet",
    kind: "bill" as const,
    amount: 100000,
    startDate: today(),
    endDate: "",
    frequency: "once" as const,
    targetAccountId: id("5030"),
    archived: false,
    ...overrides,
  });
  return {
    get state() {
      return state;
    },
    id,
    post,
    command,
    schedule,
  };
}
describe("precise PHP amounts", () => {
  it("converts decimal strings to centavos without rounding errors", () => {
    expect(cents("10.29")).toBe(1029);
    expect(cents("0.01")).toBe(1);
    expect(cents("1.1")).toBe(110);
  });
  it.each(["1.001", "-1", "NaN", "1e3", "", "1000000000000000"])(
    "rejects invalid amount %s",
    (value) => expect(() => cents(value)).toThrow(),
  );
});
describe("balanced ledger", () => {
  it("posts income and expenses to their accounts", () => {
    const f = fixture();
    f.post();
    f.post({ kind: "expense", amount: 25000, offsetAccountId: f.id("5000") });
    expect(balance(f.state, f.id("1010"))).toBe(75000);
    expect(periodTotals(f.state, today().slice(0, 7))).toEqual({
      income: 100000,
      expense: 25000,
    });
    expect(
      f.state.entries.every(
        (e) => e.lines.reduce((n, l) => n + l.debit - l.credit, 0) === 0,
      ),
    ).toBe(true);
  });
  it("transfers both sides without changing income, expenses, or net worth", () => {
    const f = fixture();
    f.post();
    const before = overview(f.state);
    f.post({ kind: "transfer", amount: 30000, offsetAccountId: f.id("1000") });
    expect(balance(f.state, f.id("1000"))).toBe(30000);
    expect(balance(f.state, f.id("1010"))).toBe(70000);
    expect(overview(f.state).netWorth).toBe(before.netWorth);
    expect(periodTotals(f.state, today().slice(0, 7))).toEqual({
      income: 100000,
      expense: 0,
    });
  });
  it("rejects a transfer to the same account and non-cash destinations", () => {
    const f = fixture();
    expect(() =>
      f.post({ kind: "transfer", offsetAccountId: f.id("1010") }),
    ).toThrow("different");
    expect(() =>
      f.post({ kind: "transfer", offsetAccountId: f.id("2000") }),
    ).toThrow("cash or bank");
  });
  it("counts card purchases once, with card repayments reducing liabilities", () => {
    const f = fixture();
    f.post();
    f.post({
      kind: "expense",
      amount: 50000,
      accountId: f.id("2000"),
      offsetAccountId: f.id("5000"),
    });
    const s = f.schedule({
      kind: "card",
      amount: 50000,
      targetAccountId: f.id("2000"),
    });
    f.command({ type: "schedule.save", schedule: s });
    f.command({
      type: "schedule.pay",
      scheduleId: s.id,
      occurrenceDate: s.startDate,
      amount: 30000,
      date: today(),
      accountId: f.id("1010"),
    });
    expect(balance(f.state, f.id("2000"))).toBe(20000);
    expect(balance(f.state, f.id("1010"))).toBe(70000);
    expect(periodTotals(f.state, today().slice(0, 7))).toEqual({
      income: 100000,
      expense: 50000,
    });
  });
  it("edits and deletes transactions without leaving stale postings", () => {
    const f = fixture();
    f.post();
    const e = f.state.entries[0];
    f.post({ ...e, amount: 50000 });
    expect(f.state.entries).toHaveLength(1);
    expect(balance(f.state, f.id("1010"))).toBe(50000);
    f.command({ type: "entry.delete", id: e.id });
    expect(balance(f.state, f.id("1010"))).toBe(0);
  });
  it("rejects missing or foreign-user account IDs", () => {
    const f = fixture();
    expect(() => f.post({ accountId: uid() })).toThrow("active account");
  });
  it("does not include future-dated transactions in current balances", () => {
    const f = fixture();
    f.post({ date: "2199-01-01" });
    expect(balance(f.state, f.id("1010"))).toBe(0);
    expect(periodTotals(f.state, "2199-01").income).toBe(0);
  });
  it("posts opening assets and card liabilities against equity", () => {
    const f = fixture();
    f.post({ kind: "opening", amount: 200000, offsetAccountId: f.id("3000") });
    f.post({
      kind: "opening",
      amount: 50000,
      accountId: f.id("2000"),
      offsetAccountId: f.id("3000"),
    });
    expect(overview(f.state).netWorth).toBe(150000);
    expect(balance(f.state, f.id("3000"))).toBe(150000);
    expect(periodTotals(f.state, today().slice(0, 7))).toEqual({
      income: 0,
      expense: 0,
    });
  });
});
describe("owings", () => {
  it.each(["receivable", "payable"] as const)(
    "handles partial %s repayments without affecting profit",
    (direction) => {
      const f = fixture();
      f.post();
      const debt = {
        id: uid(),
        direction,
        person: "Miguel",
        dueDate: "",
        notes: "",
      };
      f.command({
        type: "debt.create",
        debt,
        amount: 50000,
        date: today(),
        accountId: f.id("1010"),
        existing: false,
      });
      f.command({
        type: "debt.repay",
        debtId: debt.id,
        amount: 20000,
        date: today(),
        accountId: f.id("1010"),
        description: "",
      });
      expect(debtRemaining(f.state, debt)).toBe(30000);
      expect(
        balance(f.state, f.id(direction === "receivable" ? "1100" : "2100")),
      ).toBe(30000);
      expect(periodTotals(f.state, today().slice(0, 7))).toEqual({
        income: 100000,
        expense: 0,
      });
      expect(() =>
        f.command({
          type: "debt.repay",
          debtId: debt.id,
          amount: 30001,
          date: today(),
          accountId: f.id("1010"),
          description: "",
        }),
      ).toThrow("exceeds");
    },
  );
  it("records existing debts without fabricating cash movements", () => {
    const f = fixture();
    const debt = {
      id: uid(),
      direction: "payable" as const,
      person: "Alex",
      dueDate: "",
      notes: "",
    };
    f.command({
      type: "debt.create",
      debt,
      amount: 50000,
      date: today(),
      accountId: "",
      existing: true,
    });
    expect(overview(f.state).available).toBe(0);
    expect(overview(f.state).payable).toBe(50000);
  });
  it("protects original owing entries with repayments; deleting repayments restores amounts", () => {
    const f = fixture();
    const debt = {
      id: uid(),
      direction: "receivable" as const,
      person: "Alex",
      dueDate: "",
      notes: "",
    };
    f.command({
      type: "debt.create",
      debt,
      amount: 50000,
      date: today(),
      accountId: "",
      existing: true,
    });
    const original = f.state.entries[0];
    f.command({
      type: "debt.repay",
      debtId: debt.id,
      amount: 20000,
      date: today(),
      accountId: f.id("1000"),
      description: "",
    });
    expect(() => f.command({ type: "entry.delete", id: original.id })).toThrow(
      "repayments",
    );
    const payment = f.state.entries.find((e) => e.kind === "repayment")!;
    f.command({ type: "entry.delete", id: payment.id });
    expect(debtRemaining(f.state, debt)).toBe(50000);
  });
});
describe("schedules", () => {
  it("clamps month ends without drifting from the original day", () => {
    const f = fixture(),
      s = f.schedule({ startDate: "2024-01-31", frequency: "monthly" });
    expect(occurrenceDates(s, "2024-04-30")).toEqual([
      "2024-01-31",
      "2024-02-29",
      "2024-03-31",
      "2024-04-30",
    ]);
  });
  it("handles leap-year annual schedules and end dates", () => {
    const f = fixture(),
      s = f.schedule({
        startDate: "2024-02-29",
        frequency: "yearly",
        endDate: "2026-01-01",
      });
    expect(occurrenceDates(s, "2028-03-01")).toEqual([
      "2024-02-29",
      "2025-02-28",
    ]);
  });
  it("does not post a bill until payment is recorded; supports partial payments", () => {
    const f = fixture(),
      s = f.schedule();
    f.command({ type: "schedule.save", schedule: s });
    expect(f.state.entries).toHaveLength(0);
    f.command({
      type: "schedule.pay",
      scheduleId: s.id,
      occurrenceDate: s.startDate,
      amount: 40000,
      date: today(),
      accountId: f.id("1000"),
    });
    expect(occurrences(f.state)[0]).toMatchObject({
      remaining: 60000,
      status: "partial",
    });
    expect(periodTotals(f.state, today().slice(0, 7)).expense).toBe(40000);
    expect(() =>
      f.command({
        type: "schedule.pay",
        scheduleId: s.id,
        occurrenceDate: s.startDate,
        amount: 60001,
        date: today(),
        accountId: f.id("1000"),
      }),
    ).toThrow("exceeds");
  });
  it("rejects nonexistent occurrences and restores payment status after deletion", () => {
    const f = fixture(),
      s = f.schedule();
    f.command({ type: "schedule.save", schedule: s });
    expect(() =>
      f.command({
        type: "schedule.pay",
        scheduleId: s.id,
        occurrenceDate: "1900-01-01",
        amount: 100,
        date: today(),
        accountId: f.id("1000"),
      }),
    ).toThrow("does not exist");
    f.command({
      type: "schedule.pay",
      scheduleId: s.id,
      occurrenceDate: s.startDate,
      amount: s.amount,
      date: today(),
      accountId: f.id("1000"),
    });
    expect(occurrences(f.state)[0].status).toBe("paid");
    f.command({ type: "entry.delete", id: f.state.entries[0].id });
    expect(occurrences(f.state)[0].remaining).toBe(s.amount);
  });
  it("allows paid schedule renames but locks financial terms", () => {
    const f = fixture(),
      s = f.schedule();
    f.command({ type: "schedule.save", schedule: s });
    f.command({
      type: "schedule.pay",
      scheduleId: s.id,
      occurrenceDate: s.startDate,
      amount: 100,
      date: today(),
      accountId: f.id("1000"),
    });
    f.command({ type: "schedule.save", schedule: { ...s, name: "Renamed" } });
    expect(() =>
      f.command({ type: "schedule.save", schedule: { ...s, amount: 200000 } }),
    ).toThrow("only be renamed");
  });
  it("identifies overdue occurrences", () => {
    const f = fixture();
    f.command({
      type: "schedule.save",
      schedule: f.schedule({ startDate: "2020-01-01" }),
    });
    expect(occurrences(f.state)[0].status).toBe("overdue");
  });
});
describe("chart of accounts", () => {
  it("locks used account types but permits renaming", () => {
    const f = fixture();
    f.post();
    const a = f.state.accounts.find((a) => a.id === f.id("1010"))!;
    f.command({ type: "account.save", account: { ...a, name: "BDO" } });
    expect(() =>
      f.command({ type: "account.save", account: { ...a, kind: "cash" } }),
    ).toThrow("cannot change");
    expect(balance(f.state, a.id)).toBe(100000);
  });
  it("keeps archived balances in net worth and blocks new postings", () => {
    const f = fixture();
    f.post();
    const a = f.state.accounts.find((a) => a.id === f.id("1010"))!;
    f.command({ type: "account.save", account: { ...a, archived: true } });
    expect(overview(f.state).netWorth).toBe(100000);
    expect(() => f.post()).toThrow("active account");
  });
  it("rejects duplicate codes and malformed dates", () => {
    const f = fixture();
    expect(() =>
      f.command({
        type: "account.save",
        account: { ...f.state.accounts[0], id: uid() },
      }),
    ).toThrow("already in use");
    expect(() => f.post({ date: "2026-02-30" })).toThrow();
  });
});
