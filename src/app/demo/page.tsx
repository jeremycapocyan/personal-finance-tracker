import FinanceApp from "@/components/finance-app";
import { demoState } from "@/lib/demo";
export const dynamic = "force-dynamic";
export default function Demo() {
  return (
    <FinanceApp
      initialState={demoState()}
      initialVersion={0}
      email="alex@example.com"
      mode="demo"
    />
  );
}
