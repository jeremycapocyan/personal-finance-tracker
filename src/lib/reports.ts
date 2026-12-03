import { accountBalances, occurrences, today } from "./finance";
import type { FinanceState } from "./types";

export function monthDates(month: string) {
  if (!/^(19\d{2}|20\d{2}|21\d{2}|2200)-(0[1-9]|1[0-2])$/.test(month))
    throw new Error("Choose a valid reporting month.");
  const [year, number] = month.split("-").map(Number);
  return {
    start: `${month}-01`,
    end: new Date(Date.UTC(year, number, 0)).toISOString().slice(0, 10),
  };
}

/** Reserve current liquid funds against unpaid scheduled payments, not expenses
 * already reflected in those funds. The chosen month controls the due horizon. */
export function monthlyCoverage(
  state: FinanceState,
  month: string,
  asOf = today(),
) {
  const { start, end } = monthDates(month);
  const calendar = occurrences(state, end, asOf);
  const monthlyItems = calendar.filter((o) => o.date >= start);
  const activeMonth = monthlyItems.filter((o) => !o.schedule.archived);
  const earlierUnpaid = calendar.filter(
    (o) => o.date < start && o.remaining > 0 && !o.schedule.archived,
  );
  const balances = accountBalances(state, asOf);
  const available = state.accounts
    .filter((a) => !a.archived && (a.kind === "cash" || a.kind === "bank"))
    .reduce((sum, a) => sum + (balances.get(a.id) ?? 0), 0);
  const monthRemaining = activeMonth.reduce((sum, o) => sum + o.remaining, 0);
  const earlierRemaining = earlierUnpaid.reduce(
    (sum, o) => sum + o.remaining,
    0,
  );
  const required = monthRemaining + earlierRemaining;
  const afterPayments = available - required;
  return {
    month,
    start,
    end,
    asOf,
    monthlyItems,
    earlierUnpaid,
    available,
    monthRemaining,
    earlierRemaining,
    required,
    afterPayments,
    scheduled: activeMonth.reduce((sum, o) => sum + o.schedule.amount, 0),
    paid: activeMonth.reduce((sum, o) => sum + o.paid, 0),
    status:
      required === 0
        ? ("nothing_due" as const)
        : afterPayments >= 0
          ? ("covered" as const)
          : ("shortfall" as const),
    shortfall: Math.max(0, -afterPayments),
    coveragePercent:
      required === 0
        ? 100
        : Math.max(0, Math.min(100, Math.floor((available / required) * 100))),
  };
}
export type MonthlyCoverageSummary = ReturnType<typeof monthlyCoverage>;
function monthlyTotals(state: FinanceState, asOf: string) {
  const types = new Map(state.accounts.map((a) => [a.id, a.type]));
  const months = new Map<string, { income: number; expense: number }>();
  for (const entry of state.entries) {
    if (entry.date > asOf) continue;
    const key = entry.date.slice(0, 7),
      totals = months.get(key) ?? { income: 0, expense: 0 };
    for (const line of entry.lines) {
      const type = types.get(line.accountId);
      if (type === "income") totals.income += line.credit - line.debit;
      if (type === "expense") totals.expense += line.debit - line.credit;
    }
    months.set(key, totals);
  }
  return months;
}
export function periodTotals(
  state: FinanceState,
  month: string,
  asOf = today(),
) {
  return monthlyTotals(state, asOf).get(month) ?? { income: 0, expense: 0 };
}
export function overview(
  state: FinanceState,
  asOf = today(),
  balances = accountBalances(state, asOf),
) {
  const sum = (filter: (a: FinanceState["accounts"][number]) => boolean) =>
    state.accounts
      .filter(filter)
      .reduce((n, a) => n + (balances.get(a.id) ?? 0), 0);
  const assets = sum((a) => a.type === "asset"),
    liabilities = sum((a) => a.type === "liability");
  return {
    available: sum(
      (a) => !a.archived && (a.kind === "cash" || a.kind === "bank"),
    ),
    cash: sum((a) => !a.archived && a.kind === "cash"),
    bank: sum((a) => !a.archived && a.kind === "bank"),
    cards: sum((a) => a.kind === "credit_card"),
    receivable: sum((a) => a.kind === "receivable"),
    payable: sum((a) => a.kind === "payable"),
    assets,
    liabilities,
    netWorth: assets - liabilities,
  };
}
export function chartData(state: FinanceState, month: string, asOf = today()) {
  const [year, m] = month.split("-").map(Number);
  const months = monthlyTotals(state, asOf);
  return Array.from({ length: 6 }, (_, i) => {
    const d = new Date(Date.UTC(year, m - 6 + i, 1)),
      key = d.toISOString().slice(0, 7);
    const totals = months.get(key) ?? { income: 0, expense: 0 };
    return {
      label: d.toLocaleDateString("en-PH", { month: "short", timeZone: "UTC" }),
      income: totals.income / 100,
      expenses: totals.expense / 100,
      month: key,
    };
  });
}
export function spendingData(
  state: FinanceState,
  month: string,
  asOf = today(),
) {
  const { start, end } = monthDates(month),
    balances = accountBalances(state, end < asOf ? end : asOf, start);
  return state.accounts
    .filter((a) => a.type === "expense")
    .map((a) => ({
      name: a.name,
      id: a.id,
      value: (balances.get(a.id) ?? 0) / 100,
    }))
    .filter((a) => a.value > 0)
    .sort((a, b) => b.value - a.value);
}
