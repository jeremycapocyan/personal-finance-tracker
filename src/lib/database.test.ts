import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyCommand, emptyState, today, uid } from "./finance";

const alice = "11111111-1111-4111-8111-111111111111",
  bob = "22222222-2222-4222-8222-222222222222";
let db: PGlite;
async function asUser(id: string) {
  await db.exec(
    `reset role; set role authenticated; set request.jwt.claim.sub = '${id}';`,
  );
}
async function snapshot() {
  const result = await db.query<{
    data: { version: number; state: ReturnType<typeof emptyState> | null };
  }>("select public.read_workspace() as data");
  return result.rows[0].data;
}
async function commit(
  state: ReturnType<typeof emptyState>,
  version: number,
  mutation = uid(),
) {
  return db.query("select public.commit_workspace($1,$2::jsonb,$3::uuid)", [
    version,
    JSON.stringify(state),
    mutation,
  ]);
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema auth;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    grant usage on schema auth to authenticated,anon; grant execute on function auth.uid() to authenticated,anon;
    insert into auth.users values('${alice}'),('${bob}');`);
  await db.exec(
    await readFile(
      new URL("../../supabase/migrations/001_finance.sql", import.meta.url),
      "utf8",
    ),
  );
}, 30000);
afterAll(async () => {
  await db?.close();
});

describe.sequential("PostgreSQL migration and authorization", () => {
  it("starts an empty private workspace and round-trips balanced entries", async () => {
    await asUser(alice);
    expect(await snapshot()).toEqual({ version: 0, state: null });
    let state = emptyState();
    const id = (code: string) =>
      state.accounts.find((a) => a.code === code)!.id;
    state = applyCommand(state, {
      type: "entry.save",
      entry: {
        kind: "income",
        amount: 12345,
        date: today(),
        description: "Salary",
        payee: "",
        accountId: id("1010"),
        offsetAccountId: id("4000"),
      },
    });
    await commit(state, 0);
    const loaded = await snapshot();
    expect(loaded.version).toBe(1);
    expect(loaded.state?.entries[0].amount).toBe(12345);
    expect(loaded.state?.entries[0].lines).toHaveLength(2);
  });
  it("isolates one user’s accounts and ledger from another user", async () => {
    await asUser(bob);
    expect(await snapshot()).toEqual({ version: 0, state: null });
    expect((await db.query("select * from public.entries")).rows).toHaveLength(
      0,
    );
    expect((await db.query("select * from public.accounts")).rows).toHaveLength(
      0,
    );
    await commit(emptyState(), 0);
    expect((await snapshot()).version).toBe(1);
    await asUser(alice);
    expect((await snapshot()).state?.entries).toHaveLength(1);
  });
  it("rejects direct table writes, preventing ledger bypasses", async () => {
    await expect(db.exec("delete from public.entries")).rejects.toThrow(
      "permission denied",
    );
  });
  it("makes duplicate mutation IDs idempotent", async () => {
    const before = await snapshot(),
      mutation = uid();
    await commit(before.state!, before.version, mutation);
    await commit(before.state!, before.version, mutation);
    expect((await snapshot()).version).toBe(before.version + 1);
  });
  it("rejects stale versions without overwriting another change", async () => {
    const before = await snapshot();
    await expect(commit(before.state!, before.version - 1)).rejects.toThrow(
      "changed",
    );
    expect((await snapshot()).version).toBe(before.version);
  });
  it("rolls back the entire mutation when a journal is unbalanced", async () => {
    const before = await snapshot(),
      invalid = structuredClone(before.state!);
    invalid.entries[0].lines[0].debit += 1;
    await expect(commit(invalid, before.version)).rejects.toThrow("balanced");
    expect(await snapshot()).toEqual(before);
  });
  it("rejects cross-user account references atomically", async () => {
    await asUser(bob);
    const foreignId = (await snapshot()).state!.accounts[0].id;
    await asUser(alice);
    const before = await snapshot(),
      invalid = structuredClone(before.state!);
    invalid.entries[0].accountId = foreignId;
    await expect(commit(invalid, before.version)).rejects.toThrow(
      "foreign key",
    );
    expect(await snapshot()).toEqual(before);
  });
  it("does not allow anonymous reads or writes", async () => {
    await db.exec("reset role; set role anon; set request.jwt.claim.sub = '';");
    await expect(snapshot()).rejects.toThrow("permission denied");
    await expect(commit(emptyState(), 0)).rejects.toThrow("permission denied");
  });
});
