"use client";
import {
  CalendarDays,
  Check,
  Plus,
  ReceiptText,
  TriangleAlert,
  Wallet,
} from "lucide-react";
import { dateLabel, money } from "@/lib/finance";
import type { MonthlyCoverageSummary } from "@/lib/reports";
import type { Occurrence } from "@/lib/types";
import { Badge } from "./ui";

export default function MonthlyCoverage({
  summary: s,
  onSchedule,
  onManage,
  onPay,
}: {
  summary: MonthlyCoverageSummary;
  onSchedule: () => void;
  onManage?: () => void;
  onPay?: (item: Occurrence) => void;
}) {
  const monthLabel = new Date(`${s.start}T12:00:00+08:00`).toLocaleDateString(
    "en-PH",
    { month: "long", year: "numeric", timeZone: "Asia/Manila" },
  );
  const covered = s.status === "covered",
    empty = s.status === "nothing_due";
  const Icon = empty ? CalendarDays : covered ? Check : TriangleAlert;
  return (
    <section
      className={`panel monthly-coverage ${s.status}`}
      aria-labelledby="coverage-title"
    >
      <div className="coverage-heading">
        <div>
          <span className="eyebrow">MONTHLY PAYMENT CHECK</span>
          <h2 id="coverage-title">Can your money cover {monthLabel}?</h2>
          <p>
            Current cash and bank funds against unpaid scheduled bills and card
            payments.
          </p>
        </div>
        <button className="button secondary" onClick={onSchedule}>
          <Plus size={15} />
          Schedule payment
        </button>
      </div>
      <div className="coverage-grid">
        <div>
          <span>
            <Wallet size={15} />
            Cash & bank now
          </span>
          <strong>{money(s.available)}</strong>
          <small>From active accounts</small>
        </div>
        <div>
          <span>
            <CalendarDays size={15} />
            Still due this month
          </span>
          <strong>{money(s.monthRemaining)}</strong>
          <small>{money(s.paid)} already paid toward these bills</small>
        </div>
        <div>
          <span>
            <ReceiptText size={15} />
            Unpaid before this month
          </span>
          <strong>{money(s.earlierRemaining)}</strong>
          <small>
            {s.earlierUnpaid.length} earlier payment
            {s.earlierUnpaid.length === 1 ? "" : "s"} to reserve for
          </small>
        </div>
      </div>
      <div className="coverage-result">
        <span className="coverage-status-icon">
          <Icon size={22} />
        </span>
        <div>
          <h3>
            {empty
              ? "No scheduled payments left through this month"
              : covered
                ? "Enough to cover your scheduled payments"
                : "Your scheduled payments need more funds"}
          </h3>
          <p>
            {empty
              ? "Add upcoming bills and card statements to keep this check complete."
              : `${money(s.required)} still to cover by ${dateLabel(s.end, true)}.`}
          </p>
        </div>
        <div className="coverage-result-amount">
          <small>
            {s.afterPayments < 0
              ? empty
                ? "Current balance below zero"
                : "Shortfall"
              : "Left after these payments"}
          </small>
          <strong>{money(Math.abs(s.afterPayments))}</strong>
        </div>
      </div>
      {s.required > 0 && (
        <div
          className="coverage-meter"
          role="meter"
          aria-label="Scheduled payment coverage"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={s.coveragePercent}
          aria-valuetext={`${s.coveragePercent}% of remaining payments covered by current funds`}
        >
          <span style={{ width: `${s.coveragePercent}%` }} />
        </div>
      )}
      <div className="coverage-footnote">
        <p>
          Scheduled bills and card payments only; everyday spending and future
          income are excluded. Record payments from the calendar to update
          what’s still due. For future months, funds are also reserved for
          earlier unpaid payments.
        </p>
        {onManage && (
          <button className="text-button" onClick={onManage}>
            View this month’s payments
          </button>
        )}
      </div>
      {onPay && s.earlierUnpaid.length > 0 && (
        <details className="coverage-earlier">
          <summary>
            Review {s.earlierUnpaid.length} unpaid payment
            {s.earlierUnpaid.length === 1 ? "" : "s"} due before this month
          </summary>
          <div>
            {s.earlierUnpaid.map((o) => (
              <div
                className="coverage-earlier-row"
                key={`${o.schedule.id}-${o.date}`}
              >
                <div>
                  <strong>{o.schedule.name}</strong>
                  <small>Due {dateLabel(o.date, true)}</small>
                </div>
                <Badge tone={o.status === "overdue" ? "red" : "neutral"}>
                  {o.status}
                </Badge>
                <strong>{money(o.remaining)}</strong>
                <button
                  className="button secondary small"
                  onClick={() => onPay(o)}
                >
                  Record payment
                </button>
              </div>
            ))}
          </div>
        </details>
      )}
    </section>
  );
}
