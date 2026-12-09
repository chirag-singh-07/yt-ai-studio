"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { ShortsComposition } from "@/remotion/ShortsComposition";
import { shortsSchema } from "@/remotion/types";

const Player = dynamic(
  () => import("@remotion/player").then((module) => module.Player),
  { ssr: false },
);

interface PreviewScene {
  text: string;
  startTime: number;
  endTime: number;
  animation: string;
  config: { emphasizedWords?: string[] } | null;
}

interface PreviewScript {
  id: string;
  estimatedSeconds: number;
  topic: { title: string; category: string };
  scenes: PreviewScene[];
}

export default function VideoStudioPage() {
  const [scripts, setScripts] = useState<PreviewScript[]>([]);
  const [selected, setSelected] = useState<PreviewScript | null>(null);
  const [scriptId, setScriptId] = useState("");
  const [backgroundColor, setBackgroundColor] = useState("#000000");
  const [status, setStatus] = useState("");
  const [renderJobId, setRenderJobId] = useState("");

  useEffect(() => {
    void fetch("/api/scripts")
      .then((response) => response.json())
      .then((payload) => setScripts(payload.scripts ?? []));
  }, []);

  function selectScript(script: PreviewScript) {
    setSelected(script);
    setScriptId(script.id);
  }

  async function startRender() {
    if (!scriptId) {
      setStatus("Select a script first.");
      return;
    }
    setStatus("Starting real render...");
    const response = await fetch("/api/video-renders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scriptId, backgroundColor }),
    });
    const payload = await response.json();
    if (response.ok) {
      setRenderJobId(payload.renderJobId);
      setStatus(`Render queued: ${payload.renderJobId}`);
    } else {
      setStatus(payload.error ?? "Could not start render.");
    }
  }

  async function checkStatus() {
    if (!renderJobId) return;
    const response = await fetch(`/api/video-renders/${renderJobId}`);
    const payload = await response.json();
    setStatus(
      response.ok
        ? `${payload.status} · ${payload.progress}% · ${payload.outputVerified ? "MP4 verified" : "output not yet verified"}`
        : payload.error ?? "Could not read render status.",
    );
  }

  const playerProps = selected ? {
    durationSeconds: selected.estimatedSeconds,
    backgroundColor,
    primaryColor: "#FFFFFF",
    fontWeight: 800,
    lineSpacing: 1.12,
    scenes: selected.scenes.map((scene) => ({
      text: scene.text,
      startTime: scene.startTime,
      endTime: scene.endTime,
      animation: scene.animation,
      emphasizedWords: scene.config?.emphasizedWords ?? [],
      position: "CENTER",
    })),
  } : null;

  return (
    <main className="workspace-page">
      <header className="workspace-header">
        <div><p className="eyebrow">Vertical renderer</p><h1>Video Studio</h1></div>
      </header>
      <section className="video-layout">
        <aside className="video-controls">
          <label htmlFor="background">Background color</label>
          <input id="background" type="color" value={backgroundColor} onChange={(event) => setBackgroundColor(event.target.value)} />
          <label>Available scripts</label>
          <div className="script-selector">
            {scripts.map((script) => (
              <button
                className={selected?.id === script.id ? "selected" : ""}
                key={script.id}
                onClick={() => selectScript(script)}
              >
                <span>{script.topic.title}</span><strong>{script.estimatedSeconds}s</strong>
              </button>
            ))}
          </div>
          {selected ? (
            <div className="render-actions">
              <button className="primary-button" onClick={startRender}>Render MP4</button>
              {renderJobId ? <button className="secondary-button" onClick={checkStatus}>Check status</button> : null}
            </div>
          ) : null}
          {status ? <p className="form-status">{status}</p> : null}
        </aside>

        <div className="video-preview">
          {playerProps ? (
            <Player
              component={ShortsComposition as never}
              schema={shortsSchema}
              inputProps={playerProps}
              durationInFrames={selected!.estimatedSeconds * 30}
              fps={30}
              compositionWidth={1080}
              compositionHeight={1920}
              controls
              style={{ width: "min(100%, 405px)", aspectRatio: "9 / 16" }}
            />
          ) : (
            <div className="script-empty"><strong>No preview selected</strong><p>Select a saved script to preview its sequential 9:16 scenes.</p></div>
          )}
        </div>
      </section>
    </main>
  );
}
