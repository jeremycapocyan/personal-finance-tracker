"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ArrowLeftRight,
  Bell,
  Building2,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  CreditCard,
  Download,
  Ellipsis,
  Eye,
  Layers,
  LayoutDashboard,
  ListTree,
  HardDriveDownload,
  Menu,
  Pencil,
  Plus,
  ReceiptText,
  Search,
  ShieldCheck,
  TrendingUp,
  Users,
  Wallet,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  applyCommand,
  accountBalances,
  cashAccounts,
  dateLabel,
  money,
  occurrences,
} from "@/lib/finance";
import { validateState } from "@/lib/backups";
import { ledgerHealth } from "@/lib/reconciliation";
import BalanceCheck, { LedgerCheck, TrialBalance } from "./balance-check";
import { useToday } from "./use-today";
import {
  chartData,
  monthlyCoverage,
  overview,
  periodTotals,
  spendingData,
} from "@/lib/reports";
import MonthlyCoverage from "./monthly-coverage";
import Projections from "./projections";
import type {
  Account,
  AccountType,
  Command,
  Entry,
  FinanceState,
  Occurrence,
} from "@/lib/types";
import {
  CHANGE_CHANNEL,
  LocalWorkspaceStore,
  WorkspaceConflict,
  type StoredWorkspace,
} from "@/lib/local-store";
import BackupDialog from "./backup-dialog";
import { demoState } from "@/lib/demo";
import FinanceForm, { formTitle, type FormSpec } from "./finance-form";
import { Badge, Empty, Modal } from "./ui";

type Page =
  | "Overview"
  | "Transactions"
  | "Accounts"
  | "Bills & payments"
  | "Projections"
  | "Owings"
  | "Chart of accounts";
const nav: { label: Page; icon: LucideIcon; section?: boolean }[] = [
  { label: "Overview", icon: LayoutDashboard },
  { label: "Transactions", icon: ArrowLeftRight },
  { label: "Accounts", icon: Wallet },
  { label: "Bills & payments", icon: CalendarDays, section: true },
  { label: "Projections", icon: TrendingUp },
  { label: "Owings", icon: Users },
  { label: "Chart of accounts", icon: ListTree },
];
const colors = [
  "#525c65",
  "#84909a",
  "#abb4bc",
  "#c5ccd2",
  "#dde2e7",
  "#6e8c86",
  "#a2afa5",
];
const kindLabels: Record<Entry["kind"], string> = {
  income: "Income",
  expense: "Expense",
  transfer: "Transfer",
  opening: "Opening balance",
  lend: "Money lent",
  borrow: "Money borrowed",
  repayment: "Repayment",
  bill_payment: "Bill payment",
  card_payment: "Card payment",
};

