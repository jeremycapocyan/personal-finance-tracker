"use client";
import { useEffect, useState } from "react";
import { Layers, ArrowUpRight, LockKeyhole } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
export default function AuthForm({
  configured,
  reset = false,
}: {
  configured: boolean;
  reset?: boolean;
}) {
  const [mode, setMode] = useState<"login" | "signup" | "forgot">("login"),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("error"))
      setError("This link has expired. Request a new email and try again.");
  }, []);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!configured || busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    const form = new FormData(event.currentTarget),
      db = createClient(),
      email = String(form.get("email") ?? ""),
      password = String(form.get("password") ?? "");
    try {
      const origin = window.location.origin;
      if (reset) {
        const { error } = await db.auth.updateUser({ password });
        if (error) throw error;
        window.location.assign("/");
      } else if (mode === "login") {
        const { error } = await db.auth.signInWithPassword({ email, password });
        if (error) throw error;
        window.location.assign("/");
      } else if (mode === "signup") {
        const { data, error } = await db.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${origin}/auth/confirm` },
        });
        if (error) throw error;
        if (data.session) window.location.assign("/");
        else
          setMessage(
            "Check your email to confirm your account, then sign in here.",
          );
      } else {
        const { error } = await db.auth.resetPasswordForEmail(email, {
          redirectTo: `${origin}/auth/confirm?next=/reset-password`,
        });
        if (error) throw error;
        setMessage(
          "If an account exists for this email, you’ll receive a password reset link.",
        );
      }
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not complete this request.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="auth-layout">
      <section className="auth-brand">
        <a href="/" className="brand">
          <span className="brand-icon">
            <Layers size={23} />
          </span>
          slate<span className="brand-dot">.</span>
        </a>
        <div>
          <span className="eyebrow">A LITTLE CLARITY GOES A LONG WAY</span>
          <h1>
            Your money.
            <br />
            Your direction.
          </h1>
          <p>
            One considered space for everything you earn, spend, save, and owe.
          </p>
          <div className="auth-art">
            <span>FINANCIAL PEACE OF MIND</span>
            <div className="art-bars">
              {[28, 43, 38, 61, 54, 78, 69, 94, 87, 115, 107, 146].map(
                (h, i) => (
                  <i key={i} style={{ height: h }} />
                ),
              )}
            </div>
            <span>
              A clearer picture, every day. <ArrowUpRight size={18} />
            </span>
          </div>
        </div>
        <small>Built for the way you manage life.</small>
      </section>
      <main className="auth-main">
        <div className="auth-form">
          <span className="eyebrow">YOUR PERSONAL FINANCE WORKSPACE</span>
          <h2>
            {reset
              ? "A fresh start."
              : mode === "signup"
                ? "Make room for clarity."
                : mode === "forgot"
                  ? "Let’s get you back in."
                  : "Welcome back."}
          </h2>
          <p>
            {reset
              ? "Choose a new password for your account."
              : mode === "signup"
                ? "Create your account. Your tracker stays private."
                : mode === "forgot"
                  ? "We’ll email you a secure password reset link."
                  : "Sign in to see where you stand."}
          </p>
          {!configured && (
            <div className="notice">
              Online sign-in needs a Supabase connection. Follow README.md to
              configure it, or explore the separate demo below.
            </div>
          )}
          <form onSubmit={submit}>
            {!reset && (
              <label>
                Email address
                <input
                  type="email"
                  name="email"
                  placeholder="you@example.com"
                  required
                  autoComplete="email"
                  disabled={!configured}
                />
              </label>
            )}
            {(reset || mode !== "forgot") && (
              <label>
                Password
                <input
                  name="password"
                  type="password"
                  placeholder="At least 8 characters"
                  minLength={8}
                  maxLength={128}
                  required
                  autoComplete={
                    reset || mode === "signup"
                      ? "new-password"
                      : "current-password"
                  }
                  disabled={!configured}
                />
              </label>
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
            <button
              className="button primary wide"
              disabled={!configured || busy}
            >
              {busy
                ? "Please wait…"
                : reset
                  ? "Update password"
                  : mode === "signup"
                    ? "Create account"
                    : mode === "forgot"
                      ? "Send reset link"
                      : "Sign in"}
            </button>
          </form>
          {!reset && (
            <div className="auth-links">
              <button
                onClick={() => {
                  setMode(mode === "signup" ? "login" : "signup");
                  setError("");
                  setMessage("");
                }}
              >
                {mode === "signup"
                  ? "Already have an account? Sign in"
                  : "New to Slate? Create an account"}
              </button>
              <button
                onClick={() => {
                  setMode(mode === "forgot" ? "login" : "forgot");
                  setError("");
                  setMessage("");
                }}
              >
                {mode === "forgot" ? "Back to sign in" : "Forgot password?"}
              </button>
            </div>
          )}
          <div className="auth-demo">
            <a href="/demo">Take a look around the demo</a>
          </div>
          <div className="privacy-note">
            <LockKeyhole size={14} /> A private tracker for every account.
          </div>
        </div>
      </main>
    </div>
  );
}
