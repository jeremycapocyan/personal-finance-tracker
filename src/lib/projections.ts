import {
  accountBalances,
  incomeOccurrences,
  occurrences,
  today,
  validDate,
} from "./finance";
import type { FinanceState, Occurrence } from "./types";

export function advanceDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000)
    .toISOString()
    .slice(0, 10);
}
export function projectionLimit(asOf = today()) {
  const [y, m, d] = asOf.split("-").map(Number),
    year = Math.min(y + 5, 2200);
  return new Date(
    Date.UTC(
      year,
      m - 1,
      Math.min(d, new Date(Date.UTC(year, m, 0)).getUTCDate()),
    ),
  )
    .toISOString()
    .slice(0, 10);
}
export type ProjectionEvent = {
  id: string;
  date: string;
  expectedDate: string;
  name: string;
  delta: number;
  source: "income" | "bill" | "card" | "entry";
  occurrence?: Occurrence;
  entryId?: string;
  runningBalance: number;
};
export function projectCashFlow(
  state: FinanceState,
  endDate: string,
  includeIncome = true,
  asOf = today(),
) {
  if (!validDate(endDate) || endDate < asOf || endDate > projectionLimit(asOf))
    throw new Error(
      "Choose a projection end date from today through the next five years.",
    );
  const liquid = new Set(
    state.accounts
      .filter((a) => !a.archived && (a.kind === "cash" || a.kind === "bank"))
      .map((a) => a.id),
  );
  const balances = accountBalances(state, asOf);
  const opening = [...liquid].reduce(
    (sum, id) => sum + (balances.get(id) ?? 0),
    0,
  );
  const events: ProjectionEvent[] = [];
  const futureAllocations = new Map<string, number>();
  for (const e of state.entries)
    if (e.date > asOf && e.scheduleId && e.occurrenceDate) {
      const key = `${e.scheduleId}:${e.occurrenceDate}`;
      futureAllocations.set(key, (futureAllocations.get(key) ?? 0) + e.amount);
    }
  for (const o of occurrences(state, endDate, asOf)) {
    const remaining = Math.max(
      0,
      o.remaining - (futureAllocations.get(`${o.schedule.id}:${o.date}`) ?? 0),
    );
    if (o.schedule.archived || remaining === 0) continue;
    events.push({
      id: `${o.schedule.id}:${o.date}`,
      date: o.date < asOf ? asOf : o.date,
      expectedDate: o.date,
      name: o.schedule.name,
      delta: -remaining,
      source: o.schedule.kind as "bill" | "card",
      occurrence: o,
      runningBalance: 0,
    });
  }
  const plannedIncome = incomeOccurrences(state, endDate, asOf).filter(
    (o) => !o.schedule.archived && o.remaining > 0,
  );
  const overdueIncome = plannedIncome.filter((o) => o.date < asOf);
  if (includeIncome)
    for (const o of plannedIncome) {
      const remaining = Math.max(
        0,
        o.remaining -
          (futureAllocations.get(`${o.schedule.id}:${o.date}`) ?? 0),
      );
      if (
        remaining === 0 ||
        o.date < asOf ||
        !o.schedule.destinationAccountId ||
        !liquid.has(o.schedule.destinationAccountId)
      )
        continue;
      events.push({
        id: `${o.schedule.id}:${o.date}`,
        date: o.date,
        expectedDate: o.date,
        name: o.schedule.name,
        delta: remaining,
        source: "income",
        occurrence: o,
        runningBalance: 0,
      });
    }
  // Imported future-dated linked entries supersede the allocated portion of a
  // schedule and use their explicit posting date, without counting it twice.
  for (const e of state.entries) {
    if (e.date <= asOf || e.date > endDate) continue;
    const delta = e.lines
      .filter((l) => liquid.has(l.accountId))
      .reduce((sum, l) => sum + l.debit - l.credit, 0);
    if (delta === 0 || (delta > 0 && !includeIncome)) continue;
    events.push({
      id: e.id,
      date: e.date,
      expectedDate: e.date,
      name: e.description,
      delta,
      source: "entry",
      entryId: e.id,
      runningBalance: 0,
    });
  }
  events.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      Number(a.delta > 0) - Number(b.delta > 0) ||
      a.id.localeCompare(b.id),
  );
  let running = opening,
    lowest = opening;
  let firstGap: { date: string; amount: number } | null =
    opening < 0 ? { date: asOf, amount: -opening } : null;
  const months: {
    month: string;
    opening: number;
    inflows: number;
    outflows: number;
    closing: number;
    lowest: number;
  }[] = [];
  const daily = new Map<string, number>();
  for (const e of events) {
    const key = e.date.slice(0, 7);
    let month = months.find((m) => m.month === key);
    if (!month) {
      month = {
        month: key,
        opening: running,
        inflows: 0,
        outflows: 0,
        closing: running,
        lowest: running,
      };
      months.push(month);
    }
    running += e.delta;
    e.runningBalance = running;
    month.inflows += Math.max(0, e.delta);
    month.outflows += Math.max(0, -e.delta);
    month.closing = running;
    month.lowest = Math.min(month.lowest, running);
    lowest = Math.min(lowest, running);
    if (running < 0 && !firstGap) firstGap = { date: e.date, amount: -running };
    daily.set(e.date, running);
  }
  const points: { date: string; balance: number }[] = [];
  let dayBalance = opening;
  for (let date = asOf; date <= endDate; date = advanceDays(date, 1)) {
    dayBalance = daily.get(date) ?? dayBalance;
    points.push({ date, balance: dayBalance });
  }
  // Include quiet months too, carrying the previous month's closing funds.
  let carried = opening;
  const allMonths: typeof months = [];
  for (let month = asOf.slice(0, 7); month <= endDate.slice(0, 7);) {
    const existing = months.find((m) => m.month === month);
    allMonths.push(
      existing ?? {
        month,
        opening: carried,
        inflows: 0,
        outflows: 0,
        closing: carried,
        lowest: carried,
      },
    );
    carried = existing?.closing ?? carried;
    const [year, number] = month.split("-").map(Number);
    month = new Date(Date.UTC(year, number, 1)).toISOString().slice(0, 7);
  }
  return {
    asOf,
    endDate,
    opening,
    closing: running,
    lowest,
    firstGap,
    extraFunds: Math.max(0, -lowest),
    events,
    points,
    months: allMonths,
    overdueIncome,
    expectedInflows: events.reduce((sum, e) => sum + Math.max(0, e.delta), 0),
    expectedOutflows: events.reduce((sum, e) => sum + Math.max(0, -e.delta), 0),
  };
}
export type CashProjection = ReturnType<typeof projectCashFlow>;
