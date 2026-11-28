import { describe, expect, it } from "vitest";
import {
  applyCommand,
  balance,
  debtRemaining,
  emptyState,
  today,
  uid,
} from "./finance";
import { createBackup, parseBackup, validateState } from "./backups";
import { periodTotals } from "./reports";
import type { Command, Debt } from "./types";

function fixture(
  direction: Debt["direction"] = "receivable",
  existing = false,
) {
  let state = emptyState();
  const id = (code: string) => state.accounts.find((a) => a.code === code)!.id;
  const debt: Debt = {
    id: uid(),
    person: "Miguel",
    direction,
    dueDate: "",
    notes: "Original notes",
  };
  const run = (command: Command) => {
    state = applyCommand(state, command);
  };
  run({
    type: "entry.save",
    entry: {
      kind: "income",
      amount: 100000,
      date: "2026-01-01",
      description: "Salary",
      payee: "",
      accountId: id("1010"),
      offsetAccountId: id("4000"),
    },
  });
  run({
    type: "debt.create",
    debt,
    amount: 50000,
    date: "2026-01-02",
    accountId: id("1010"),
    existing,
  });
  const originalId = state.entries.find((e) => e.debtId === debt.id)!.id;
  const update = (
    changes: Partial<
      Extract<Command, { type: "debt.create" | "debt.update" }>
    > = {},
  ) =>
    run({
      type: "debt.update",
      debt,
      amount: 50000,
      date: "2026-01-02",
      accountId: id("1010"),
      existing,
      ...changes,
    });
  const repay = (amount = 20000, description = "") =>
    run({
      type: "debt.repay",
      debtId: debt.id,
      amount,
      date: "2026-01-10",
      accountId: id("1010"),
      description,
    });
  return {
    get state() {
      return state;
    },
    id,
    debt,
    originalId,
    run,
    update,
    repay,
  };
}

describe("editing owings", () => {
  it.each(["receivable", "payable"] as const)(
    "updates %s principal and preserves repayments and journal IDs",
    (direction) => {
      const f = fixture(direction);
      f.repay();
      const repayment = structuredClone(
        f.state.entries.find((e) => e.kind === "repayment")!,
      );
      f.update({
        debt: {
          ...f.debt,
          person: "Miguel Santos",
          dueDate: "2026-12-15",
          notes: "Corrected",
        },
        amount: 70000,
      });
      expect(f.state.debts).toHaveLength(1);
      expect(f.state.entries.find((e) => e.id === f.originalId)?.amount).toBe(
        70000,
      );
      const currentRepayment = f.state.entries.find(
        (e) => e.kind === "repayment",
      )!;
      expect(currentRepayment.id).toBe(repayment.id);
      expect(currentRepayment.lines).toEqual(repayment.lines);
      expect(currentRepayment.payee).toBe("Miguel Santos");
      expect(currentRepayment.description).toBe("Repayment · Miguel Santos");
      expect(debtRemaining(f.state, f.state.debts[0])).toBe(50000);
      expect(
        balance(f.state, f.id(direction === "receivable" ? "1100" : "2100")),
      ).toBe(50000);
      expect(balance(f.state, f.id("1010"))).toBe(
        direction === "receivable" ? 50000 : 150000,
      );
      expect(periodTotals(f.state, "2026-01")).toEqual({
        income: 100000,
        expense: 0,
      });
      expect(validateState(f.state)).toEqual(f.state);
    },
  );
  it("allows metadata edits without changing balances or custom repayment notes", () => {
    const f = fixture();
    f.repay(20000, "Bank reference 123");
    const before = balance(f.state, f.id("1010"));
    f.update({
      debt: {
        ...f.debt,
        person: "New name",
        notes: "Updated notes",
        dueDate: "2026-12-01",
      },
    });
    expect(balance(f.state, f.id("1010"))).toBe(before);
    expect(
      f.state.entries.find((e) => e.kind === "repayment")?.description,
    ).toBe("Bank reference 123");
    expect(f.state.debts[0].notes).toBe("Updated notes");
  });
  it("moves the original cash movement to a corrected account", () => {
    const f = fixture();
    f.update({ accountId: f.id("1000") });
    expect(balance(f.state, f.id("1010"))).toBe(100000);
    expect(balance(f.state, f.id("1000"))).toBe(-50000);
    expect(balance(f.state, f.id("1100"))).toBe(50000);
    expect(f.state.entries.find((e) => e.id === f.originalId)?.accountId).toBe(
      f.id("1000"),
    );
  });
  it("corrects an existing owing to a funded one and back without duplicate entries", () => {
    const f = fixture("payable", true);
    f.update({ existing: false });
    expect(balance(f.state, f.id("1010"))).toBe(150000);
    expect(balance(f.state, f.id("3000"))).toBe(0);
    f.update({ existing: true });
    expect(balance(f.state, f.id("1010"))).toBe(100000);
    expect(balance(f.state, f.id("3000"))).toBe(-50000);
    expect(f.state.entries.filter((e) => e.debtId === f.debt.id)).toHaveLength(
      1,
    );
    expect(validateState(f.state)).toEqual(f.state);
  });
  it("can correct direction before repayments without leaving the old balance", () => {
    const f = fixture();
    f.update({ debt: { ...f.debt, direction: "payable" } });
    expect(balance(f.state, f.id("1100"))).toBe(0);
    expect(balance(f.state, f.id("2100"))).toBe(50000);
    expect(balance(f.state, f.id("1010"))).toBe(150000);
    expect(validateState(f.state)).toEqual(f.state);
  });
  it("rejects reducing principal below repayments without altering the original state", () => {
    const f = fixture();
    f.repay();
    const before = structuredClone(f.state);
    expect(() => f.update({ amount: 19999 })).toThrow("already repaid");
    expect(f.state).toEqual(before);
  });
  it("rejects changing direction after repayments", () => {
    const f = fixture();
    f.repay();
    expect(() =>
      f.update({ debt: { ...f.debt, direction: "payable" } }),
    ).toThrow("Direction cannot change");
  });
  it("rejects moving the original owing after a repayment date", () => {
    const f = fixture();
    f.repay();
    expect(() => f.update({ date: "2026-01-11" })).toThrow(
      "later than an existing repayment",
    );
    f.update({ date: "2026-01-10" });
    expect(f.state.entries.find((e) => e.id === f.originalId)?.date).toBe(
      "2026-01-10",
    );
  });
  it("can edit settled owings and reopen them by correcting the principal", () => {
    const f = fixture();
    f.repay(50000);
    f.update({ debt: { ...f.debt, notes: "Settled and checked" } });
    expect(debtRemaining(f.state, f.debt)).toBe(0);
    f.update({ amount: 60000 });
    expect(debtRemaining(f.state, f.debt)).toBe(10000);
  });
  it("allows unchanged archived source accounts during metadata corrections", () => {
    const f = fixture(),
      source = f.state.accounts.find((a) => a.id === f.id("1010"))!;
    f.run({ type: "account.save", account: { ...source, archived: true } });
    f.update({ debt: { ...f.debt, person: "Corrected name" } });
    expect(f.state.debts[0].person).toBe("Corrected name");
    expect(balance(f.state, source.id)).toBe(50000);
  });
  it("rejects a missing owing and remains compatible with full backups", () => {
    const f = fixture();
    expect(() => f.update({ debt: { ...f.debt, id: uid() } })).toThrow(
      "no longer exists",
    );
    f.update({ amount: 75000 });
    expect(parseBackup(JSON.stringify(createBackup(f.state))).state).toEqual(
      f.state,
    );
  });
});
