import { applyCommand } from "./finance";
import { validateState } from "./backups";
import type { Command, FinanceState } from "./types";
export type StoredWorkspace = {
  formatVersion: 1;
  revision: number;
  updatedAt: string;
  state: FinanceState;
};
export const STORE_NAME = "slate-finance-browser-v1";
export const CHANGE_CHANNEL = "slate-finance-changes-v1";
export class WorkspaceConflict extends Error {
  constructor() {
    super(
      "Your tracker changed in another tab. The latest records have been loaded. Please review and try again.",
    );
  }
}
export class LocalWorkspaceStore {
  private connection: Promise<IDBDatabase> | null = null;
  constructor(
    private factory: IDBFactory,
    private databaseName = STORE_NAME,
  ) {}
  private open() {
    if (!this.connection)
      this.connection = new Promise<IDBDatabase>((resolve, reject) => {
        const request = this.factory.open(this.databaseName, 1);
        request.onupgradeneeded = () =>
          request.result.createObjectStore("workspaces");
        request.onsuccess = () => {
          request.result.onversionchange = () => {
            request.result.close();
            this.connection = null;
          };
          resolve(request.result);
        };
        request.onerror = () => {
          this.connection = null;
          reject(
            new Error(
              "Browser storage could not be opened. Allow site storage in your browser and try again.",
            ),
          );
        };
        request.onblocked = () => {
          this.connection = null;
          reject(
            new Error(
              "Close other Slate tabs, then try opening your tracker again.",
            ),
          );
        };
      });
    return this.connection;
  }
  private async change(
    update: (current: StoredWorkspace | undefined) => StoredWorkspace,
  ) {
    const db = await this.open();
    return new Promise<StoredWorkspace>((resolve, reject) => {
      const tx = db.transaction("workspaces", "readwrite"),
        store = tx.objectStore("workspaces");
      let result: StoredWorkspace, failure: unknown;
      const request = store.get("personal");
      request.onsuccess = () => {
        try {
          const raw = request.result;
          let current: StoredWorkspace | undefined;
          if (raw !== undefined) {
            if (
              raw?.formatVersion !== 1 ||
              !Number.isSafeInteger(raw?.revision) ||
              raw.revision < 0 ||
              typeof raw.updatedAt !== "string"
            )
              throw new Error(
                "The saved tracker format is invalid. Nothing has been overwritten.",
              );
            current = { ...raw, state: validateState(raw.state) };
          }
          result = update(current);
          if (result !== current) store.put(result, "personal");
        } catch (error) {
          failure = error;
          tx.abort();
        }
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () =>
        reject(
          failure ??
            new Error(
              "Your changes were not saved. Browser storage may be full or unavailable. Export a backup before clearing any site data.",
            ),
        );
      tx.onerror = () => {
        /* onabort reports the failed transaction. */
      };
    });
  }
  load(initialState: FinanceState) {
    return this.change(
      (current) =>
        current ?? {
          formatVersion: 1,
          revision: 0,
          updatedAt: new Date().toISOString(),
          state: validateState(initialState),
        },
    );
  }
  commit(expectedRevision: number, command: Command) {
    return this.change((current) => {
      if (!current || current.revision !== expectedRevision)
        throw new WorkspaceConflict();
      return {
        ...current,
        revision: current.revision + 1,
        updatedAt: new Date().toISOString(),
        state: validateState(applyCommand(current.state, command)),
      };
    });
  }
  async restore(expectedRevision: number, replacement: FinanceState) {
    const state = validateState(replacement);
    return this.change((current) => {
      if (!current || current.revision !== expectedRevision)
        throw new WorkspaceConflict();
      return {
        formatVersion: 1,
        revision: current.revision + 1,
        updatedAt: new Date().toISOString(),
        state,
      };
    });
  }
  async close() {
    if (this.connection) (await this.connection).close();
    this.connection = null;
  }
}
