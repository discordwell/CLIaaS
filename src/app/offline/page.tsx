"use client";

export default function OfflinePage() {
  return (
    <main className="page">
      <h1>No connection</h1>
      <p className="mt-1.5 text-dim">CLIaaS cannot be reached. What you wrote and did not send is still in the open tab.</p>
      <button className="btn btn-main mt-4" onClick={() => window.location.reload()}>Try again</button>
    </main>
  );
}
