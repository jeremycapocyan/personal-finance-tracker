import { describe, expect, it } from "vitest";
import { applyCommand, emptyState, uid } from "./finance";
import { monthDates, monthlyCoverage } from "./reports";
import type { Command, Schedule } from "./types";

const AS_OF = "2026-11-15";
function fixture() {
  let state = emptyState();
  const id = (code: string) => state.accounts.find((a) => a.code === code)!.id;
  const run = (command: Command) => {
    state = applyCommand(state, command);
  };
  run({
    type: "entry.save",
    entry: {
      kind: "opening",
      amount: 250000,
      date: "2026-10-01",
      description: "Cash",
      payee: "",
      accountId: id("1000"),
      offsetAccountId: id("3000"),
    },
  });
  const schedule = (overrides: Partial<Schedule> = {}) => {
    const s: Schedule = {
      id: uid(),
      name: "Internet",
      kind: "bill",
      amount: 100000,
      startDate: "2026-11-20",
      endDate: "",
      frequency: "once",
      targetAccountId: id("5030"),
      archived: false,
      ...overrides,
    };
    run({ type: "schedule.save", schedule: s });
    return s;
  };
  const report = (month = "2026-11") => monthlyCoverage(state, month, AS_OF);
  return {
    get state() {
      return state;
    },
    id,
    run,
    schedule,
    report,
  };
}
describe("monthly scheduled-payment coverage", () => {
  it("does not count card purchases again when reserving a scheduled statement payment", () => {
    const f = fixture();
    f.run({
      type: "entry.save",
      entry: {
        kind: "expense",
        amount: 100000,
        date: AS_OF,
        description: "Card groceries",
        payee: "",
        accountId: f.id("2000"),
        offsetAccountId: f.id("5000"),
      },
    });
    f.schedule({ kind: "card", targetAccountId: f.id("2000"), amount: 100000 });
    expect(f.report()).toMatchObject({
      available: 250000,
      required: 100000,
      afterPayments: 150000,
    });
  });
  it("shows exactly enough when current funds match the amount remaining", () => {
    const f = fixture();
    f.schedule({ amount: 250000 });
    expect(f.report()).toMatchObject({
      status: "covered",
      afterPayments: 0,
      coveragePercent: 100,
    });
  });
  it("does not carry already-paid older bills into this month's required funds", () => {
    const f = fixture(),
      bill = f.schedule({ startDate: "2026-10-20" });
    f.run({
      type: "schedule.pay",
      scheduleId: bill.id,
      occurrenceDate: bill.startDate,
      amount: bill.amount,
      date: "2026-10-20",
      accountId: f.id("1000"),
    });
    f.schedule();
    expect(f.report()).toMatchObject({
      earlierRemaining: 0,
      required: 100000,
      available: 150000,
      afterPayments: 50000,
    });
  });
  it("shows the remaining cash after this month's bills and card payments", () => {
    const f = fixture();
    f.schedule();
    f.schedule({ kind: "card", targetAccountId: f.id("2000"), amount: 80000 });
    expect(f.report()).toMatchObject({
      available: 250000,
      required: 180000,
      afterPayments: 70000,
      shortfall: 0,
      status: "covered",
    });
  });
  it("shows the exact shortfall instead of a covered status", () => {
    const f = fixture();
    f.schedule({ amount: 350000 });
    expect(f.report()).toMatchObject({
      required: 350000,
      afterPayments: -100000,
      shortfall: 100000,
      status: "shortfall",
      coveragePercent: 71,
    });
  });
  it("includes earlier unpaid bills and reveals their details", () => {
    const f = fixture();
    const earlier = f.schedule({
      name: "Overdue rent",
      startDate: "2026-10-30",
      amount: 200000,
    });
    f.schedule();
    const report = f.report();
    expect(report.earlierUnpaid[0].schedule.id).toBe(earlier.id);
    expect(report).toMatchObject({
      earlierRemaining: 200000,
      monthRemaining: 100000,
      required: 300000,
      shortfall: 50000,
    });
  });
  it("does not subtract a partial payment twice", () => {
    const f = fixture(),
      bill = f.schedule();
    const before = f.report();
    f.run({
      type: "schedule.pay",
      scheduleId: bill.id,
      occurrenceDate: bill.startDate,
      amount: 40000,
      date: AS_OF,
      accountId: f.id("1000"),
    });
    const after = f.report();
    expect(after).toMatchObject({
      available: 210000,
      monthRemaining: 60000,
      scheduled: 100000,
      paid: 40000,
    });
    expect(after.afterPayments).toBe(before.afterPayments);
  });
  it("removes fully paid occurrences from the amount still required", () => {
    const f = fixture(),
      bill = f.schedule();
    f.run({
      type: "schedule.pay",
      scheduleId: bill.id,
      occurrenceDate: bill.startDate,
      amount: bill.amount,
      date: AS_OF,
      accountId: f.id("1000"),
    });
    expect(f.report()).toMatchObject({
      required: 0,
      paid: 100000,
      status: "nothing_due",
      afterPayments: 150000,
    });
  });
  it("keeps an unchanged shortfall after partial payment", () => {
    const f = fixture(),
      bill = f.schedule({ amount: 300000 });
    f.run({
      type: "schedule.pay",
      scheduleId: bill.id,
      occurrenceDate: bill.startDate,
      amount: 100000,
      date: AS_OF,
      accountId: f.id("1000"),
    });
    expect(f.report()).toMatchObject({
      required: 200000,
      available: 150000,
      shortfall: 50000,
    });
  });
  it("does not count receivables, card balances, or expected future income as funds", () => {
    const f = fixture();
    f.run({
      type: "debt.create",
      debt: {
        id: uid(),
        person: "Alex",
        direction: "receivable",
        dueDate: "2026-11-20",
        notes: "",
      },
      amount: 500000,
      date: AS_OF,
      accountId: "",
      existing: true,
    });
    f.run({
      type: "entry.save",
      entry: {
        kind: "income",
        amount: 1000000,
        date: "2026-11-30",
        description: "Expected salary",
        payee: "",
        accountId: f.id("1010"),
        offsetAccountId: f.id("4000"),
      },
    });
    f.schedule({ amount: 300000 });
    expect(f.report()).toMatchObject({ available: 250000, shortfall: 50000 });
  });
  it("excludes archived account balances and archived schedules", () => {
    const f = fixture();
    const cash = f.state.accounts.find((a) => a.id === f.id("1000"))!;
    f.run({ type: "account.save", account: { ...cash, archived: true } });
    f.schedule({ archived: true, amount: 1000000 });
    f.schedule({ amount: 10000 });
    expect(f.report()).toMatchObject({
      available: 0,
      required: 10000,
      shortfall: 10000,
    });
  });
  it("supports selected months beyond the 60-day reminder horizon", () => {
    const f = fixture();
    f.schedule({ startDate: "2027-06-10", amount: 120000 });
    expect(f.report("2027-06")).toMatchObject({
      monthRemaining: 120000,
      required: 120000,
    });
    expect(f.report("2027-05").monthlyItems).toHaveLength(0);
  });
  it("reserves intervening monthly bills when checking a future month", () => {
    const f = fixture();
    f.schedule({
      frequency: "monthly",
      startDate: "2026-11-20",
      amount: 100000,
    });
    expect(f.report("2027-01")).toMatchObject({
      earlierRemaining: 200000,
      monthRemaining: 100000,
      required: 300000,
      shortfall: 50000,
    });
  });
  it("uses leap-year month ends and includes every weekly occurrence", () => {
    const f = fixture();
    f.schedule({
      frequency: "weekly",
      startDate: "2028-02-01",
      endDate: "2028-02-29",
      amount: 1000,
    });
    expect(f.report("2028-02").monthlyItems.map((o) => o.date)).toEqual([
      "2028-02-01",
      "2028-02-08",
      "2028-02-15",
      "2028-02-22",
      "2028-02-29",
    ]);
    expect(monthDates("2028-02").end).toBe("2028-02-29");
    expect(monthDates("2027-02").end).toBe("2027-02-28");
  });
  it("does not reserve later months' payments in the selected month", () => {
    const f = fixture();
    f.schedule({ startDate: "2026-12-01" });
    expect(f.report().required).toBe(0);
  });
  it("uses actual current balances without subtracting recorded everyday expenses again", () => {
    const f = fixture();
    f.schedule({ amount: 200000 });
    f.run({
      type: "entry.save",
      entry: {
        kind: "expense",
        amount: 100000,
        date: AS_OF,
        description: "Groceries",
        payee: "",
        accountId: f.id("1000"),
        offsetAccountId: f.id("5000"),
      },
    });
    expect(f.report()).toMatchObject({
      available: 150000,
      required: 200000,
      shortfall: 50000,
    });
  });
  it("handles no obligations and negative balances without a false covered status", () => {
    const f = fixture();
    expect(f.report()).toMatchObject({ status: "nothing_due", required: 0 });
    f.run({
      type: "entry.save",
      entry: {
        kind: "expense",
        amount: 300000,
        date: AS_OF,
        description: "Expense",
        payee: "",
        accountId: f.id("1000"),
        offsetAccountId: f.id("5000"),
      },
    });
    f.schedule();
    expect(f.report()).toMatchObject({
      available: -50000,
      coveragePercent: 0,
      status: "shortfall",
      shortfall: 150000,
    });
  });
  it("does not treat a payment dated after the as-of date as already paid", () => {
    const f = fixture(),
      bill = f.schedule();
    f.run({
      type: "schedule.pay",
      scheduleId: bill.id,
      occurrenceDate: bill.startDate,
      amount: bill.amount,
      date: "2026-11-20",
      accountId: f.id("1000"),
    });
    expect(f.report()).toMatchObject({
      paid: 0,
      required: 100000,
      available: 250000,
    });
  });
  it.each(["2026-13", "2026-00", "2026-1", "invalid", "1800-11"])(
    "rejects invalid month %s",
    (month) =>
      expect(() => monthlyCoverage(emptyState(), month)).toThrow(
        "valid reporting month",
      ),
  );
});
