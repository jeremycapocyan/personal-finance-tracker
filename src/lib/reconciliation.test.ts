import { describe, expect, it } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import {
  accountBalances,
  applyCommand,
  balance,
  debtRemaining,
  emptyState,
  today,
  uid,
} from "./finance";
import { compareBalance, ledgerHealth, signedCents } from "./reconciliation";
import {
  chartData,
  monthlyCoverage,
  overview,
  periodTotals,
  spendingData,
} from "./reports";
import { projectCashFlow } from "./projections";
import { validateState } from "./backups";
import { LocalWorkspaceStore } from "./local-store";
import type { Command, EntryInput, Schedule } from "./types";

const AS_OF = "2026-11-15";
function fixture() {
  let state = emptyState();
  const id = (code: string) => state.accounts.find((a) => a.code === code)!.id;
  const run = (command: Command) => {
    state = applyCommand(state, command);
  };
  const post = (entry: Partial<EntryInput> = {}) =>
    run({
      type: "entry.save",
      entry: {
        kind: "income",
        amount: 100000,
        date: AS_OF,
        description: "Test entry",
        payee: "",
        accountId: id("1010"),
        offsetAccountId: id("4000"),
        ...entry,
      },
    });
  return {
    get state() {
      return state;
    },
    id,
    run,
    post,
  };
}
describe("account balance checks", () => {
  it("compares statement and counted balances without changing a single record", () => {
    const f = fixture();
    f.post();
    const original = structuredClone(f.state);
    expect(
      compareBalance(f.state, f.id("1010"), AS_OF, 100000, AS_OF),
    ).toMatchObject({ ledger: 100000, difference: 0, matched: true });
    expect(
      compareBalance(f.state, f.id("1010"), AS_OF, 95000, AS_OF),
    ).toMatchObject({ difference: -5000, matched: false });
    expect(f.state).toEqual(original);
  });
  it("compares a statement on its own date, excluding later and future entries", () => {
    const f = fixture();
    f.post({ date: "2026-11-01" });
    f.post({ date: "2026-11-12", amount: 12345 });
    f.post({ date: "2027-01-01", amount: 99999 });
    expect(
      compareBalance(f.state, f.id("1010"), "2026-11-10", 100000, AS_OF)
        .matched,
    ).toBe(true);
    expect(
      compareBalance(f.state, f.id("1010"), AS_OF, 112345, AS_OF).matched,
    ).toBe(true);
  });
  it("handles card debt and credit balances with the right sign", () => {
    const f = fixture();
    f.post({
      kind: "expense",
      accountId: f.id("2000"),
      offsetAccountId: f.id("5000"),
      amount: 50000,
    });
    expect(
      compareBalance(f.state, f.id("2000"), AS_OF, 50000, AS_OF).matched,
    ).toBe(true);
    const schedule: Schedule = {
      id: uid(),
      name: "Card",
      kind: "card",
      amount: 60000,
      startDate: AS_OF,
      endDate: "",
      frequency: "once",
      targetAccountId: f.id("2000"),
      archived: false,
    };
    f.run({ type: "schedule.save", schedule });
    f.run({
      type: "schedule.pay",
      scheduleId: schedule.id,
      occurrenceDate: AS_OF,
      date: AS_OF,
      amount: 60000,
      accountId: f.id("1010"),
    });
    expect(
      compareBalance(f.state, f.id("2000"), AS_OF, -10000, AS_OF).matched,
    ).toBe(true);
  });
  it("supports negative statement amounts and rejects rounding or nonnumeric inputs", () => {
    expect(signedCents(" -12.34 ")).toBe(-1234);
    expect(signedCents("0.01")).toBe(1);
    expect(signedCents("-0.00")).toBe(0);
    for (const value of ["1.001", "--1", "NaN", "1e2", ""])
      expect(() => signedCents(value)).toThrow();
  });
  it("rejects invalid account selections, dates, and precision", () => {
    const f = fixture();
    expect(() =>
      compareBalance(f.state, f.id("4000"), AS_OF, 0, AS_OF),
    ).toThrow("cash, bank");
    for (const date of ["2026-11-16", "2026-02-30", ""])
      expect(() =>
        compareBalance(f.state, f.id("1010"), date, 0, AS_OF),
      ).toThrow("date");
    expect(() =>
      compareBalance(f.state, f.id("1010"), AS_OF, 1.2, AS_OF),
    ).toThrow("valid statement");
  });
});
describe("ledger consistency and reporting", () => {
  it("keeps trial balance and the accounting equation equal after mixed operations, edits, and deletion", () => {
    const f = fixture();
    let seed = 12345;
    const random = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed;
    };
    for (let i = 0; i < 180; i++) {
      const amount = (random() % 100000) + 1,
        action = i % 4;
      if (action === 0) f.post({ amount });
      if (action === 1)
        f.post({ kind: "expense", amount, offsetAccountId: f.id("5000") });
      if (action === 2)
        f.post({
          kind: "expense",
          amount,
          accountId: f.id("2000"),
          offsetAccountId: f.id("5010"),
        });
      if (action === 3)
        f.post({ kind: "transfer", amount, offsetAccountId: f.id("1000") });
      expect(ledgerHealth(f.state, AS_OF)).toMatchObject({
        balanced: true,
        difference: 0,
        equationDifference: 0,
      });
    }
    const first = f.state.entries[0];
    f.post({ ...first, amount: 123 });
    f.run({ type: "entry.delete", id: f.state.entries[1].id });
    const health = ledgerHealth(f.state, AS_OF);
    expect(health.debit).toBe(health.credit);
    expect(health.equationDifference).toBe(0);
    expect(validateState(f.state)).toEqual(f.state);
    const balances = accountBalances(f.state, AS_OF);
    for (const a of f.state.accounts)
      expect(balances.get(a.id)).toBe(balance(f.state, a.id, AS_OF));
    const period = periodTotals(f.state, "2026-11", AS_OF),
      spending = spendingData(f.state, "2026-11", AS_OF);
    expect(Math.round(spending.reduce((n, r) => n + r.value, 0) * 100)).toBe(
      period.expense,
    );
    expect(chartData(f.state, "2026-11", AS_OF).at(-1)).toMatchObject({
      income: period.income / 100,
      expenses: period.expense / 100,
    });
  });
  it("detects an unbalanced journal even when its accounts have offsetting errors", () => {
    const f = fixture();
    f.post();
    f.post();
    f.state.entries[0].lines[0].debit += 1;
    f.state.entries[1].lines[0].debit -= 1;
    expect(ledgerHealth(f.state, AS_OF)).toMatchObject({
      difference: 0,
      balanced: false,
      unbalancedEntries: 2,
    });
  });
  it("excludes archived cash from available money consistently while preserving net worth", () => {
    const f = fixture();
    f.post();
    f.post({ accountId: f.id("1000"), amount: 20000 });
    const bank = f.state.accounts.find((a) => a.id === f.id("1010"))!;
    f.run({ type: "account.save", account: { ...bank, archived: true } });
    expect(overview(f.state, AS_OF)).toMatchObject({
      available: 20000,
      cash: 20000,
      bank: 0,
      netWorth: 120000,
    });
    expect(monthlyCoverage(f.state, "2026-11", AS_OF).available).toBe(20000);
    expect(projectCashFlow(f.state, "2026-12-01", true, AS_OF).opening).toBe(
      20000,
    );
    expect(ledgerHealth(f.state, AS_OF).archivedFunds).toHaveLength(1);
  });
  it("shows future owings as zero today and activates them on their date", () => {
    const f = fixture(),
      debt = {
        id: uid(),
        person: "Future loan",
        direction: "receivable" as const,
        dueDate: "",
        notes: "",
      };
    f.run({
      type: "debt.create",
      debt,
      amount: 50000,
      date: "2199-01-01",
      accountId: f.id("1010"),
      existing: false,
    });
    expect(debtRemaining(f.state, debt)).toBe(0);
    expect(debtRemaining(f.state, debt, "2199-01-01")).toBe(50000);
    expect(overview(f.state, AS_OF).receivable).toBe(0);
    expect(overview(f.state, "2199-01-01").receivable).toBe(50000);
  });
  it("keeps past and future monthly reports limited to actual postings at the cutoff", () => {
    const f = fixture();
    f.post({ date: "2026-10-31", amount: 22222 });
    f.post({ date: "2026-11-16", amount: 99999 });
    f.post({ kind: "expense", amount: 1001, offsetAccountId: f.id("5000") });
    expect(periodTotals(f.state, "2026-11", AS_OF)).toEqual({
      income: 0,
      expense: 1001,
    });
    expect(periodTotals(f.state, "2026-10", AS_OF).income).toBe(22222);
    expect(spendingData(f.state, "2026-12", AS_OF)).toEqual([]);
  });
  it("flags negative cash while maintaining a balanced ledger", () => {
    const f = fixture();
    f.post({ kind: "expense", amount: 1, offsetAccountId: f.id("5000") });
    const health = ledgerHealth(f.state, AS_OF);
    expect(health.balanced).toBe(true);
    expect(health.negativeWallets[0].balance).toBe(-1);
  });
});
describe("forecast allocation and write safeguards", () => {
  it("uses imported future linked payment and receipt dates once, with only their unallocated remainder projected", () => {
    const f = fixture();
    f.post({ amount: 200000 });
    const bill: Schedule = {
      id: uid(),
      name: "Bill",
      kind: "bill",
      amount: 80000,
      startDate: "2026-11-20",
      endDate: "",
      frequency: "once",
      targetAccountId: f.id("5030"),
      archived: false,
    };
    const salary: Schedule = {
      ...bill,
      id: uid(),
      name: "Salary",
      kind: "income",
      amount: 100000,
      targetAccountId: f.id("4000"),
      destinationAccountId: f.id("1010"),
    };
    for (const schedule of [bill, salary])
      f.run({ type: "schedule.save", schedule });
    f.run({
      type: "schedule.pay",
      scheduleId: bill.id,
      occurrenceDate: bill.startDate,
      amount: 30000,
      date: AS_OF,
      accountId: f.id("1010"),
    });
    f.run({
      type: "schedule.receive",
      scheduleId: salary.id,
      occurrenceDate: salary.startDate,
      amount: 40000,
      date: AS_OF,
      accountId: f.id("1010"),
    });
    for (const e of f.state.entries) if (e.scheduleId) e.date = "2026-11-18";
    expect(validateState(f.state)).toEqual(f.state);
    const report = projectCashFlow(f.state, "2026-11-30", true, AS_OF);
    expect(report).toMatchObject({
      opening: 200000,
      expectedInflows: 100000,
      expectedOutflows: 80000,
      closing: 220000,
    });
    expect(report.events.map((e) => [e.date, e.delta])).toEqual([
      ["2026-11-18", -30000],
      ["2026-11-18", 40000],
      ["2026-11-20", -50000],
      ["2026-11-20", 60000],
    ]);
  });
  it("keeps an early receipt inside the horizon even when its scheduled date is later", () => {
    const f = fixture(),
      salary: Schedule = {
        id: uid(),
        name: "Salary",
        kind: "income",
        amount: 100000,
        startDate: "2026-12-01",
        endDate: "",
        frequency: "once",
        targetAccountId: f.id("4000"),
        destinationAccountId: f.id("1010"),
        archived: false,
      };
    f.run({ type: "schedule.save", schedule: salary });
    f.run({
      type: "schedule.receive",
      scheduleId: salary.id,
      occurrenceDate: salary.startDate,
      amount: 100000,
      date: AS_OF,
      accountId: f.id("1010"),
    });
    f.state.entries[0].date = "2026-11-20";
    expect(projectCashFlow(f.state, "2026-11-30", true, AS_OF)).toMatchObject({
      opening: 0,
      expectedInflows: 100000,
      closing: 100000,
    });
    expect(
      projectCashFlow(f.state, "2026-12-31", true, AS_OF).events,
    ).toHaveLength(1);
  });
  it("rejects an orphan occurrence date before it can leave a workspace unreadable", async () => {
    const f = fixture(),
      store = new LocalWorkspaceStore(new IDBFactory());
    const initial = await store.load(f.state);
    const command: Command = {
      type: "entry.save",
      entry: {
        kind: "income",
        amount: 100,
        date: today(),
        description: "Invalid link",
        payee: "",
        accountId: f.id("1010"),
        offsetAccountId: f.id("4000"),
        occurrenceDate: today(),
      },
    };
    await expect(store.commit(initial.revision, command)).rejects.toThrow(
      "dedicated",
    );
    expect(await store.load(emptyState())).toEqual(initial);
    await store.close();
  });
  it("rejects aggregate amounts beyond exact integer precision", () => {
    const f = fixture();
    f.post({ amount: 999_999_999_999 });
    const sample = f.state.entries[0];
    const count = Math.floor(Number.MAX_SAFE_INTEGER / sample.amount) + 1;
    f.state.entries = Array.from({ length: count }, () => ({
      ...sample,
      id: uid(),
    }));
    expect(() => validateState(f.state)).toThrow("exact centavo");
  });
});
