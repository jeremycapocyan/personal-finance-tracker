import AuthForm from "@/components/auth-form";
import { configured } from "@/lib/supabase/server";
export const dynamic = "force-dynamic";
export default function ResetPassword() {
  return <AuthForm configured={configured()} reset />;
}
