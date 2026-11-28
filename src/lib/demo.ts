import { applyCommand, emptyState, today, uid } from "./finance";
import type { FinanceState } from "./types";

export function demoState(): FinanceState {
  let state = emptyState();
  const now = today(),
    month = now.slice(0, 7);
  const date = (day: number) =>
    `${month}-${String(Math.min(day, Number(now.slice(8)))).padStart(2, "0")}`;
  const byCode = (code: string) => state.accounts.find((a) => a.code === code)!;
  byCode("1010").name = "BDO Savings";
  byCode("2000").name = "BPI Credit Card";
  const bank = byCode("1010").id,
    cash = byCode("1000").id,
    card = byCode("2000").id;
  // Historical activity exists only in the explicitly separate sample workspace.
  const [currentYear, currentMonth] = month.split("-").map(Number);
  for (let i = 5; i >= 1; i--) {
    const prior = new Date(Date.UTC(currentYear, currentMonth - 1 - i, 1))
      .toISOString()
      .slice(0, 7);
    const income = [0, 72000, 68000, 75500, 65000, 71000][i];
    const expense = [0, 30500, 32400, 28600, 35200, 29800][i];
    state = applyCommand(state, {
      type: "entry.save",
      entry: {
        kind: "income",
        date: `${prior}-02`,
        amount: income * 100,
        description: "Monthly income",
        payee: "Acme Studio",
        accountId: bank,
        offsetAccountId: byCode("4000").id,
      },
    });
    state = applyCommand(state, {
      type: "entry.save",
      entry: {
        kind: "expense",
        date: `${prior}-20`,
        amount: expense * 100,
        description: "Monthly living expenses",
        payee: "",
        accountId: bank,
        offsetAccountId: byCode("5060").id,
      },
    });
  }
  const add = (
    kind: "income" | "expense" | "transfer" | "opening",
    amount: number,
    day: number,
    accountId: string,
    offsetAccountId: string,
    description: string,
    payee = "",
  ) => {
    state = applyCommand(state, {
      type: "entry.save",
      entry: {
        kind,
        amount: amount * 100,
        date: date(day),
        accountId,
        offsetAccountId,
        description,
        payee,
      },
    });
  };
  add("opening", 92450, 1, bank, byCode("3000").id, "Savings opening balance");
  add("opening", 3200, 1, cash, byCode("3000").id, "Cash opening balance");
  add(
    "income",
    65000,
    2,
    bank,
    byCode("4000").id,
    "November salary",
    "Acme Studio",
  );
  add(
    "income",
    12000,
    8,
    bank,
    byCode("4010").id,
    "Brand identity project",
    "Studio North",
  );
  add(
    "expense",
    4200,
    3,
    bank,
    byCode("5030").id,
    "Electricity bill",
    "Meralco",
  );
  add(
    "expense",
    3800,
    5,
    card,
    byCode("5000").id,
    "Weekly groceries",
    "Landers",
  );
  add("expense", 12500, 7, bank, byCode("5030").id, "Monthly rent", "Rent");
  add(
    "expense",
    2450,
    11,
    card,
    byCode("5010").id,
    "Everyday essentials",
    "Uniqlo",
  );
  add("expense", 1800, 15, bank, byCode("5020").id, "Fuel & parking", "Shell");
  add(
    "expense",
    2100,
    18,
    card,
    byCode("5040").id,
    "Gym membership",
    "Anytime Fitness",
  );
  add("transfer", 5000, 20, bank, cash, "ATM withdrawal");
  add(
    "expense",
    850,
    22,
    cash,
    byCode("5000").id,
    "Dinner with friends",
    "Wildflour",
  );
  add(
    "expense",
    549,
    24,
    card,
    byCode("5050").id,
    "Monthly subscription",
    "Spotify",
  );
  add(
    "expense",
    320,
    26,
    cash,
    byCode("5000").id,
    "Coffee & a quiet morning",
    "Yardstick",
  );
  state = applyCommand(state, {
    type: "debt.create",
    debt: {
      id: uid(),
      person: "Miguel Santos",
      direction: "receivable",
      dueDate: now,
      notes: "Weekend trip accommodation",
    },
    amount: 450000,
    date: date(16),
    accountId: bank,
    existing: false,
  });
  state = applyCommand(state, {
    type: "debt.create",
    debt: {
      id: uid(),
      person: "Alex Reyes",
      direction: "payable",
      dueDate: `${month}-28`,
      notes: "Shared equipment",
    },
    amount: 250000,
    date: date(12),
    accountId: "",
    existing: true,
  });
  const future = new Date(Date.parse(`${now}T00:00:00Z`) + 3 * 86400000)
    .toISOString()
    .slice(0, 10);
  const later = new Date(Date.parse(`${now}T00:00:00Z`) + 6 * 86400000)
    .toISOString()
    .slice(0, 10);
  for (const schedule of [
    {
      id: uid(),
      name: "BPI credit card",
      kind: "card" as const,
      amount: 889900,
      startDate: future,
      endDate: "",
      frequency: "once" as const,
      targetAccountId: card,
      archived: false,
    },
    {
      id: uid(),
      name: "Internet subscription",
      kind: "bill" as const,
      amount: 169900,
      startDate: now,
      endDate: "",
      frequency: "monthly" as const,
      targetAccountId: byCode("5030").id,
      archived: false,
    },
    {
      id: uid(),
      name: "Electricity",
      kind: "bill" as const,
      amount: 420000,
      startDate: later,
      endDate: "",
      frequency: "monthly" as const,
      targetAccountId: byCode("5030").id,
      archived: false,
    },
  ])
    state = applyCommand(state, { type: "schedule.save", schedule });
  return state;
}
