"use client";

import { useEffect, useState } from "react";

interface ProviderStatus {
  ai: { provider: string | null; model: string | null; configured: boolean; keyStored: boolean };
}

export default function AIProvidersPage() {
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    void fetch("/api/ai-providers/status").then((response) => response.json()).then(setStatus);
  }, []);

  async function testProvider() {
    setMessage("Testing...");
    const response = await fetch("/api/ai-providers/test", { method: "POST" });
    const payload = await response.json();
    setMessage(response.ok ? `Provider status: ${payload.status}` : payload.message);
  }

  return (
    <main className="workspace-page">
      <header className="workspace-header"><div><p className="eyebrow">Integration</p><h1>AI Providers</h1></div></header>
      <section className="provider-grid">
        <article className="provider-card">
          <span className="provider-label">Text generation</span>
          <h2>{status?.ai.provider ?? "Not configured"}</h2>
          <dl>
            <div><dt>Model</dt><dd>{status?.ai.model ?? "Not set"}</dd></div>
            <div><dt>Status</dt><dd>{status?.ai.configured ? "Configured" : "Missing configuration"}</dd></div>
            <div><dt>API key</dt><dd>{status?.ai.keyStored ? "Environment variable set" : "Not set"}</dd></div>
          </dl>
          <button className="primary-button" onClick={testProvider}>Test provider</button>
          {message ? <p className="form-status">{message}</p> : null}
        </article>
      </section>
      <section className="provider-help">
        <strong>Environment configuration</strong>
        <p>Set AI_PROVIDER, AI_API_KEY, AI_MODEL, and AI_API_BASE_URL. Restart the application after changing environment variables.</p>
      </section>
    </main>
  );
}
