import { IDBFactory } from "fake-indexeddb";
import { describe, expect, it } from "vitest";
import { LocalWorkspaceStore, WorkspaceConflict } from "./local-store";
import { applyCommand, balance, emptyState, today } from "./finance";
import { createBackup, parseBackup, validateState } from "./backups";
import { demoState } from "./demo";
import type { Command } from "./types";

function income(state: ReturnType<typeof emptyState>, amount = 12345): Command {
  return {
    type: "entry.save",
    entry: {
      kind: "income",
      amount,
      date: today(),
      description: "Saved salary",
      payee: "",
      accountId: state.accounts.find((a) => a.kind === "bank")!.id,
      offsetAccountId: state.accounts.find((a) => a.type === "income")!.id,
    },
  };
}
describe("persistent browser ledger", () => {
  it("starts empty and reopens the same tracker across browser sessions", async () => {
    const factory = new IDBFactory(),
      first = new LocalWorkspaceStore(factory);
    const initial = await first.load(emptyState());
    expect(initial.state.entries).toHaveLength(0);
    const saved = await first.commit(0, income(initial.state));
    await first.close();
    const second = new LocalWorkspaceStore(factory),
      reopened = await second.load(emptyState());
    expect(reopened).toEqual(saved);
    expect(reopened.state.entries[0].amount).toBe(12345);
    await second.close();
  });
  it("serializes simultaneous first loads without creating two separate trackers", async () => {
    const factory = new IDBFactory(),
      a = new LocalWorkspaceStore(factory),
      b = new LocalWorkspaceStore(factory);
    const [one, two] = await Promise.all([
      a.load(emptyState()),
      b.load(emptyState()),
    ]);
    expect(one).toEqual(two);
    await a.close();
    await b.close();
  });
  it("rejects a stale write from another tab without losing the first update", async () => {
    const factory = new IDBFactory(),
      a = new LocalWorkspaceStore(factory),
      b = new LocalWorkspaceStore(factory);
    const original = await a.load(emptyState());
    await b.load(emptyState());
    const saved = await a.commit(0, income(original.state));
    await expect(
      b.commit(0, income(original.state, 99999)),
    ).rejects.toBeInstanceOf(WorkspaceConflict);
    expect(await b.load(emptyState())).toEqual(saved);
    await a.close();
    await b.close();
  });
  it("allows only one of two truly simultaneous writes at the same revision", async () => {
    const factory = new IDBFactory(),
      a = new LocalWorkspaceStore(factory),
      b = new LocalWorkspaceStore(factory),
      original = await a.load(emptyState());
    const results = await Promise.allSettled([
      a.commit(0, income(original.state)),
      b.commit(0, income(original.state, 20000)),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await a.load(emptyState())).state.entries).toHaveLength(1);
    await a.close();
    await b.close();
  });
  it("does not commit an invalid mutation", async () => {
    const store = new LocalWorkspaceStore(new IDBFactory()),
      original = await store.load(emptyState());
    await expect(store.commit(0, income(original.state, 0))).rejects.toThrow(
      "greater than zero",
    );
    expect(await store.load(emptyState())).toEqual(original);
    await store.close();
  });
  it("atomically restores a backup with all account, debt, and payment links", async () => {
    const store = new LocalWorkspaceStore(new IDBFactory());
    await store.load(emptyState());
    const backup = parseBackup(JSON.stringify(createBackup(demoState())));
    const saved = await store.restore(0, backup.state),
      loaded = await store.load(emptyState());
    expect(loaded).toEqual(saved);
    expect(saved.revision).toBe(1);
    expect(saved.state.debts).toHaveLength(2);
    expect(saved.state.schedules).toHaveLength(3);
    await store.close();
  });
  it("rejects invalid or stale imports without changing current records", async () => {
    const store = new LocalWorkspaceStore(new IDBFactory()),
      original = await store.load(emptyState()),
      saved = await store.commit(0, income(original.state));
    await expect(store.restore(0, demoState())).rejects.toBeInstanceOf(
      WorkspaceConflict,
    );
    const invalid = structuredClone(saved.state);
    invalid.entries[0].lines[0].debit += 1;
    await expect(store.restore(1, invalid)).rejects.toThrow("unbalanced");
    expect(await store.load(emptyState())).toEqual(saved);
    await store.close();
  });
  it("fails safely when existing stored records are malformed", async () => {
    const factory = new IDBFactory(),
      store = new LocalWorkspaceStore(factory, "corrupt-test");
    await store.load(emptyState());
    await store.close();
    const rawDb = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = factory.open("corrupt-test", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = rawDb.transaction("workspaces", "readwrite");
      tx.objectStore("workspaces").put(
        { formatVersion: 100, revision: 8 },
        "personal",
      );
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    rawDb.close();
    const reopened = new LocalWorkspaceStore(factory, "corrupt-test");
    await expect(reopened.load(emptyState())).rejects.toThrow(
      "Nothing has been overwritten",
    );
    await reopened.close();
  });
});
describe("portable JSON backups", () => {
  it("round-trips the complete ledger, including archived accounts", () => {
    const state = demoState();
    state.accounts[0].archived = true;
    expect(parseBackup(JSON.stringify(createBackup(state))).state).toEqual(
      state,
    );
  });
  it("validates partial owing repayments and card/bill payments", () => {
    let state = demoState();
    const bank = state.accounts.find((a) => a.kind === "bank")!.id;
    state = applyCommand(state, {
      type: "debt.repay",
      debtId: state.debts[0].id,
      amount: 10000,
      date: today(),
      accountId: bank,
      description: "Partial repayment",
    });
    for (const schedule of state.schedules)
      state = applyCommand(state, {
        type: "schedule.pay",
        scheduleId: schedule.id,
        occurrenceDate: schedule.startDate,
        amount: 100,
        date: today(),
        accountId: bank,
      });
    expect(validateState(state)).toEqual(state);
    const imported = parseBackup(JSON.stringify(createBackup(state))).state;
    expect(balance(imported, bank)).toBe(balance(state, bank));
  });
  it.each([
    "not json",
    "{}",
    '{"app":"other","formatVersion":1}',
    '{"app":"slate-finance","formatVersion":2}',
  ])("rejects malformed or unsupported files", (input) =>
    expect(() => parseBackup(input)).toThrow(),
  );
  it("rejects missing references, duplicate IDs, and unbalanced entries", () => {
    const state = demoState(),
      missing = structuredClone(state),
      duplicate = structuredClone(state),
      unbalanced = structuredClone(state);
    missing.accounts = missing.accounts.filter(
      (a) => a.id !== missing.entries[0].accountId,
    );
    duplicate.accounts.push(duplicate.accounts[0]);
    unbalanced.entries[0].lines[0].debit += 1;
    expect(() => validateState(missing)).toThrow();
    expect(() => validateState(duplicate)).toThrow("duplicate");
    expect(() => validateState(unbalanced)).toThrow("unbalanced");
  });
  it("rejects balanced entries that post to the wrong side", () => {
    const state = demoState(),
      entry = state.entries.find((e) => e.kind === "income")!;
    entry.lines = entry.lines.map((l) => ({
      ...l,
      debit: l.credit,
      credit: l.debit,
    }));
    expect(() => validateState(state)).toThrow("does not match");
  });
  it("rejects overpaid schedules and missing owing origins", () => {
    const state = demoState(),
      schedule = state.schedules[0],
      bank = state.accounts.find((a) => a.kind === "bank")!.id;
    const paid = applyCommand(state, {
      type: "schedule.pay",
      scheduleId: schedule.id,
      occurrenceDate: schedule.startDate,
      amount: 100,
      date: today(),
      accountId: bank,
    });
    paid.schedules[0].amount = 50;
    expect(() => validateState(paid)).toThrow("exceeds");
    state.entries = state.entries.filter((e) => e.debtId !== state.debts[0].id);
    expect(() => validateState(state)).toThrow("missing its original");
  });
});
