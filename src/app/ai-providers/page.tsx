"use client";

import { useEffect, useState } from "react";

interface ProviderStatus {
  ai: { provider: string | null; model: string | null; configured: boolean; keyStored: boolean };
  reranker: { model: string; configured: boolean };
}

export default function AIProvidersPage() {
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  const [message, setMessage] = useState("");
  const [rerankerMessage, setRerankerMessage] = useState("");

  useEffect(() => {
    void fetch("/api/ai-providers/status").then((response) => response.json()).then(setStatus);
  }, []);

  async function testProvider(path: string, setResult: (value: string) => void, label: string) {
    setResult("Testing...");
    try {
      const response = await fetch(path, { method: "POST" });
      const payload = await response.json();
      setResult(response.ok ? `${label} status: ${payload.status}` : payload.message);
    } catch {
      setResult(`Could not reach the ${label.toLocaleLowerCase("en")} test endpoint.`);
    }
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
          <button className="primary-button" onClick={() => void testProvider("/api/ai-providers/test", setMessage, "Provider")}>Test provider</button>
          {message ? <p className="form-status">{message}</p> : null}
        </article>
        <article className="provider-card">
          <span className="provider-label">Topic selection</span>
          <h2>NVIDIA reranker</h2>
          <dl>
            <div><dt>Model</dt><dd>{status?.reranker.model ?? "Not set"}</dd></div>
            <div><dt>Status</dt><dd>{status?.reranker.configured ? "Configured" : "Missing API key"}</dd></div>
            <div><dt>API key</dt><dd>{status?.reranker.configured ? "Reuses AI_API_KEY" : "Not set"}</dd></div>
          </dl>
          <button className="primary-button" onClick={() => void testProvider("/api/ai-providers/rerank-test", setRerankerMessage, "Reranker")}>Test reranker</button>
          {rerankerMessage ? <p className="form-status">{rerankerMessage}</p> : null}
        </article>
      </section>
      <section className="provider-help">
        <strong>Environment configuration</strong>
        <p>Text generation uses AI_MODEL and AI_API_BASE_URL. Topic selection uses AI_RERANK_MODEL and AI_RERANK_API_BASE_URL, and reuses AI_API_KEY. Restart the application after changing environment variables.</p>
      </section>
    </main>
  );
}