export default function FinanceApp({
  initialState,
  mode,
}: {
  initialState: FinanceState;
  mode: "demo" | "local";
}) {
  const asOf = useToday();
  const [state, setState] = useState(initialState);
  const [storageReady, setStorageReady] = useState(mode === "demo"),
    [storageError, setStorageError] = useState(""),
    [backupsOpen, setBackupsOpen] = useState(false),
    [loadAttempt, setLoadAttempt] = useState(0);
  const [page, setPage] = useState<Page>("Overview"),
    [month, setMonth] = useState(asOf.slice(0, 7));
  const [isMobile, setIsMobile] = useState(false);
  const [form, setForm] = useState<FormSpec | null>(null),
    [busy, setBusy] = useState(false),
    [mobileNav, setMobileNav] = useState(false);
  const [toast, setToast] = useState(""),
    [help, setHelp] = useState(false),
    [deleteEntry, setDeleteEntry] = useState<Entry | null>(null);
  const [query, setQuery] = useState(""),
    [kindFilter, setKindFilter] = useState("all"),
    [accountFilter, setAccountFilter] = useState("all"),
    [paymentFilter, setPaymentFilter] = useState("unpaid");
  const [accountTypeFilter, setAccountTypeFilter] = useState("all"),
    [showArchived, setShowArchived] = useState(false),
    [transactionPage, setTransactionPage] = useState(1);
  const saving = useRef(false),
    demoReady = useRef(false),
    sidebarRef = useRef<HTMLElement>(null),
    storeRef = useRef<LocalWorkspaceStore | null>(null),
    channelRef = useRef<BroadcastChannel | null>(null),
    revisionRef = useRef(0);
  const acceptStored = useCallback((record: StoredWorkspace) => {
    if (record.revision >= revisionRef.current) {
      revisionRef.current = record.revision;
      setState(record.state);
    }
  }, []);
  useEffect(() => {
    if (mode !== "local") return;
    let active = true;
    setStorageError("");
    setStorageReady(false);
    if (!window.indexedDB) {
      setStorageError(
        "Browser storage is unavailable. Allow site storage in your browser to use your tracker.",
      );
      return;
    }
    const store = new LocalWorkspaceStore(window.indexedDB);
    storeRef.current = store;
    const refresh = async () => {
      try {
        const record = await store.load(initialState);
        if (active) {
          acceptStored(record);
          setStorageReady(true);
        }
      } catch (e) {
        if (active)
          setStorageError(
            e instanceof Error
              ? e.message
              : "Your saved tracker could not be opened. Nothing was overwritten.",
          );
      }
    };
    void refresh();
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel(CHANGE_CHANNEL);
      channel.onmessage = () => {
        void refresh();
      };
      channelRef.current = channel;
    } catch {
      /* Visibility refresh still works without BroadcastChannel. */
    }
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      active = false;
      channel?.close();
      channelRef.current = null;
      document.removeEventListener("visibilitychange", onVisible);
      void store.close();
    };
  }, [mode, initialState, acceptStored, loadAttempt]);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 760px)");
    const update = () => {
      setIsMobile(media.matches);
      if (!media.matches) setMobileNav(false);
    };
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (!mobileNav || !isMobile) return;
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    sidebarRef.current?.querySelector<HTMLElement>("button")?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileNav(false);
      if (event.key === "Tab") {
        const controls = Array.from(
          sidebarRef.current?.querySelectorAll<HTMLElement>(
            "a[href], button",
          ) ?? [],
        );
        if (event.shiftKey && document.activeElement === controls[0]) {
          event.preventDefault();
          controls.at(-1)?.focus();
        } else if (
          !event.shiftKey &&
          document.activeElement === controls.at(-1)
        ) {
          event.preventDefault();
          controls[0]?.focus();
        }
      }
    };
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("keydown", key);
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, [mobileNav, isMobile]);
  useEffect(() => {
    if (mode === "demo") {
      try {
        const stored = sessionStorage.getItem("slate-demo-v1");
        if (stored) {
          const parsed = JSON.parse(stored);
          if (
            parsed.accounts &&
            parsed.entries &&
            parsed.debts &&
            parsed.schedules
          )
            setState(validateState(parsed));
        }
      } catch {
        /* A fresh demo is always available. */
      }
      demoReady.current = true;
    }
  }, [mode]);
  useEffect(() => {
    if (mode === "demo" && demoReady.current) {
      try {
        sessionStorage.setItem("slate-demo-v1", JSON.stringify(state));
      } catch {
        /* Demo still works in memory. */
      }
    }
  }, [state, mode]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 4500);
    return () => clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    setTransactionPage(1);
  }, [query, month, kindFilter, accountFilter]);
  const closeForm = useCallback(() => setForm(null), []),
    closeHelp = useCallback(() => setHelp(false), []),
    closeDelete = useCallback(() => setDeleteEntry(null), []),
    closeBackups = useCallback(() => setBackupsOpen(false), []);
  const balances = useMemo(() => accountBalances(state, asOf), [state, asOf]);
  const totals = useMemo(
    () => overview(state, asOf, balances),
    [state, asOf, balances],
  );
  const health = useMemo(
    () => ledgerHealth(state, asOf, balances),
    [state, asOf, balances],
  );
  const period = useMemo(
    () => periodTotals(state, month, asOf),
    [state, month, asOf],
  );
  const spending = useMemo(
    () => spendingData(state, month, asOf),
    [state, month, asOf],
  );
  const flowChart = useMemo(
    () => chartData(state, month, asOf),
    [state, month, asOf],
  );
  const owingStatus = useMemo(() => {
    const result = new Map(
      state.debts.map((d) => [d.id, { remaining: 0, start: "" }]),
    );
    for (const e of state.entries) {
      const item = e.debtId ? result.get(e.debtId) : undefined;
      if (!item) continue;
      if (e.kind !== "repayment") item.start = e.date;
      if (e.date <= asOf)
        item.remaining += e.kind === "repayment" ? -e.amount : e.amount;
    }
    return result;
  }, [state, asOf]);
  const allOccurrences = useMemo(
    () => occurrences(state, undefined, asOf),
    [state, asOf],
  );
  const coverage = useMemo(
    () => monthlyCoverage(state, month, asOf),
    [state, month, asOf],
  );
  const monthlyOccurrences = coverage.monthlyItems;
  const upcoming = allOccurrences.filter(
    (o) => o.remaining > 0 && !o.schedule.archived,
  );
  const overdue = upcoming.filter((o) => o.date < asOf);
  const accountNames = useMemo(
    () => new Map(state.accounts.map((a) => [a.id, a.name])),
    [state.accounts],
  );
  const accountName = (id: string) => accountNames.get(id) ?? "Account";
  const orderedEntries = useMemo(
    () =>
      [...state.entries].reverse().sort((a, b) => b.date.localeCompare(a.date)),
    [state.entries],
  );
  const displayedEntries = useMemo(
    () =>
      orderedEntries.filter(
        (e) =>
          e.date.startsWith(month) &&
          (kindFilter === "all" || e.kind === kindFilter) &&
          (accountFilter === "all" ||
            e.lines.some((l) => l.accountId === accountFilter)) &&
          `${e.description} ${e.payee} ${accountName(e.accountId)} ${accountName(e.offsetAccountId)}`
            .toLowerCase()
            .includes(query.toLowerCase()),
      ),
    [orderedEntries, accountNames, month, kindFilter, accountFilter, query],
  );
  const recentEntries = useMemo(
    () =>
      orderedEntries.filter((e) => e.date.startsWith(month) && e.date <= asOf),
    [orderedEntries, month, asOf],
  );
  useEffect(() => {
    setTransactionPage((p) =>
      Math.min(p, Math.max(1, Math.ceil(displayedEntries.length / 10))),
    );
  }, [displayedEntries.length]);
  const displayName = mode === "demo" ? "Alex Morgan" : "Your workspace";
  function openBackups() {
    setMobileNav(false);
    setBackupsOpen(true);
  }
  async function refreshAfterConflict(error: unknown) {
    if (error instanceof WorkspaceConflict && storeRef.current)
      acceptStored(await storeRef.current.load(initialState));
    throw error;
  }
  async function restoreBackup(replacement: FinanceState) {
    if (!storeRef.current || saving.current)
      throw new Error("Your tracker is not ready. Try again shortly.");
    saving.current = true;
    setBusy(true);
    try {
      const record = await storeRef.current.restore(
        revisionRef.current,
        replacement,
      );
      acceptStored(record);
      channelRef.current?.postMessage(record.revision);
      setBackupsOpen(false);
      setPage("Overview");
      setQuery("");
      setAccountFilter("all");
      setKindFilter("all");
      setMonth(asOf.slice(0, 7));
      setToast("Backup restored and saved in this browser.");
    } catch (error) {
      await refreshAfterConflict(error);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  async function submit(command: Command) {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    try {
      if (mode === "demo") setState(applyCommand(state, command));
      else {
        if (!storeRef.current || !storageReady)
          throw new Error("Your tracker is not ready. Try again shortly.");
        try {
          const record = await storeRef.current.commit(
            revisionRef.current,
            command,
          );
          acceptStored(record);
          channelRef.current?.postMessage(record.revision);
        } catch (error) {
          await refreshAfterConflict(error);
        }
      }
      setForm(null);
      setDeleteEntry(null);
      setToast(
        command.type === "entry.delete"
          ? "Transaction deleted. Balances updated."
          : "Saved. Your finances are up to date.",
      );
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }
  function navigate(next: Page) {
    setPage(next);
    setMobileNav(false);
    setQuery("");
  }
  function shiftMonth(step: number) {
    const [y, m] = month.split("-").map(Number);
    const next = new Date(Date.UTC(y, m - 1 + step, 1))
      .toISOString()
      .slice(0, 7);
    if (next >= "1900-01" && next <= "2200-12") setMonth(next);
  }
  function exportCsv() {
    const rows = [
      [
        "Date",
        "Type",
        "Description",
        "Payee",
        "Account",
        "Category / destination",
        "Amount (PHP)",
      ],
      ...displayedEntries.map((e) => [
        e.date,
        kindLabels[e.kind],
        e.description,
        e.payee,
        accountName(e.accountId),
        accountName(e.offsetAccountId),
        (e.amount / 100).toFixed(2),
      ]),
    ];
    const csv = rows
      .map((row) =>
        row
          .map(
            (cell) =>
              `"${String(cell)
                .replace(/^[=+@-]/, "'$&")
                .replaceAll('"', '""')}"`,
          )
          .join(","),
      )
      .join("\r\n");
    const url = URL.createObjectURL(
      new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8;" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = `slate-transactions-${month}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    setToast("Transactions exported.");
  }
  const addTransaction = () => setForm({ type: "transaction" });
  const pay = (occurrence: Occurrence) => setForm({ type: "pay", occurrence });
  const positiveEntry = (e: Entry) =>
    e.kind === "income" ||
    e.kind === "borrow" ||
    (e.kind === "repayment" &&
      state.debts.find((d) => d.id === e.debtId)?.direction === "receivable");
  const entryIcon = (e: Entry) =>
    e.kind === "transfer" || e.kind === "opening"
      ? ArrowLeftRight
      : positiveEntry(e)
        ? ArrowDownLeft
        : e.kind === "card_payment"
          ? CreditCard
          : ReceiptText;

  const transactionTable = (entries: Entry[], compact = false) =>
    entries.length === 0 ? (
      <Empty
        title="A clean slate."
        text="Add a transaction or change your filters to see your activity here."
        action={
          <button className="button secondary" onClick={addTransaction}>
            <Plus size={16} /> Add transaction
          </button>
        }
      />
    ) : (
      <div className="table-scroll">
        <table className="transaction-table">
          <thead>
            <tr>
              <th>Transaction</th>
              <th>Account</th>
              {!compact && <th>Category / type</th>}
              <th>Date</th>
              <th className="align-right">Amount</th>
              <th>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {entries.map((e) => {
              const Icon = entryIcon(e);
              return (
                <tr key={e.id}>
                  <td>
                    <div className="transaction-name">
                      <span
                        className={`transaction-icon ${positiveEntry(e) ? "income" : ""}`}
                      >
                        <Icon size={17} />
                      </span>
                      <span>
                        <strong>{e.payee || e.description}</strong>
                        <small>
                          {e.payee ? e.description : kindLabels[e.kind]}
                        </small>
                      </span>
                    </div>
                  </td>
                  <td>
                    <span className="table-account">
                      <span className="tiny-square" />
                      {accountName(e.accountId)}
                    </span>
                  </td>
                  {!compact && (
                    <td>
                      <span className="category-label">
                        {e.kind === "income" ||
                        e.kind === "expense" ||
                        e.kind === "bill_payment"
                          ? accountName(e.offsetAccountId)
                          : kindLabels[e.kind]}
                      </span>
                    </td>
                  )}
                  <td className="muted nowrap">{dateLabel(e.date)}</td>
                  <td
                    className={`align-right amount ${positiveEntry(e) ? "positive" : ""}`}
                  >
                    {positiveEntry(e)
                      ? "+"
                      : ["transfer", "opening"].includes(e.kind)
                        ? ""
                        : "−"}
                    {money(e.amount)}
                  </td>
                  <td>
                    <details className="row-menu">
                      <summary aria-label={`Actions for ${e.description}`}>
                        <Ellipsis size={18} />
                      </summary>
                      <div>
                        {!e.debtId && !e.scheduleId && (
                          <button
                            onClick={() =>
                              setForm({
                                type:
                                  e.kind === "transfer"
                                    ? "transfer"
                                    : "transaction",
                                entry: e,
                              })
                            }
                          >
                            <Pencil size={14} />
                            Edit
                          </button>
                        )}
                        <button
                          className="danger-text"
                          onClick={() => setDeleteEntry(e)}
                        >
                          <X size={14} />
                          Delete
                        </button>
                      </div>
                    </details>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    );

  if (!storageReady || storageError)
    return (
      <main className="setup-page">
        {storageError ? (
          <div className="setup-card">
            <span className="eyebrow">BROWSER STORAGE</span>
            <h1>Your tracker couldn’t be opened.</h1>
            <p role="alert">{storageError}</p>
            <button
              className="button primary"
              onClick={() => setLoadAttempt((n) => n + 1)}
            >
              Try again
            </button>
          </div>
        ) : (
          <>
            <div className="loading-orb" />
            <p>Opening your saved tracker…</p>
          </>
        )}
      </main>
    );
  return (
    <div className="app-shell">
      {mobileNav && (
        <div className="sidebar-scrim" onClick={() => setMobileNav(false)} />
      )}
      <aside
        ref={sidebarRef}
        className={`sidebar ${mobileNav ? "is-open" : ""}`}
        inert={isMobile && !mobileNav}
      >
        <a className="brand" href={mode === "demo" ? "/demo" : "/"}>
          <span className="brand-icon">
            <Layers size={22} strokeWidth={1.8} />
          </span>
          slate<span className="brand-dot">.</span>
        </a>
        <button
          className="icon-button drawer-close"
          aria-label="Close navigation"
          onClick={() => setMobileNav(false)}
        >
          <X size={19} />
        </button>
        <div className="workspace">
          <span className="workspace-symbol">P</span>
          <span>
            <strong>Personal workspace</strong>
            <small>Make every peso count</small>
          </span>
          <ShieldCheck size={15} />
        </div>
        <p className="nav-label">WORKSPACE</p>
        <nav aria-label="Main navigation">
          {nav.map(({ label, icon: Icon, section }) => (
            <button
              key={label}
              className={`nav-item ${page === label ? "active" : ""} ${section ? "section-start" : ""}`}
              aria-current={page === label ? "page" : undefined}
              onClick={() => navigate(label)}
            >
              <Icon size={19} strokeWidth={1.7} />
              <span>{label}</span>
              {label === "Bills & payments" && overdue.length > 0 && (
                <span className="nav-count">{overdue.length}</span>
              )}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-note">
            <span className="note-mark">
              <TrendingUp size={20} />
            </span>
            <strong>A little more clarity.</strong>
            <p>Good decisions start with knowing where you stand.</p>
            <button
              onClick={() => {
                setMobileNav(false);
                setHelp(true);
              }}
            >
              Get to know Slate <CircleHelp size={14} />
            </button>
          </div>
          {mode === "local" && (
            <button className="help-link" onClick={openBackups}>
              <HardDriveDownload size={18} />
              Backups & restore
            </button>
          )}
          <button
            className="help-link"
            onClick={() => {
              setMobileNav(false);
              setHelp(true);
            }}
          >
            <CircleHelp size={18} /> Help & how it works
          </button>
          <div className="profile">
            <div className="avatar">
              {displayName.slice(0, 1).toUpperCase()}
            </div>
            <div>
              <strong>{displayName}</strong>
              <small>
                {mode === "demo" ? "Demo workspace" : "Saved in this browser"}
              </small>
            </div>
            {mode === "local" && (
              <button
                className="icon-button"
                aria-label="Open backups"
                onClick={openBackups}
              >
                <HardDriveDownload size={17} />
              </button>
            )}
          </div>
        </div>
      </aside>
      <div className="main-shell" inert={isMobile && mobileNav}>
        <header className="topbar">
          <div className="topbar-location">
            <button
              className="icon-button mobile-menu"
              aria-label="Open navigation"
              onClick={() => setMobileNav(true)}
            >
              <Menu size={21} />
            </button>
            <span className="desktop-only">Workspace</span>
            <span className="breadcrumb-divider desktop-only">/</span>
            <strong>{page}</strong>
          </div>
          <div className="topbar-actions">
            {mode === "local" && (
              <button
                className="icon-button"
                aria-label="Backups and restore"
                onClick={openBackups}
              >
                <HardDriveDownload size={19} />
              </button>
            )}
            <div className="global-search">
              <Search size={16} />
              <input
                aria-label="Search transactions"
                placeholder="Search transactions…"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setPage("Transactions");
                }}
              />
            </div>
            <span className="currency-tag">
              PHP <span>₱</span>
            </span>
            <button
              className="notification-button"
              aria-label={`${upcoming.length} upcoming payments`}
              onClick={() => navigate("Bills & payments")}
            >
              <Bell size={19} />
              {overdue.length > 0 && <i />}
            </button>
            <div className="top-avatar">
              {displayName.slice(0, 1).toUpperCase()}
            </div>
          </div>
        </header>
        {mode === "demo" && (
          <div className="demo-banner">
            <span>
              <Eye size={14} />
              You’re exploring a demo. Changes stay in this browser tab.
            </span>
            <a href="/">Open my personal tracker</a>
          </div>
        )}
        {mode === "local" && (
          <div className="local-banner">
            <span>
              <HardDriveDownload size={14} />
              Saved in this browser · No login needed
            </span>
            <button onClick={openBackups}>Back up your records</button>
          </div>
        )}
        <main id="main-content" className="main-content">
          <div className="page-heading">
            <div>
              <div className="eyebrow">
                {page === "Overview"
                  ? "YOUR MONEY, IN FOCUS"
                  : "YOUR PERSONAL FINANCE WORKSPACE"}
              </div>
              <h1>{page === "Overview" ? "Financial overview" : page}</h1>
              <p>
                {
                  {
                    Overview:
                      "A clear picture of where you stand. And where you’re heading.",
                    Transactions:
                      "Every peso has a story. Keep yours in one place.",
                    Accounts: "Know where your money lives.",
                    "Bills & payments":
                      "A little planning. A lot less last-minute.",
                    Projections:
                      "Look ahead at your income, bills, and the money left between them.",
                    Owings: "Keep track of what’s owed, in both directions.",
                    "Chart of accounts":
                      "A solid foundation for your financial picture.",
                  }[page]
                }
              </p>
            </div>
            <div className="heading-actions">
              {(page === "Overview" ||
                page === "Accounts" ||
                page === "Transactions") && (
                <button
                  className="button secondary"
                  onClick={() => setForm({ type: "transfer" })}
                >
                  <ArrowLeftRight size={16} />
                  Transfer
                </button>
              )}
              <button
                className="button primary"
                onClick={() =>
                  setForm({
                    type:
                      page === "Accounts" || page === "Chart of accounts"
                        ? "account"
                        : page === "Bills & payments"
                          ? "schedule"
                          : page === "Projections"
                            ? "incomeSchedule"
                            : page === "Owings"
                              ? "debt"
                              : "transaction",
                    defaultDate:
                      page === "Projections" || month === asOf.slice(0, 7)
                        ? asOf
                        : `${month}-01`,
                  })
                }
              >
                <Plus size={17} />
                {page === "Accounts" || page === "Chart of accounts"
                  ? "Add account"
                  : page === "Bills & payments"
                    ? "Schedule payment"
                    : page === "Projections"
                      ? "Plan income"
                      : page === "Owings"
                        ? "Add owing"
                        : "Add transaction"}
              </button>
            </div>
          </div>

          {(page === "Overview" ||
            page === "Transactions" ||
            page === "Bills & payments") && (
            <div className="period-row">
              <div className="period-picker">
                <CalendarDays size={16} />
                <input
                  aria-label="Reporting month"
                  type="month"
                  value={month}
                  min="1900-01"
                  max="2200-12"
                  onChange={(e) => {
                    if (
                      /^\d{4}-(0[1-9]|1[0-2])$/.test(e.target.value) &&
                      e.target.value >= "1900-01" &&
                      e.target.value <= "2200-12"
                    )
                      setMonth(e.target.value);
                  }}
                />
                <span className="period-buttons">
                  <button
                    className="icon-button"
                    aria-label="Previous month"
                    onClick={() => shiftMonth(-1)}
                  >
                    <ChevronLeft size={15} />
                  </button>
                  <button
                    className="icon-button"
                    aria-label="Next month"
                    onClick={() => shiftMonth(1)}
                  >
                    <ChevronRight size={15} />
                  </button>
                </span>
              </div>
              <span className="period-note">
                <span className="live-dot" />
                {mode === "demo" ? "Sample data · PHP" : "All accounts · PHP"}
              </span>
            </div>
          )}

          {(page === "Overview" || page === "Bills & payments") && (
            <MonthlyCoverage
              summary={coverage}
              onSchedule={() =>
                setForm({
                  type: "schedule",
                  defaultDate:
                    month === asOf.slice(0, 7) ? asOf : `${month}-01`,
                })
              }
              onManage={
                page === "Overview"
                  ? () => navigate("Bills & payments")
                  : undefined
              }
              onPay={page === "Bills & payments" ? pay : undefined}
            />
          )}
          {page === "Overview" && (
            <>
              <div className="stats-grid">
                <Stat
                  title="Available balance"
                  value={money(totals.available)}
                  icon={Wallet}
                  subtitle="Across active cash & bank accounts"
                  featured
                />
                <Stat
                  title="Income this month"
                  value={money(period.income)}
                  icon={ArrowDownLeft}
                  subtitle={`${state.entries.filter((e) => e.kind === "income" && e.date.startsWith(month) && e.date <= asOf).length} income transactions`}
                  tone="green"
                />
                <Stat
                  title="Expenses this month"
                  value={money(period.expense)}
                  icon={ArrowUpRight}
                  subtitle="What you’ve spent this month"
                />
                <Stat
                  title="Net worth"
                  value={money(totals.netWorth)}
                  icon={TrendingUp}
                  subtitle="Everything you own, less what you owe"
                />
              </div>
              <LedgerCheck
                health={health}
                onReview={() => navigate("Accounts")}
              />
              <div className="overview-grid">
                <section className="panel cashflow-panel">
                  <div className="panel-heading">
                    <div>
                      <h2>Cash flow</h2>
                      <p>A little perspective on your money.</p>
                    </div>
                    <span className="subtle-label">Last 6 months</span>
                  </div>
                  <div className="chart-legend">
                    <span>
                      <i className="legend-square income-bar" />
                      Income
                    </span>
                    <span>
                      <i className="legend-square expense-bar" />
                      Expenses
                    </span>
                    <strong>
                      Net{" "}
                      <span
                        className={
                          period.income - period.expense >= 0 ? "positive" : ""
                        }
                      >
                        {money(period.income - period.expense, true)}
                      </span>
                    </strong>
                  </div>
                  <div className="cashflow-chart">
                    <ResponsiveContainer
                      width="100%"
                      height="100%"
                      minWidth={0}
                    >
                      <BarChart
                        data={flowChart}
                        barGap={5}
                        margin={{ top: 15, right: 0, bottom: 0, left: -12 }}
                      >
                        <CartesianGrid
                          vertical={false}
                          stroke="#edf0f2"
                          strokeDasharray="3 5"
                        />
                        <XAxis
                          dataKey="label"
                          axisLine={false}
                          tickLine={false}
                          tick={{ fill: "#858b92", fontSize: 12 }}
                          dy={8}
                        />
                        <YAxis
                          axisLine={false}
                          tickLine={false}
                          tick={{ fill: "#858b92", fontSize: 11 }}
                          tickFormatter={(v) =>
                            Math.abs(v) < 1000 ? `₱${v}` : `₱${v / 1000}k`
                          }
                        />
                        <Tooltip
                          cursor={{ fill: "#f4f5f6", radius: 4 }}
                          formatter={(value, name) => [
                            money(Number(value) * 100, true),
                            name === "income" ? "Income" : "Expenses",
                          ]}
                          contentStyle={{
                            borderRadius: 10,
                            border: "1px solid #e4e7eb",
                            fontSize: 13,
                          }}
                        />
                        <Bar
                          dataKey="income"
                          fill="#525c65"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={24}
                        />
                        <Bar
                          dataKey="expenses"
                          fill="#c7ced4"
                          radius={[4, 4, 0, 0]}
                          maxBarSize={24}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="chart-footer">
                    <span>
                      <span className="small-dot" /> Income and expenses only
                    </span>
                    <span>Transfers stay out of the picture.</span>
                  </div>
                </section>
                <section className="panel spending-panel">
                  <div className="panel-heading">
                    <div>
                      <h2>Spending breakdown</h2>
                      <p>Where the month’s money went.</p>
                    </div>
                    <span className="panel-symbol">
                      <ReceiptText size={18} />
                    </span>
                  </div>
                  {spending.length ? (
                    <>
                      <div className="donut-wrap">
                        <ResponsiveContainer
                          width="100%"
                          height={190}
                          minWidth={0}
                        >
                          <PieChart>
                            <Pie
                              data={spending}
                              dataKey="value"
                              nameKey="name"
                              innerRadius={65}
                              outerRadius={83}
                              paddingAngle={3}
                              cornerRadius={3}
                              stroke="none"
                            >
                              {spending.map((item, i) => (
                                <Cell
                                  key={item.id}
                                  fill={colors[i % colors.length]}
                                />
                              ))}
                            </Pie>
                            <Tooltip
                              formatter={(value) => money(Number(value) * 100)}
                              contentStyle={{ borderRadius: 10, fontSize: 13 }}
                            />
                          </PieChart>
                        </ResponsiveContainer>
                        <div className="donut-center">
                          <span>Total spent</span>
                          <strong>{money(period.expense, true)}</strong>
                        </div>
                      </div>
                      <div className="spending-legend">
                        {spending.slice(0, 4).map((item, i) => (
                          <div key={item.id}>
                            <span>
                              <i style={{ background: colors[i] }} />
                              {item.name}
                            </span>
                            <strong>
                              {Math.round(
                                (item.value * 10000) / period.expense,
                              )}
                              %
                            </strong>
                          </div>
                        ))}
                      </div>
                    </>
                  ) : (
                    <Empty
                      title="Room to breathe."
                      text="Your spending breakdown will appear after your first expense."
                    />
                  )}
                </section>
                <section className="panel recent-panel">
                  <div className="panel-heading">
                    <div>
                      <h2>Recent transactions</h2>
                      <p>Your latest money moves.</p>
                    </div>
                    <button
                      className="text-button"
                      onClick={() => navigate("Transactions")}
                    >
                      View all transactions
                    </button>
                  </div>
                  {transactionTable(recentEntries.slice(0, 5), true)}
                </section>
                <section className="panel upcoming-panel">
                  <div className="panel-heading">
                    <div>
                      <h2>Upcoming payments</h2>
                      <p>A heads-up for what’s next.</p>
                    </div>
                    <button
                      className="icon-button"
                      aria-label="View all payments"
                      onClick={() => navigate("Bills & payments")}
                    >
                      <Ellipsis size={20} />
                    </button>
                  </div>
                  {upcoming.length ? (
                    <div className="upcoming-list">
                      {upcoming.slice(0, 3).map((o) => (
                        <button
                          className="upcoming-item"
                          key={`${o.schedule.id}-${o.date}`}
                          onClick={() => pay(o)}
                        >
                          <span className="payment-icon">
                            {o.schedule.kind === "card" ? (
                              <CreditCard size={19} />
                            ) : (
                              <ReceiptText size={19} />
                            )}
                          </span>
                          <span>
                            <strong>{o.schedule.name}</strong>
                            <small
                              className={o.date < asOf ? "danger-text" : ""}
                            >
                              {o.date < asOf
                                ? "Overdue · "
                                : o.date === asOf
                                  ? "Due today · "
                                  : "Due "}
                              {dateLabel(o.date)}
                            </small>
                          </span>
                          <strong>{money(o.remaining, true)}</strong>
                        </button>
                      ))}
                    </div>
                  ) : (
                    <Empty
                      title="All clear ahead."
                      text="Add a bill or card payment to stay one step ahead."
                    />
                  )}
                  <div className="upcoming-total">
                    <span>Due in the next 60 days</span>
                    <strong>
                      {money(upcoming.reduce((n, o) => n + o.remaining, 0))}
                    </strong>
                  </div>
                  <button
                    className="button secondary wide"
                    onClick={() => navigate("Bills & payments")}
                  >
                    <CalendarDays size={15} />
                    Manage payments
                  </button>
                </section>
              </div>
              <section className="accounts-strip">
                <div>
                  <span className="eyebrow">A PLACE FOR EVERY PESO</span>
                  <h2>Your accounts</h2>
                </div>
                {state.accounts
                  .filter(
                    (a) =>
                      !a.archived &&
                      ["cash", "bank", "credit_card"].includes(a.kind),
                  )
                  .slice(0, 3)
                  .map((a) => (
                    <button
                      key={a.id}
                      onClick={() => {
                        navigate("Transactions");
                        setAccountFilter(a.id);
                      }}
                    >
                      <span className="account-strip-icon">
                        {a.kind === "bank" ? (
                          <Building2 size={21} />
                        ) : a.kind === "credit_card" ? (
                          <CreditCard size={21} />
                        ) : (
                          <Wallet size={21} />
                        )}
                      </span>
                      <span>
                        <small>{a.name}</small>
                        <strong>
                          {money(balances.get(a.id) ?? 0)}
                          {a.kind === "credit_card" && <em> owed</em>}
                        </strong>
                      </span>
                    </button>
                  ))}
                <button
                  className="text-button"
                  onClick={() => navigate("Accounts")}
                >
                  Manage accounts
                </button>
              </section>
              <section className="ledger-snapshot">
                <div className="section-title">
                  <h2>Chart of accounts summary</h2>
                  <button
                    className="text-button"
                    onClick={() => navigate("Chart of accounts")}
                  >
                    View account directory
                  </button>
                </div>
                <div className="chart-summary">
                  {(
                    [
                      "asset",
                      "liability",
                      "equity",
                      "income",
                      "expense",
                    ] as AccountType[]
                  ).map((type) => (
                    <div key={type}>
                      <span>
                        {
                          {
                            asset: "Assets",
                            liability: "Liabilities",
                            equity: "Equity",
                            income: "Income",
                            expense: "Expenses",
                          }[type]
                        }
                      </span>
                      <strong>
                        {money(
                          state.accounts
                            .filter((a) => a.type === type)
                            .reduce((n, a) => n + (balances.get(a.id) ?? 0), 0),
                          true,
                        )}
                      </strong>
                      <small>All time · through today</small>
                    </div>
                  ))}
                </div>
              </section>
            </>
          )}

          {page === "Transactions" && (
            <>
              <div className="mini-stats">
                <span>
                  Money in{" "}
                  <strong className="positive">{money(period.income)}</strong>
                </span>
                <span>
                  Money out <strong>{money(period.expense)}</strong>
                </span>
                <span>
                  Net income{" "}
                  <strong>{money(period.income - period.expense)}</strong>
                </span>
              </div>
              <section className="panel">
                <div className="filter-bar">
                  <div className="filter-search">
                    <Search size={16} />
                    <input
                      aria-label="Filter transactions"
                      placeholder="Search description or payee…"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </div>
                  <select
                    aria-label="Transaction type"
                    value={kindFilter}
                    onChange={(e) => setKindFilter(e.target.value)}
                  >
                    <option value="all">All types</option>
                    {Object.entries(kindLabels).map(([key, value]) => (
                      <option key={key} value={key}>
                        {value}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Filter by account"
                    value={accountFilter}
                    onChange={(e) => setAccountFilter(e.target.value)}
                  >
                    <option value="all">All accounts</option>
                    {state.accounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                  <button className="button secondary" onClick={exportCsv}>
                    <Download size={15} />
                    Export CSV
                  </button>
                </div>
                {transactionTable(
                  displayedEntries.slice(
                    (transactionPage - 1) * 10,
                    transactionPage * 10,
                  ),
                )}
                <div className="table-footer">
                  <span>
                    {displayedEntries.length} transactions · {month}
                  </span>
                  <div>
                    <button
                      className="icon-button"
                      aria-label="Previous page"
                      disabled={transactionPage <= 1}
                      onClick={() => setTransactionPage((p) => p - 1)}
                    >
                      <ChevronLeft size={17} />
                    </button>
                    <span>
                      Page {transactionPage} of{" "}
                      {Math.max(1, Math.ceil(displayedEntries.length / 10))}
                    </span>
                    <button
                      className="icon-button"
                      aria-label="Next page"
                      disabled={transactionPage * 10 >= displayedEntries.length}
                      onClick={() => setTransactionPage((p) => p + 1)}
                    >
                      <ChevronRight size={17} />
                    </button>
                  </div>
                </div>
              </section>
            </>
          )}

          {page === "Accounts" && (
            <>
              <BalanceCheck state={state} />
              <div className="stats-grid three">
                <Stat
                  title="Cash on hand"
                  value={money(totals.cash)}
                  icon={Wallet}
                  subtitle="Across active cash accounts"
                />
                <Stat
                  title="In the bank"
                  value={money(totals.bank)}
                  icon={Building2}
                  subtitle="Across active bank accounts"
                />
                <Stat
                  title="Credit card balance"
                  value={money(totals.cards)}
                  icon={CreditCard}
                  subtitle="Outstanding card liabilities"
                />
              </div>
              <div className="section-title">
                <h2>Your wallets & cards</h2>
                <label className="checkbox-field">
                  <input
                    type="checkbox"
                    checked={showArchived}
                    onChange={(e) => setShowArchived(e.target.checked)}
                  />
                  Show archived
                </label>
              </div>
              <div className="wallet-grid">
                {state.accounts
                  .filter(
                    (a) =>
                      ["cash", "bank", "credit_card"].includes(a.kind) &&
                      (showArchived || !a.archived),
                  )
                  .map((a) => {
                    const Icon =
                      a.kind === "cash"
                        ? Wallet
                        : a.kind === "bank"
                          ? Building2
                          : CreditCard;
                    return (
                      <section
                        key={a.id}
                        className={`wallet-card ${a.kind === "bank" ? "dark" : ""}`}
                      >
                        <div>
                          <span className="wallet-icon">
                            <Icon size={22} />
                          </span>
                          <button
                            className="icon-button"
                            aria-label={`Edit ${a.name}`}
                            onClick={() =>
                              setForm({ type: "account", account: a })
                            }
                          >
                            <Pencil size={17} />
                          </button>
                        </div>
                        <span className="wallet-type">
                          {a.kind.replaceAll("_", " ")}
                          {a.archived ? " · archived" : ""}
                        </span>
                        <h3>{a.name}</h3>
                        <strong>{money(balances.get(a.id) ?? 0)}</strong>
                        <footer>
                          <span>
                            {a.kind === "credit_card"
                              ? "Outstanding balance"
                              : "Available balance"}
                          </span>
                          <button
                            onClick={() => {
                              navigate("Transactions");
                              setAccountFilter(a.id);
                            }}
                          >
                            View activity
                          </button>
                        </footer>
                      </section>
                    );
                  })}
                <button
                  className="add-wallet"
                  onClick={() => setForm({ type: "account" })}
                >
                  <span>
                    <Plus size={24} />
                  </span>
                  <strong>Add an account</strong>
                  <small>Cash, bank, or credit card</small>
                </button>
              </div>
              <div className="info-note">
                <ShieldCheck size={20} />
                <span>
                  Balances are calculated from your ledger. Add an opening
                  balance through Transactions to record money you already had.
                  Archived funds remain in net worth; use Show archived to
                  review them.
                </span>
              </div>
            </>
          )}

          {page === "Bills & payments" && (
            <>
              <div className="mini-stats month-payment-totals">
                <span>
                  Scheduled this month
                  <strong>{money(coverage.scheduled)}</strong>
                </span>
                <span>
                  Paid toward these bills
                  <strong className="positive">{money(coverage.paid)}</strong>
                </span>
                <span>
                  Active schedules
                  <strong>
                    {
                      state.schedules.filter(
                        (s) => !s.archived && s.kind !== "income",
                      ).length
                    }
                  </strong>
                </span>
              </div>
              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>Monthly payment calendar</h2>
                    <p>
                      Bills and card statements due in the selected month.
                      Record payments after you’ve made them.
                    </p>
                  </div>
                  <div className="segmented">
                    {["unpaid", "paid", "all"].map((f) => (
                      <button
                        key={f}
                        className={paymentFilter === f ? "active" : ""}
                        onClick={() => setPaymentFilter(f)}
                      >
                        {f === "unpaid"
                          ? "To pay"
                          : f === "paid"
                            ? "Paid"
                            : "All"}
                      </button>
                    ))}
                  </div>
                </div>
                {monthlyOccurrences.filter(
                  (o) =>
                    paymentFilter === "all" ||
                    (paymentFilter === "paid"
                      ? o.remaining === 0
                      : o.remaining > 0 && !o.schedule.archived),
                ).length ? (
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Payment</th>
                          <th>Due date</th>
                          <th>Status</th>
                          <th className="align-right">Remaining</th>
                          <th className="align-right">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {monthlyOccurrences
                          .filter(
                            (o) =>
                              paymentFilter === "all" ||
                              (paymentFilter === "paid"
                                ? o.remaining === 0
                                : o.remaining > 0 && !o.schedule.archived),
                          )
                          .map((o) => (
                            <tr key={`${o.schedule.id}-${o.date}`}>
                              <td>
                                <div className="transaction-name">
                                  <span className="transaction-icon">
                                    {o.schedule.kind === "card" ? (
                                      <CreditCard size={18} />
                                    ) : (
                                      <ReceiptText size={18} />
                                    )}
                                  </span>
                                  <span>
                                    <strong>{o.schedule.name}</strong>
                                    <small>
                                      {o.schedule.frequency === "once"
                                        ? "One-time payment"
                                        : `${o.schedule.frequency} payment`}
                                      {o.paid > 0
                                        ? ` · ${money(o.paid)} paid`
                                        : ""}
                                    </small>
                                  </span>
                                </div>
                              </td>
                              <td>{dateLabel(o.date, true)}</td>
                              <td>
                                <Badge
                                  tone={
                                    o.status === "paid"
                                      ? "green"
                                      : o.status === "overdue"
                                        ? "red"
                                        : o.status === "partial"
                                          ? "amber"
                                          : "neutral"
                                  }
                                >
                                  {o.status === "partial"
                                    ? "Partially paid"
                                    : o.schedule.archived && o.remaining > 0
                                      ? "archived"
                                      : o.status}
                                </Badge>
                              </td>
                              <td className="align-right amount">
                                {money(o.remaining)}
                              </td>
                              <td className="align-right">
                                {o.remaining > 0 && !o.schedule.archived ? (
                                  <button
                                    className="button secondary small"
                                    onClick={() => pay(o)}
                                  >
                                    Record payment
                                  </button>
                                ) : o.schedule.archived && o.remaining > 0 ? (
                                  <Badge>Archived</Badge>
                                ) : (
                                  <Check
                                    size={17}
                                    className="positive inline-icon"
                                  />
                                )}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Empty
                    title={
                      paymentFilter === "paid"
                        ? "No paid items yet."
                        : "Nothing due in this month."
                    }
                    text="Schedule a bill or credit card payment to keep track of what’s due."
                  />
                )}
              </section>
              <section className="panel schedule-panel">
                <div className="panel-heading">
                  <div>
                    <h2>Payment schedules</h2>
                    <p>
                      All schedules: recurring bills and manually entered card
                      statements.
                    </p>
                  </div>
                </div>
                {state.schedules.some((s) => s.kind !== "income") ? (
                  state.schedules
                    .filter((s) => s.kind !== "income")
                    .map((s) => (
                      <div className="schedule-row" key={s.id}>
                        <span className="payment-icon">
                          {s.kind === "card" ? (
                            <CreditCard size={18} />
                          ) : (
                            <CalendarDays size={18} />
                          )}
                        </span>
                        <div>
                          <strong>{s.name}</strong>
                          <small>
                            {s.frequency} · from {dateLabel(s.startDate, true)}
                            {s.endDate
                              ? ` until ${dateLabel(s.endDate, true)}`
                              : ""}
                          </small>
                        </div>
                        <Badge>{s.archived ? "Archived" : "Active"}</Badge>
                        <strong className="amount">{money(s.amount)}</strong>
                        <button
                          className="icon-button"
                          aria-label={`Edit ${s.name}`}
                          onClick={() =>
                            setForm({ type: "schedule", schedule: s })
                          }
                        >
                          <Pencil size={16} />
                        </button>
                      </div>
                    ))
                ) : (
                  <Empty
                    title="One less thing to remember."
                    text="Your schedules will live here."
                  />
                )}
              </section>
            </>
          )}

          {page === "Projections" && (
            <Projections state={state} openForm={setForm} />
          )}

          {page === "Owings" && (
            <>
              <div className="stats-grid three">
                <Stat
                  title="Owed to you"
                  value={money(totals.receivable)}
                  icon={ArrowDownLeft}
                  subtitle="Outstanding receivables"
                  tone="green"
                />
                <Stat
                  title="You owe"
                  value={money(totals.payable)}
                  icon={ArrowUpRight}
                  subtitle="Outstanding personal debts"
                />
                <Stat
                  title="Net position"
                  value={money(totals.receivable - totals.payable)}
                  icon={Users}
                  subtitle="Receivables less personal debts"
                />
              </div>
              <section className="panel">
                <div className="panel-heading">
                  <div>
                    <h2>A clear account, with everyone.</h2>
                    <p>
                      Partial repayments are welcome. We’ll keep the balance.
                    </p>
                  </div>
                </div>
                {state.debts.length ? (
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Person</th>
                          <th>Direction</th>
                          <th>Due date</th>
                          <th className="align-right">Outstanding</th>
                          <th className="align-right">Action</th>
                        </tr>
                      </thead>
                      <tbody>
                        {state.debts.map((d) => {
                          const status = owingStatus.get(d.id)!;
                          const remaining = status.remaining;
                          const planned = status.start > asOf;
                          return (
                            <tr key={d.id}>
                              <td>
                                <div className="transaction-name">
                                  <span className="person-avatar">
                                    {d.person
                                      .split(" ")
                                      .map((p) => p[0])
                                      .slice(0, 2)
                                      .join("")}
                                  </span>
                                  <span>
                                    <strong>{d.person}</strong>
                                    <small>
                                      {planned
                                        ? `Planned for ${dateLabel(status.start, true)}`
                                        : d.notes || "Personal owing"}
                                    </small>
                                  </span>
                                </div>
                              </td>
                              <td>
                                <Badge
                                  tone={
                                    d.direction === "receivable"
                                      ? "green"
                                      : "neutral"
                                  }
                                >
                                  {d.direction === "receivable"
                                    ? "Owes you"
                                    : "You owe"}
                                </Badge>
                              </td>
                              <td>
                                {d.dueDate ? (
                                  <span
                                    className={
                                      d.dueDate < asOf && remaining
                                        ? "danger-text"
                                        : ""
                                    }
                                  >
                                    {dateLabel(d.dueDate, true)}
                                  </span>
                                ) : (
                                  <span className="muted">No due date</span>
                                )}
                              </td>
                              <td className="align-right amount">
                                {money(remaining)}
                              </td>
                              <td className="align-right">
                                <div className="owing-actions">
                                  <button
                                    className="button secondary small"
                                    aria-label={`Edit owing for ${d.person}`}
                                    onClick={() =>
                                      setForm({ type: "debt", debt: d })
                                    }
                                  >
                                    <Pencil size={14} />
                                    Edit
                                  </button>
                                  {planned ? (
                                    <Badge>Planned</Badge>
                                  ) : remaining > 0 ? (
                                    <button
                                      className="button secondary small"
                                      onClick={() =>
                                        setForm({ type: "repay", debt: d })
                                      }
                                    >
                                      Record repayment
                                    </button>
                                  ) : (
                                    <Badge tone="green">Settled</Badge>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Empty
                    title="Everyone’s square."
                    text="Add money you’ve lent, borrowed, or already owe."
                  />
                )}
              </section>
            </>
          )}

          {page === "Chart of accounts" && (
            <>
              <TrialBalance health={health} />
              <div className="chart-summary">
                {(
                  [
                    "asset",
                    "liability",
                    "equity",
                    "income",
                    "expense",
                  ] as AccountType[]
                ).map((type) => (
                  <div key={type}>
                    <span>
                      {
                        {
                          asset: "Assets",
                          liability: "Liabilities",
                          equity: "Equity",
                          income: "Income",
                          expense: "Expenses",
                        }[type]
                      }
                    </span>
                    <strong>
                      {money(
                        state.accounts
                          .filter((a) => a.type === type)
                          .reduce((n, a) => n + (balances.get(a.id) ?? 0), 0),
                        true,
                      )}
                    </strong>
                    <small>
                      {
                        state.accounts.filter(
                          (a) => a.type === type && !a.archived,
                        ).length
                      }{" "}
                      active accounts · all time
                    </small>
                  </div>
                ))}
              </div>
              <section className="panel">
                <div className="filter-bar">
                  <h2>Account directory</h2>
                  <select
                    aria-label="Filter account type"
                    value={accountTypeFilter}
                    onChange={(e) => setAccountTypeFilter(e.target.value)}
                  >
                    <option value="all">All account types</option>
                    {["asset", "liability", "equity", "income", "expense"].map(
                      (t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ),
                    )}
                  </select>
                  <label className="checkbox-field">
                    <input
                      type="checkbox"
                      checked={showArchived}
                      onChange={(e) => setShowArchived(e.target.checked)}
                    />
                    Show archived
                  </label>
                </div>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Code</th>
                        <th>Account name</th>
                        <th>Type</th>
                        <th>Category</th>
                        <th className="align-right">Balance</th>
                        <th>Status</th>
                        <th>
                          <span className="sr-only">Edit</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {state.accounts
                        .filter(
                          (a) =>
                            (accountTypeFilter === "all" ||
                              a.type === accountTypeFilter) &&
                            (showArchived || !a.archived),
                        )
                        .sort((a, b) => a.code.localeCompare(b.code))
                        .map((a) => (
                          <tr key={a.id}>
                            <td className="account-code">{a.code}</td>
                            <td>
                              <strong>{a.name}</strong>
                            </td>
                            <td>
                              <Badge>{a.type}</Badge>
                            </td>
                            <td className="muted capitalize">
                              {a.kind.replaceAll("_", " ")}
                            </td>
                            <td className="align-right amount">
                              {money(balances.get(a.id) ?? 0)}
                            </td>
                            <td>
                              <span
                                className={`account-status ${a.archived ? "archived" : ""}`}
                              >
                                {a.archived ? "Archived" : "Active"}
                              </span>
                            </td>
                            <td>
                              <button
                                className="icon-button"
                                aria-label={`Edit ${a.name}`}
                                onClick={() =>
                                  setForm({ type: "account", account: a })
                                }
                              >
                                <Pencil size={16} />
                              </button>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </section>
              <div className="info-note">
                <ListTree size={20} />
                <span>
                  Assets and expenses normally carry debit balances;
                  liabilities, equity, and income carry credit balances. Every
                  transaction keeps the ledger balanced.
                </span>
              </div>
            </>
          )}
          <footer className="app-footer">
            <span>Considered finances. Clearer days.</span>
            <span>
              <ShieldCheck size={13} />
              {mode === "demo"
                ? "Separate demo workspace"
                : "Records stay in this browser"}
              <span className="footer-divider">·</span>Philippine peso (PHP)
            </span>
          </footer>
        </main>
      </div>
      {backupsOpen && (
        <BackupDialog
          state={state}
          close={closeBackups}
          restore={restoreBackup}
        />
      )}
      {form && (
        <Modal
          title={formTitle(form)}
          subtitle={
            form.type === "transfer"
              ? "Same money. A different place."
              : "A little detail keeps the bigger picture clear."
          }
          close={closeForm}
          busy={busy}
        >
          <FinanceForm
            spec={form}
            state={state}
            submit={submit}
            close={closeForm}
            busy={busy}
          />
        </Modal>
      )}
      {deleteEntry && (
        <Modal
          title="Delete this transaction?"
          subtitle="This removes the entry and updates all affected balances."
          close={closeDelete}
          busy={busy}
        >
          <div className="delete-content">
            <div className="form-summary">
              <span>{deleteEntry.description}</span>
              <strong>{money(deleteEntry.amount)}</strong>
            </div>
            {(deleteEntry.scheduleId || deleteEntry.debtId) && (
              <p className="form-hint">
                Any linked payment or owing balance will be recalculated. To
                correct a payment, delete it and record it again.
              </p>
            )}
            <div className="modal-actions">
              <button
                className="button secondary"
                disabled={busy}
                onClick={closeDelete}
              >
                Keep transaction
              </button>
              <button
                className="button danger"
                disabled={busy}
                onClick={async () => {
                  try {
                    await submit({ type: "entry.delete", id: deleteEntry.id });
                  } catch (e) {
                    setToast(
                      e instanceof Error ? e.message : "Could not delete.",
                    );
                  }
                }}
              >
                {busy ? "Deleting…" : "Delete transaction"}
              </button>
            </div>
          </div>
        </Modal>
      )}
      {help && (
        <Modal title="A clearer picture with Slate." close={closeHelp}>
          <div className="help-content">
            <p>
              Start by naming your cash, bank, and card accounts. Add an opening
              balance for money you already have or debt already on your card.
            </p>
            <h3>Follow the money</h3>
            <p>
              Income adds to your cash or bank. Expenses reduce cash or increase
              card debt. Transfers move money between your accounts without
              changing your income.
            </p>
            <h3>Stay one step ahead</h3>
            <p>
              Schedule bills and manually enter card statements. Due items are
              reminders; record a payment once you’ve actually paid. Card
              repayments reduce debt without counting the same expense twice.
            </p>
            <h3>Plan further ahead</h3>
            <p>
              Open Projections to plan one-time or recurring income and bills up
              to five years ahead. Review the running balance and funding gaps
              before payday. Expected income changes actual balances only after
              you record a receipt. The Overview payment check uses current
              money only.
            </p>
            <h3>Keep things square</h3>
            <p>
              Owings tracks money lent and borrowed, including partial
              repayments. Existing owings use opening equity, so no cash
              movement is invented.
            </p>
            <h3>Check the balances</h3>
            <p>
              Overview checks that debit and credit balances match. Open
              Accounts to compare the tracker with counted cash or a bank/card
              closing statement for the same date. A difference needs
              investigation; the comparison does not invent an adjustment. Chart
              of accounts includes a full trial balance. Archived cash stays in
              net worth, but is excluded from available funds and payment
              coverage.
            </p>
            <h3>A few useful details</h3>
            <p>
              Dashboard balances are current. Monthly charts show activity for
              your selected month. All amounts are in PHP and dates use
              Asia/Manila.
            </p>
            {mode === "local" && (
              <div className="notice">
                Your records stay in this browser on this website. Use the same
                website address and browser to reopen them. Clearing site data
                or using a different browser starts a separate tracker. Download
                full backups regularly, and restore them to move your records to
                another device.
                <button
                  className="button secondary wide reset-demo"
                  onClick={() => {
                    setHelp(false);
                    setBackupsOpen(true);
                  }}
                >
                  Open backups & restore
                </button>
              </div>
            )}
            {mode === "demo" && (
              <div className="notice">
                This demo is separate from real accounts. It’s saved only in
                this tab’s session storage.
                <button
                  className="button secondary wide reset-demo"
                  onClick={() => {
                    setState(demoState());
                    setHelp(false);
                    setPage("Overview");
                    setQuery("");
                    setAccountFilter("all");
                    setKindFilter("all");
                    setMonth(asOf.slice(0, 7));
                    setToast("Demo reset to the sample workspace.");
                  }}
                >
                  Reset demo workspace
                </button>
              </div>
            )}
            <button className="button primary wide" onClick={closeHelp}>
              Got it
            </button>
          </div>
        </Modal>
      )}
      {toast && (
        <div className="toast" role="status">
          <Check size={17} />
          <span>{toast}</span>
          <button
            aria-label="Dismiss notification"
            onClick={() => setToast("")}
          >
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}

function Stat({
  title,
  value,
  icon: Icon,
  subtitle,
  featured = false,
  tone,
}: {
  title: string;
  value: string;
  icon: LucideIcon;
  subtitle: string;
  featured?: boolean;
  tone?: string;
}) {
  return (
    <section className={`stat-card ${featured ? "featured" : ""}`}>
      <div className="stat-top">
        <span>{title}</span>
        <span className="stat-icon">
          <Icon size={17} strokeWidth={1.6} />
        </span>
      </div>
      <strong className="stat-value">{value}</strong>
      <div className="stat-bottom">
        <span className={tone === "green" ? "positive" : ""}>
          {featured && <span className="balance-dot" />}
          {subtitle}
        </span>
      </div>
    </section>
  );
}
