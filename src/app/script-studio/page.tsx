"use client";

import { FormEvent, useEffect, useState } from "react";

interface ScriptScene {
  id: string;
  position: number;
  text: string;
  startTime: number;
  endTime: number;
  animation: string;
  config: unknown;
}

interface ScriptRecord {
  id: string;
  hook: string;
  narration: string;
  finalReveal: string;
  engagementQ: string;
  estimatedSeconds: number;
  status: string;
  uncertainClaims: string[];
  topic: { id: string; title: string; category: string };
  scenes: ScriptScene[];
}

export default function ScriptStudioPage() {
  const [topicId, setTopicId] = useState("");
  const [topicQuery, setTopicQuery] = useState("");
  const [scripts, setScripts] = useState<ScriptRecord[]>([]);
  const [selected, setSelected] = useState<ScriptRecord | null>(null);
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(false);

  async function loadScripts(filterTopicId = topicId) {
    const response = await fetch(`/api/scripts${filterTopicId ? `?topicId=${encodeURIComponent(filterTopicId)}` : ""}`);
    const payload = await response.json();
    if (response.ok) setScripts(payload.scripts ?? []);
  }

  useEffect(() => {
    void loadScripts();
  }, []);

  async function generate(useAISelection = false, event?: FormEvent) {
    event?.preventDefault();
    if (useAISelection ? !topicQuery.trim() : !topicId.trim()) {
      setStatus(useAISelection ? "Describe the kind of topic you want." : "Enter a topic ID.");
      return;
    }

    setLoading(true);
    setStatus("");
    try {
      const response = await fetch("/api/scripts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(useAISelection
          ? { topicQuery: topicQuery.trim() }
          : { topicId: topicId.trim() }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error ?? "Script generation failed.");
      setStatus(
        `${useAISelection ? `AI selected “${payload.script.topic.title}”. ` : ""}` +
        `Generated ${payload.script.estimatedSeconds}-second script. Manual review is required.`,
      );
      await loadScripts(payload.script.topic.id);
      setSelected(payload.script);
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Script generation failed.");
    } finally {
      setLoading(false);
    }
  }

  async function save() {
    if (!selected) return;
    setLoading(true);
    setStatus("");
    const response = await fetch(`/api/scripts/${selected.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        hook: selected.hook,
        narration: selected.narration,
        finalReveal: selected.finalReveal,
        engagementQuestion: selected.engagementQ,
      }),
    });
    const payload = await response.json();
    if (response.ok) {
      setStatus("Script changes saved. Review is still required.");
      setSelected(payload.script);
      await loadScripts();
    } else {
      setStatus(payload.error ?? "Could not save the script.");
    }
    setLoading(false);
  }

  async function approveForRendering() {
    if (!selected) return;
    setLoading(true);
    setStatus("");

    const saveResponse = await fetch(`/api/scripts/${selected.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        hook: selected.hook,
        narration: selected.narration,
        finalReveal: selected.finalReveal,
        engagementQuestion: selected.engagementQ,
      }),
    });
    const savePayload = await saveResponse.json();
    if (!saveResponse.ok) {
      setStatus(savePayload.error ?? "Could not save the script.");
      setLoading(false);
      return;
    }

    const response = await fetch(`/api/scripts/${selected.id}/approve`, { method: "POST" });
    const payload = await response.json();
    if (response.ok) {
      setStatus("Script approved for video rendering.");
      setSelected(payload.script);
      await loadScripts();
    } else {
      setStatus(payload.error ?? "Could not approve the script.");
    }
    setLoading(false);
  }

  const reviewRequired = selected?.status === "REVIEW";

  return (
    <main className="workspace-page">
      <header className="workspace-header">
        <div><p className="eyebrow">Narration workflow</p><h1>Script Studio</h1></div>
      </header>
      <section className="script-layout">
        <form className="form-panel" onSubmit={(event) => void generate(false, event)}>
          <label htmlFor="topic-id">Topic ID</label>
          <input id="topic-id" value={topicId} onChange={(event) => setTopicId(event.target.value)} placeholder="Topic database ID" />
          <button className="primary-button" disabled={loading}>{loading ? "Working..." : "Generate script"}</button>
          <div className="form-divider"><span>or let AI choose</span></div>
          <label htmlFor="topic-query">What kind of topic should the AI look for?</label>
          <input
            id="topic-query"
            value={topicQuery}
            onChange={(event) => setTopicQuery(event.target.value)}
            placeholder="e.g. surprising facts about space"
            maxLength={500}
          />
          <p className="form-help">Pending topic titles and summaries are sent to NVIDIA for matching. The selected topic is scripted with the text-generation model.</p>
          <button className="secondary-button" type="button" disabled={loading} onClick={() => void generate(true)}>
            {loading ? "Working..." : "Find topic & generate script"}
          </button>
          {status ? <p className="form-status">{status}</p> : null}
        </form>

        <div className="script-workspace">
          {selected ? (
            <>
              <div className="script-workspace-heading">
                <div><span className="topic-category">{selected.topic.category}</span><h2>{selected.topic.title}</h2></div>
                <span className="mode-chip">{selected.estimatedSeconds}s · {selected.status}</span>
              </div>
              {reviewRequired ? (
                <div className="manual-review-notice">
                  <strong>Manual review required</strong>
                  <p>This script uses model knowledge only. No web research or independent fact-checking was performed.</p>
                  {selected.uncertainClaims?.length ? (
                    <ul>{selected.uncertainClaims.map((claim, index) => <li key={`${index}-${claim}`}>{claim}</li>)}</ul>
                  ) : null}
                </div>
              ) : null}
              <label>Hook<textarea value={selected.hook} onChange={(event) => setSelected({ ...selected, hook: event.target.value })} /></label>
              <label>Main narration<textarea className="narration-editor" value={selected.narration} onChange={(event) => setSelected({ ...selected, narration: event.target.value })} /></label>
              <label>Final reveal<textarea value={selected.finalReveal} onChange={(event) => setSelected({ ...selected, finalReveal: event.target.value })} /></label>
              <label>Audience question<textarea value={selected.engagementQ} onChange={(event) => setSelected({ ...selected, engagementQ: event.target.value })} /></label>
              <div className="scene-breakdown">
                <strong>Scene breakdown</strong>
                {selected.scenes.map((scene) => (
                  <div className="scene-row" key={scene.id}>
                    <span>{String(scene.position).padStart(2, "0")}</span>
                    <div><strong>{scene.text}</strong><p>{scene.startTime}s–{scene.endTime}s · {scene.animation}</p></div>
                  </div>
                ))}
              </div>
              <div className="script-actions">
                <button className="secondary-button" onClick={save} disabled={loading}>Save script</button>
                {reviewRequired ? (
                  <button className="primary-button" onClick={approveForRendering} disabled={loading}>Approve for rendering</button>
                ) : null}
              </div>
            </>
          ) : (
            <div className="script-empty"><strong>No script selected</strong><p>Enter a topic ID to generate a 30–50 second script. Scripts require manual review before rendering.</p></div>
          )}
        </div>
      </section>

      {scripts.length ? (
        <section className="saved-scripts">
          <div className="saved-scripts-heading"><strong>Saved scripts</strong><span>{scripts.length}</span></div>
          {scripts.map((script) => (
            <button className="saved-script" key={script.id} onClick={() => setSelected(script)}>
              <span>{script.topic.title}</span><strong>{script.estimatedSeconds}s</strong>
            </button>
          ))}
        </section>
      ) : null}
    </main>
  );
}
