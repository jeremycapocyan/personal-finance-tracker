"use client";
import { useMemo, useState } from "react";
import {
  CalendarDays,
  Pencil,
  Plus,
  TriangleAlert,
  TrendingUp,
} from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { dateLabel, incomeOccurrences, money } from "@/lib/finance";
import { useToday } from "./use-today";
import {
  advanceDays,
  projectCashFlow,
  projectionLimit,
} from "@/lib/projections";
import type { FinanceState } from "@/lib/types";
import type { FormSpec } from "./finance-form";
import { Badge, Empty, Field } from "./ui";

const PAGE_SIZE = 20;
export default function Projections({
  state,
  openForm,
}: {
  state: FinanceState;
  openForm: (spec: FormSpec) => void;
}) {
  const asOf = useToday();
  const [chosenEnd, setEnd] = useState(() => advanceDays(asOf, 90));
  const end = chosenEnd < asOf ? asOf : chosenEnd;
  const [includeIncome, setIncludeIncome] = useState(true);
  const [page, setPage] = useState(1);
  const [incomePage, setIncomePage] = useState(1);
  const [incomeFilter, setIncomeFilter] = useState("pending");
  const forecast = useMemo(
    () => projectCashFlow(state, end < asOf ? asOf : end, includeIncome, asOf),
    [state, end, includeIncome, asOf],
  );
  const incomes = useMemo(
    () =>
      incomeOccurrences(state, end, asOf).filter(
        (o) =>
          incomeFilter === "all" || (!o.schedule.archived && o.remaining > 0),
      ),
    [state, end, asOf, incomeFilter],
  );
  const plans = state.schedules.filter((s) => s.kind === "income");
  const pages = Math.max(1, Math.ceil(forecast.events.length / PAGE_SIZE)),
    activePage = Math.min(page, pages);
  const incomePages = Math.max(1, Math.ceil(incomes.length / PAGE_SIZE)),
    activeIncomePage = Math.min(incomePage, incomePages);
  function changeEnd(value: string) {
    setEnd(value);
    setPage(1);
    setIncomePage(1);
  }
  const pagination = (
    current: number,
    count: number,
    change: (page: number) => void,
    label: string,
  ) =>
    count > 1 && (
      <div className="projection-pagination" aria-label={label}>
        <button
          className="button secondary small"
          disabled={current === 1}
          onClick={() => change(current - 1)}
        >
          Previous
        </button>
        <span>
          Page {current} of {count}
        </span>
        <button
          className="button secondary small"
          disabled={current === count}
          onClick={() => change(current + 1)}
        >
          Next
        </button>
      </div>
    );
  return (
    <div className="projections">
      <section className="panel projection-controls">
        <div>
          <span className="eyebrow">PLAN AHEAD</span>
          <h2>Will your money last?</h2>
          <p>From today, {dateLabel(asOf, true)}, through your chosen date.</p>
        </div>
        <div className="projection-date-controls">
          <div className="segmented" aria-label="Projection range">
            {[
              [30, "30 days"],
              [90, "90 days"],
              [365, "1 year"],
            ].map(([days, label]) => (
              <button
                key={days}
                className={
                  end === advanceDays(asOf, Number(days)) ? "active" : ""
                }
                onClick={() => changeEnd(advanceDays(asOf, Number(days)))}
              >
                {label}
              </button>
            ))}
          </div>
          <Field label="Project through">
            <input
              type="date"
              aria-label="Projection end date"
              value={end}
              min={asOf}
              max={projectionLimit(asOf)}
              onChange={(e) => {
                if (
                  e.target.value >= asOf &&
                  e.target.value <= projectionLimit(asOf)
                )
                  changeEnd(e.target.value);
              }}
            />
          </Field>
        </div>
        <label className="checkbox-field">
          <input
            type="checkbox"
            checked={includeIncome}
            onChange={(e) => {
              setIncludeIncome(e.target.checked);
              setPage(1);
            }}
          />
          Include expected inflows
        </label>
        <p className="form-hint">
          Choose any end date up to five years ahead. Expected income is a plan;
          it has not been added to your actual money.
        </p>
      </section>
      <div className="stats-grid">
        {[
          ["Cash & bank today", forecast.opening],
          ["Expected inflows", forecast.expectedInflows],
          ["Scheduled & dated outflows", forecast.expectedOutflows],
          ["Projected ending balance", forecast.closing],
        ].map(([label, value]) => (
          <div className="stat-card projection-stat" key={label}>
            <span>{label}</span>
            <strong className={Number(value) < 0 ? "negative" : ""}>
              {money(Number(value))}
            </strong>
          </div>
        ))}
      </div>
      <section
        className={`panel projection-result ${forecast.firstGap ? "has-gap" : ""}`}
        aria-live="polite"
      >
        {forecast.firstGap ? (
          <TriangleAlert size={24} />
        ) : (
          <TrendingUp size={24} />
        )}
        <div>
          <h2>
            {forecast.firstGap
              ? `First funding gap: ${dateLabel(forecast.firstGap.date, true)}`
              : "Your listed payments are covered through this date"}
          </h2>
          <p>
            {forecast.firstGap
              ? `Short by ${money(forecast.firstGap.amount)} at the first gap. Add ${money(forecast.extraFunds)} before the relevant payments to keep the whole projection at or above zero.`
              : "Your projected cash and bank total stays at or above zero for every listed event."}
          </p>
          <p>
            Lowest projected balance: <strong>{money(forecast.lowest)}</strong>.
            Bills are processed before inflows on the same day.
          </p>
        </div>
      </section>
      {forecast.overdueIncome.length > 0 && (
        <div className="notice">
          <strong>
            {forecast.overdueIncome.length} overdue expected income item
            {forecast.overdueIncome.length === 1 ? " is" : "s are"} excluded.
          </strong>{" "}
          Money expected before today is not assumed to arrive. Update its
          expected date or record the money received below.
        </div>
      )}
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Projected cash & bank balance</h2>
            <p>Daily closing balance · PHP</p>
          </div>
          <CalendarDays size={20} />
        </div>
        <div
          className="projection-chart"
          role="img"
          aria-label={`Projected closing cash and bank balance from ${asOf} to ${end}. Starts at ${money(forecast.opening)}, ends at ${money(forecast.closing)}. Lowest event balance ${money(forecast.lowest)}.`}
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={forecast.points}
              margin={{ top: 15, right: 22, bottom: 10, left: 5 }}
            >
              <CartesianGrid vertical={false} stroke="#e8ecef" />
              <XAxis
                dataKey="date"
                minTickGap={65}
                tickFormatter={(d) => dateLabel(String(d))}
                tick={{ fontSize: 12 }}
              />
              <YAxis
                width={65}
                tickFormatter={(n) => `${Number(n) / 100000}k`}
                tick={{ fontSize: 12 }}
              />
              <Tooltip
                labelFormatter={(d) => dateLabel(String(d), true)}
                formatter={(value) => [
                  money(Number(value)),
                  "Projected balance",
                ]}
              />
              <ReferenceLine y={0} stroke="#bc6262" strokeDasharray="4 4" />
              <Line
                type="stepAfter"
                dataKey="balance"
                stroke="#536e67"
                strokeWidth={2.5}
                dot={false}
                isAnimationActive={false}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <p className="projection-note">
          The chart shows each day’s closing balance. Review the timeline for
          temporary gaps within a day. Funds are combined across active cash and
          bank accounts; make transfers before paying from a specific account.
        </p>
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Future cash flow timeline</h2>
            <p>
              Overdue unpaid bills are reserved today. Only the remaining amount
              is projected.
            </p>
          </div>
          <button
            className="button secondary"
            onClick={() => openForm({ type: "schedule", defaultDate: asOf })}
          >
            <Plus size={15} />
            Plan a bill
          </button>
        </div>
        {forecast.events.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Item</th>
                  <th>Type</th>
                  <th className="align-right">In / out</th>
                  <th className="align-right">Running balance</th>
                </tr>
              </thead>
              <tbody>
                {forecast.events
                  .slice((activePage - 1) * PAGE_SIZE, activePage * PAGE_SIZE)
                  .map((e) => (
                    <tr key={e.id}>
                      <td>
                        {dateLabel(e.date, true)}
                        {e.expectedDate !== e.date && (
                          <small className="projection-detail">
                            Due {dateLabel(e.expectedDate, true)}
                          </small>
                        )}
                      </td>
                      <td>
                        <strong>{e.name}</strong>
                      </td>
                      <td>
                        <Badge>
                          {e.source === "income"
                            ? "Expected income"
                            : e.source === "entry"
                              ? "Dated transaction"
                              : e.source === "card"
                                ? "Card payment"
                                : "Bill"}
                        </Badge>
                      </td>
                      <td
                        className={`align-right amount ${e.delta > 0 ? "positive" : ""}`}
                      >
                        {e.delta > 0 ? "+" : "−"}
                        {money(Math.abs(e.delta))}
                      </td>
                      <td
                        className={`align-right amount ${e.runningBalance < 0 ? "negative" : ""}`}
                      >
                        {money(e.runningBalance)}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="No upcoming cash movements listed."
            text="Plan income and bills to build your projection."
          />
        )}
        {pagination(activePage, pages, setPage, "Timeline pages")}
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Monthly projection</h2>
            <p>
              Opening funds, expected movements, and the balance left in each
              month.
            </p>
          </div>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Month</th>
                <th className="align-right">Opening</th>
                <th className="align-right">Inflows</th>
                <th className="align-right">Outflows</th>
                <th className="align-right">Closing</th>
                <th className="align-right">Lowest</th>
              </tr>
            </thead>
            <tbody>
              {forecast.months.map((m) => (
                <tr key={m.month}>
                  <td>
                    {new Date(
                      `${m.month}-01T12:00:00+08:00`,
                    ).toLocaleDateString("en-PH", {
                      month: "short",
                      year: "numeric",
                      timeZone: "Asia/Manila",
                    })}
                  </td>
                  {[m.opening, m.inflows, m.outflows, m.closing, m.lowest].map(
                    (n, i) => (
                      <td
                        key={i}
                        className={`align-right amount ${n < 0 ? "negative" : ""}`}
                      >
                        {money(n)}
                      </td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Expected income calendar</h2>
            <p>
              Expected through {dateLabel(end, true)}. Record receipts only
              after money arrives.
            </p>
          </div>
          <div className="segmented">
            {["pending", "all"].map((f) => (
              <button
                key={f}
                className={incomeFilter === f ? "active" : ""}
                onClick={() => {
                  setIncomeFilter(f);
                  setIncomePage(1);
                }}
              >
                {f === "pending" ? "To receive" : "All income"}
              </button>
            ))}
          </div>
        </div>
        {incomes.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Income</th>
                  <th>Expected</th>
                  <th>Status</th>
                  <th className="align-right">Remaining</th>
                  <th className="align-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {incomes
                  .slice(
                    (activeIncomePage - 1) * PAGE_SIZE,
                    activeIncomePage * PAGE_SIZE,
                  )
                  .map((o) => (
                    <tr key={`${o.schedule.id}:${o.date}`}>
                      <td>
                        <strong>{o.schedule.name}</strong>
                        <small className="projection-detail">
                          {
                            state.accounts.find(
                              (a) => a.id === o.schedule.destinationAccountId,
                            )?.name
                          }
                          {o.paid > 0 ? ` · ${money(o.paid)} received` : ""}
                        </small>
                      </td>
                      <td>{dateLabel(o.date, true)}</td>
                      <td>
                        <Badge
                          tone={
                            o.remaining === 0
                              ? "green"
                              : o.date < asOf
                                ? "amber"
                                : "neutral"
                          }
                        >
                          {o.remaining === 0
                            ? "Received"
                            : o.schedule.archived
                              ? "Archived"
                              : o.date < asOf
                                ? "Overdue"
                                : o.paid > 0
                                  ? "Partially received"
                                  : "Expected"}
                        </Badge>
                      </td>
                      <td className="align-right amount">
                        {money(o.remaining)}
                      </td>
                      <td className="align-right">
                        {o.remaining > 0 && !o.schedule.archived && (
                          <button
                            className="button secondary small"
                            onClick={() =>
                              openForm({ type: "receive", occurrence: o })
                            }
                          >
                            Record receipt
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="No expected income listed."
            text="Add salary, freelance payments, or other expected income below."
          />
        )}
        {pagination(
          activeIncomePage,
          incomePages,
          setIncomePage,
          "Income calendar pages",
        )}
      </section>
      <section className="panel schedule-panel">
        <div className="panel-heading">
          <div>
            <h2>Income plans</h2>
            <p>
              One-time or recurring · edit future dates before receipts are
              recorded.
            </p>
          </div>
          <button
            className="button secondary"
            onClick={() =>
              openForm({ type: "incomeSchedule", defaultDate: asOf })
            }
          >
            <Plus size={15} />
            Plan income
          </button>
        </div>
        {plans.length ? (
          plans.map((s) => (
            <div className="schedule-row" key={s.id}>
              <span className="payment-icon">
                <TrendingUp size={18} />
              </span>
              <div>
                <strong>{s.name}</strong>
                <small>
                  {s.frequency} · from {dateLabel(s.startDate, true)}
                  {s.endDate ? ` until ${dateLabel(s.endDate, true)}` : ""}
                </small>
              </div>
              <Badge>{s.archived ? "Archived" : "Active"}</Badge>
              <strong className="amount">{money(s.amount)}</strong>
              <button
                className="icon-button"
                aria-label={`Edit ${s.name}`}
                onClick={() =>
                  openForm({ type: "incomeSchedule", schedule: s })
                }
              >
                <Pencil size={16} />
              </button>
            </div>
          ))
        ) : (
          <Empty
            title="Make room for what’s coming in."
            text="Plan your salary or a one-time payment without changing your actual balance."
          />
        )}
      </section>
      <p className="projection-note">
        Projection includes scheduled bills, card payments, expected income, and
        future-dated transactions that change cash or bank funds. It excludes
        unplanned everyday spending and owings without dated transactions.
        Estimates depend on the dates and amounts you enter. Your Overview
        payment check continues to use money already available.
      </p>
    </div>
  );
}
