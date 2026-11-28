"use client";
import { useState } from "react";
import { Download, FileJson, Upload } from "lucide-react";
import { downloadBackup, parseBackup, type Backup } from "@/lib/backups";
import type { FinanceState } from "@/lib/types";
import { Modal } from "./ui";
export default function BackupDialog({
  state,
  close,
  restore,
}: {
  state: FinanceState;
  close: () => void;
  restore: (state: FinanceState) => Promise<void>;
}) {
  const [preview, setPreview] = useState<Backup | null>(null),
    [filename, setFilename] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  async function chooseFile(file: File | undefined) {
    setError("");
    setPreview(null);
    setMessage("");
    if (!file) return;
    setBusy(true);
    try {
      if (file.size > 50 * 1024 * 1024)
        throw new Error("Choose a backup smaller than 50 MB.");
      setPreview(parseBackup(await file.text()));
      setFilename(file.name);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read this backup.");
    } finally {
      setBusy(false);
    }
  }
  function exportFile() {
    try {
      downloadBackup(state);
      setMessage("Backup download started. Keep the file somewhere safe.");
      setError("");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not export this backup.",
      );
    }
  }
  return (
    <Modal
      title="Your records. Your backup."
      subtitle="Move your tracker between browsers, or keep a copy for later."
      close={close}
      busy={busy}
    >
      <div className="backup-content">
        <div className="notice">
          Your records are saved in this browser on this website. Clearing site
          data removes them. Download a backup regularly; files are not uploaded
          to a server.
        </div>
        <section className="backup-section">
          <span className="backup-section-icon">
            <Download size={21} />
          </span>
          <div>
            <h3>Download a full backup</h3>
            <p>Includes accounts, transactions, bills, and owings.</p>
          </div>
          <button
            className="button secondary wide"
            onClick={exportFile}
            disabled={busy}
          >
            <Download size={16} />
            Download backup
          </button>
        </section>
        <section className="backup-section">
          <span className="backup-section-icon">
            <Upload size={21} />
          </span>
          <div>
            <h3>Restore from a backup</h3>
            <p>Choose a Slate JSON backup to review before restoring.</p>
          </div>
          <label className="backup-file-label">
            Choose backup file
            <input
              type="file"
              accept="application/json,.json"
              aria-label="Choose backup file"
              disabled={busy}
              onChange={(e) => {
                void chooseFile(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
          </label>
        </section>
        {preview && (
          <div className="backup-preview">
            <div>
              <FileJson size={20} />
              <strong>{filename}</strong>
            </div>
            <p>
              Exported{" "}
              {new Date(preview.exportedAt).toLocaleString("en-PH", {
                timeZone: "Asia/Manila",
              })}
            </p>
            <dl>
              <div>
                <dt>Accounts</dt>
                <dd>{preview.state.accounts.length}</dd>
              </div>
              <div>
                <dt>Transactions</dt>
                <dd>{preview.state.entries.length}</dd>
              </div>
              <div>
                <dt>Owings</dt>
                <dd>{preview.state.debts.length}</dd>
              </div>
              <div>
                <dt>Schedules</dt>
                <dd>{preview.state.schedules.length}</dd>
              </div>
            </dl>
            <p className="restore-warning">
              Restoring replaces the records in this browser. Download your
              current backup first if you want to keep them.
            </p>
            <button
              className="button primary wide"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  await restore(preview.state);
                } catch (e) {
                  setError(
                    e instanceof Error
                      ? e.message
                      : "Could not restore. Your existing records have not been replaced.",
                  );
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "Restoring…" : "Replace my tracker with this backup"}
            </button>
          </div>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {message && (
          <p className="form-success" role="status">
            {message}
          </p>
        )}
        <div className="modal-actions">
          <button className="button secondary" disabled={busy} onClick={close}>
            Done
          </button>
        </div>
      </div>
    </Modal>
  );
}
