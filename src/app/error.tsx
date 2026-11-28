"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <main className="setup-page">
      <div className="setup-card">
        <h1>Something didn’t load.</h1>
        <p>Your saved records are safe. Try loading the workspace again.</p>
        <button className="button primary" onClick={reset}>
          Try again
        </button>
      </div>
    </main>
  );
}
