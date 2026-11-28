import FinanceApp from "@/components/finance-app";
import { emptyState } from "@/lib/finance";
export const dynamic = "force-dynamic";
export default function Home() {
  return <FinanceApp initialState={emptyState()} mode="local" />;
}
