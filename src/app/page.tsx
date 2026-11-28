import { redirect } from "next/navigation";
import FinanceApp from "@/components/finance-app";
import { configured, createClient } from "@/lib/supabase/server";
import { initializeWorkspace } from "./actions";
export const dynamic = "force-dynamic";
export default async function Home() {
  if (!configured()) redirect("/demo");
  const db = await createClient();
  const {
    data: { user },
  } = await db.auth.getUser();
  if (!user) redirect("/login");
  try {
    const workspace = await initializeWorkspace();
    return (
      <FinanceApp
        initialState={workspace.state!}
        initialVersion={workspace.version}
        email={workspace.email}
        mode="live"
      />
    );
  } catch {
    return (
      <main className="setup-page">
        <div className="setup-card">
          <span className="eyebrow">CONNECTION NEEDED</span>
          <h1>Your workspace is almost ready.</h1>
          <p>
            We couldn’t load your database. Check your Supabase connection and
            apply the migration in the project’s setup guide.
          </p>
          <a className="button primary" href="/">
            Try again
          </a>
          <a className="button secondary" href="/demo">
            Explore the demo
          </a>
        </div>
      </main>
    );
  }
}
