"use server";
import { z } from "zod";
import { applyCommand, emptyState } from "@/lib/finance";
import { createClient } from "@/lib/supabase/server";
import type { Command, FinanceState } from "@/lib/types";

export async function readWorkspace() {
  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) throw new Error("Your session expired. Please sign in again.");
  const { data, error } = await db.rpc("read_workspace");
  if (error)
    throw new Error(
      "Could not load your tracker. Check the database migration and connection.",
    );
  return {
    state: data.state as FinanceState | null,
    version: Number(data.version),
    email: user.email ?? "",
  };
}

export async function initializeWorkspace() {
  const current = await readWorkspace();
  if (current.state) return current;
  const state = emptyState();
  const db = await createClient();
  const { error } = await db.rpc("commit_workspace", {
    p_expected_version: 0,
    p_state: state,
    p_mutation_id: crypto.randomUUID(),
  });
  if (error && !error.message.includes("changed"))
    throw new Error(
      "Could not initialize the tracker. Apply the Supabase migration first.",
    );
  return readWorkspace();
}

export async function executeCommand(
  raw: Command,
  expectedVersion: number,
  mutationId: string,
) {
  try {
    z.uuid().parse(mutationId);
    z.number().int().nonnegative().parse(expectedVersion);
    const current = await readWorkspace();
    if (!current.state || current.version !== expectedVersion)
      return {
        ok: false as const,
        error:
          "Your tracker changed in another tab. Latest data has been loaded; please try again.",
        refresh: true,
      };
    const state = applyCommand(current.state, raw);
    const db = await createClient();
    const { error } = await db.rpc("commit_workspace", {
      p_expected_version: expectedVersion,
      p_state: state,
      p_mutation_id: mutationId,
    });
    if (error)
      return {
        ok: false as const,
        error: error.message.includes("changed")
          ? "Your tracker changed in another tab. Please try again."
          : "Could not save. Reload to check whether the transaction was recorded before trying again.",
        refresh: true,
      };
    return { ok: true as const, state, version: expectedVersion + 1 };
  } catch (error) {
    return {
      ok: false as const,
      error:
        error instanceof z.ZodError
          ? (error.issues[0]?.message ?? "Check the form fields.")
          : error instanceof Error
            ? error.message
            : "Something went wrong.",
      refresh: false,
    };
  }
}
