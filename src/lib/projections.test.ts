import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import {
  applyCommand,
  balance,
  emptyState,
  incomeOccurrences,
  occurrences,
  today,
  uid,
} from "./finance";
import { advanceDays, projectCashFlow, projectionLimit } from "./projections";
import { createBackup, parseBackup, validateState } from "./backups";
import { LocalWorkspaceStore } from "./local-store";
import { monthlyCoverage } from "./reports";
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
      amount: 100000,
      date: "2026-11-01",
      description: "Starting cash",
      payee: "",
      accountId: id("1000"),
      offsetAccountId: id("3000"),
    },
  });
  const schedule = (
    kind: Schedule["kind"],
    overrides: Partial<Schedule> = {},
  ) => {
    const plan: Schedule = {
      id: uid(),
      name: kind === "income" ? "Payday" : "Bill",
      kind,
      amount: 150000,
      startDate: "2026-11-20",
      endDate: "",
      frequency: "once",
      targetAccountId: id(
        kind === "income" ? "4000" : kind === "card" ? "2000" : "5030",
      ),
      ...(kind === "income" ? { destinationAccountId: id("1010") } : {}),
      archived: false,
      ...overrides,
    };
    run({ type: "schedule.save", schedule: plan });
    return plan;
  };
  const receive = (
    plan: Schedule,
    amount: number,
    occurrenceDate = plan.startDate,
  ) =>
    run({
      type: "schedule.receive",
      scheduleId: plan.id,
      occurrenceDate,
      amount,
      date: AS_OF,
      accountId: id("1010"),
    });
  const report = (end = "2026-12-31", includeIncome = true) =>
    projectCashFlow(state, end, includeIncome, AS_OF);
  return {
    get state() {
      return state;
    },
    id,
    run,
    schedule,
    receive,
    report,
  };
}
describe("future cash flow projections", () => {
  it("detects a shortage before payday even with a positive ending balance", () => {
    const f = fixture();
    f.schedule("bill");
    f.schedule("income", { startDate: "2026-11-25", amount: 200000 });
    expect(f.report()).toMatchObject({
      opening: 100000,
      closing: 150000,
      lowest: -50000,
      extraFunds: 50000,
      firstGap: { date: "2026-11-20", amount: 50000 },
    });
    expect(f.report().events.map((e) => e.runningBalance)).toEqual([
      -50000, 150000,
    ]);
  });
  it("processes same-day outflows before income", () => {
    const f = fixture();
    f.schedule("income");
    f.schedule("bill");
    expect(f.report().events.map((e) => e.source)).toEqual(["bill", "income"]);
    expect(f.report().extraFunds).toBe(50000);
  });
  it("compares current funds without expected inflows", () => {
    const f = fixture();
    f.schedule("bill");
    f.schedule("income");
    expect(f.report(undefined, false)).toMatchObject({
      expectedInflows: 0,
      closing: -50000,
    });
    expect(f.report().closing).toBe(100000);
  });
  it("reserves overdue bills today but excludes overdue unreceived income", () => {
    const f = fixture();
    f.schedule("bill", { startDate: "2026-11-10" });
    f.schedule("income", { startDate: "2026-11-10" });
    const r = f.report();
    expect(r.events).toHaveLength(1);
    expect(r.events[0]).toMatchObject({
      date: AS_OF,
      expectedDate: "2026-11-10",
      delta: -150000,
    });
    expect(r.overdueIncome).toHaveLength(1);
  });
  it("preserves month-end recurrence well beyond the dashboard reminder window", () => {
    const f = fixture();
    f.schedule("income", {
      startDate: "2026-12-31",
      frequency: "monthly",
      endDate: "2027-03-31",
    });
    expect(f.report("2027-06-30").events.map((e) => e.date)).toEqual([
      "2026-12-31",
      "2027-01-31",
      "2027-02-28",
      "2027-03-31",
    ]);
  });
  it("carries funds through quiet months and includes horizon endpoints", () => {
    const f = fixture();
    f.schedule("income", { startDate: AS_OF });
    f.schedule("bill", { startDate: "2027-01-31", amount: 50000 });
    const r = f.report("2027-01-31");
    expect(r.months.map((m) => m.month)).toEqual([
      "2026-11",
      "2026-12",
      "2027-01",
    ]);
    expect(r.months[1]).toMatchObject({
      opening: 250000,
      closing: 250000,
      inflows: 0,
      outflows: 0,
    });
    expect(r.points.at(-1)?.balance).toBe(200000);
  });
  it("includes future dated cash transactions while excluding internal transfers and card purchases", () => {
    const f = fixture();
    for (const [kind, account, offset, amount] of [
      ["income", "1010", "4000", 70000],
      ["expense", "1000", "5030", 20000],
      ["transfer", "1000", "1010", 10000],
      ["expense", "2000", "5030", 60000],
    ] as const)
      f.run({
        type: "entry.save",
        entry: {
          kind,
          amount,
          date: "2027-01-20",
          description: kind,
          payee: "",
          accountId: f.id(account),
          offsetAccountId: f.id(offset),
        },
      });
    expect(f.report("2027-01-31")).toMatchObject({
      opening: 100000,
      expectedInflows: 70000,
      expectedOutflows: 20000,
      closing: 150000,
    });
    expect(f.report("2027-01-31").events).toHaveLength(2);
    expect(f.report("2027-01-31", false).closing).toBe(80000);
  });
  it("does not duplicate paid bills or card payments", () => {
    const f = fixture(),
      bill = f.schedule("bill", { amount: 30000 }),
      card = f.schedule("card", { amount: 20000 });
    for (const s of [bill, card])
      f.run({
        type: "schedule.pay",
        scheduleId: s.id,
        occurrenceDate: s.startDate,
        date: AS_OF,
        amount: s.amount,
        accountId: f.id("1000"),
      });
    expect(f.report()).toMatchObject({
      opening: 50000,
      closing: 50000,
      expectedOutflows: 0,
    });
  });
  it("excludes archived schedules and only combines active liquid accounts", () => {
    const f = fixture();
    f.schedule("income", { archived: true });
    f.schedule("bill", { archived: true });
    const cash = f.state.accounts.find((a) => a.id === f.id("1000"))!;
    f.run({ type: "account.save", account: { ...cash, archived: true } });
    expect(f.report()).toMatchObject({ opening: 0, closing: 0, events: [] });
  });
  it("allows zero coverage and exposes negative starting funds", () => {
    const f = fixture();
    f.schedule("bill", { amount: 100000 });
    expect(f.report().firstGap).toBeNull();
    f.run({
      type: "entry.save",
      entry: {
        kind: "expense",
        amount: 120000,
        date: AS_OF,
        description: "Actual expense",
        payee: "",
        accountId: f.id("1000"),
        offsetAccountId: f.id("5030"),
      },
    });
    expect(f.report().firstGap).toEqual({ date: AS_OF, amount: 20000 });
  });
  it("limits custom horizons and handles leap-day five-year limits", () => {
    const f = fixture();
    expect(projectionLimit("2028-02-29")).toBe("2033-02-28");
    for (const end of ["2026-11-14", "2027-02-30", "2031-11-16"])
      expect(() => f.report(end)).toThrow("five years");
    expect(f.report("2031-11-15").points.at(-1)?.date).toBe("2031-11-15");
  });
});
describe("expected income accounting and storage", () => {
  it("keeps expected income out of actual money and the current-money bill check", () => {
    const f = fixture();
    f.schedule("income");
    f.schedule("bill");
    expect(balance(f.state, f.id("1010"), AS_OF)).toBe(0);
    expect(occurrences(f.state, "2026-12-31", AS_OF)).toHaveLength(1);
    expect(incomeOccurrences(f.state, "2026-12-31", AS_OF)).toHaveLength(1);
    expect(monthlyCoverage(f.state, "2026-11", AS_OF)).toMatchObject({
      available: 100000,
      required: 150000,
      afterPayments: -50000,
    });
  });
  it("posts partial receipts once and projects only money still to arrive", () => {
    const f = fixture(),
      plan = f.schedule("income");
    f.receive(plan, 50000);
    expect(balance(f.state, f.id("1010"), AS_OF)).toBe(50000);
    expect(f.report()).toMatchObject({
      opening: 150000,
      expectedInflows: 100000,
      closing: 250000,
    });
    expect(validateState(f.state)).toEqual(f.state);
    f.receive(plan, 100000);
    expect(f.report()).toMatchObject({
      opening: 250000,
      expectedInflows: 0,
      closing: 250000,
    });
  });
  it("restores the forecast when a receipt is deleted", () => {
    const f = fixture(),
      plan = f.schedule("income");
    f.receive(plan, 50000);
    f.run({
      type: "entry.delete",
      id: f.state.entries.find((e) => e.scheduleId === plan.id)!.id,
    });
    expect(f.report()).toMatchObject({
      opening: 100000,
      expectedInflows: 150000,
      closing: 250000,
    });
  });
  it("rejects excessive or future actual receipts and invalid action types", () => {
    const f = fixture(),
      plan = f.schedule("income");
    f.receive(plan, 50000);
    expect(() => f.receive(plan, 100001)).toThrow("exceeds");
    const command: Command = {
      type: "schedule.receive",
      scheduleId: plan.id,
      occurrenceDate: plan.startDate,
      date: advanceDays(today(), 1),
      amount: 1,
      accountId: f.id("1010"),
    };
    expect(() => f.run(command)).toThrow("on or before today");
    expect(() =>
      f.run({ ...command, type: "schedule.pay", date: AS_OF }),
    ).toThrow("Record receipt");
    const bill = f.schedule("bill");
    expect(() =>
      f.run({ ...command, scheduleId: bill.id, date: AS_OF }),
    ).toThrow("Record receipt");
  });
  it("lets an unpaid income plan change dates, then locks recorded financial terms", () => {
    const f = fixture(),
      plan = f.schedule("income");
    const changed = { ...plan, startDate: "2027-01-01" };
    f.run({ type: "schedule.save", schedule: changed });
    f.receive(changed, 10000);
    expect(() =>
      f.run({ type: "schedule.save", schedule: { ...changed, amount: 99999 } }),
    ).toThrow("only be renamed");
    f.run({
      type: "schedule.save",
      schedule: { ...changed, name: "Renamed salary", archived: true },
    });
    expect(f.report().expectedInflows).toBe(0);
  });
  it("requires an income category and receiving wallet, and protects references", () => {
    const f = fixture();
    expect(() =>
      f.schedule("income", { destinationAccountId: undefined }),
    ).toThrow("where");
    expect(() =>
      f.schedule("income", { targetAccountId: f.id("5030") }),
    ).toThrow("matching");
    expect(() =>
      f.schedule("income", { destinationAccountId: f.id("2000") }),
    ).toThrow("cash or bank");
    f.schedule("income");
    const bank = f.state.accounts.find((a) => a.id === f.id("1010"))!;
    expect(() =>
      f.run({ type: "account.save", account: { ...bank, archived: true } }),
    ).toThrow("schedules first");
    expect(() =>
      f.run({ type: "account.save", account: { ...bank, kind: "general" } }),
    ).toThrow("type cannot change");
  });
  it("round-trips new plans and receipts alongside legacy backups", () => {
    const f = fixture();
    expect(parseBackup(JSON.stringify(createBackup(f.state))).state).toEqual(
      f.state,
    );
    const plan = f.schedule("income", { frequency: "monthly" });
    f.receive(plan, 50000);
    expect(parseBackup(JSON.stringify(createBackup(f.state))).state).toEqual(
      f.state,
    );
  });
  it("rejects invalid imported income allocation amounts, dates, accounts, and types", () => {
    const f = fixture(),
      plan = f.schedule("income");
    f.receive(plan, 100000);
    const invalid = structuredClone(f.state),
      receipt = invalid.entries.find((e) => e.scheduleId === plan.id)!;
    invalid.entries.push({ ...receipt, id: uid() });
    expect(() => validateState(invalid)).toThrow("exceeds");
    receipt.occurrenceDate = "2026-11-21";
    expect(() => validateState(invalid)).toThrow("nonexistent");
    const wrong = structuredClone(f.state);
    wrong.schedules[0].destinationAccountId = f.id("4000");
    expect(() => validateState(wrong)).toThrow("receiving account");
    const wrongType = structuredClone(f.state);
    wrongType.entries.find((e) => e.scheduleId === plan.id)!.kind =
      "card_payment";
    expect(() => validateState(wrongType)).toThrow("invalid schedule");
  });
  it("persists expected income and receipts after reopening IndexedDB", async () => {
    const factory = new IDBFactory(),
      store = new LocalWorkspaceStore(factory),
      f = fixture();
    const plan = f.schedule("income");
    const initial = await store.load(f.state);
    await store.commit(initial.revision, {
      type: "schedule.receive",
      scheduleId: plan.id,
      occurrenceDate: plan.startDate,
      amount: 50000,
      date: AS_OF,
      accountId: f.id("1010"),
    });
    await store.close();
    const reopened = new LocalWorkspaceStore(factory),
      saved = await reopened.load(emptyState());
    expect(
      projectCashFlow(saved.state, "2026-12-31", true, AS_OF),
    ).toMatchObject({
      opening: 150000,
      expectedInflows: 100000,
      closing: 250000,
    });
    await reopened.close();
  });
});
