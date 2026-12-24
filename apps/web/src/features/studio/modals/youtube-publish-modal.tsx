import { useEffect, useState } from "react";
import { ModalShell } from "./modal-shell";

export interface YouTubePublishModalProps {
  readonly projectTitle: string;
  readonly projectId: string;
  readonly onAnnounce: (message: string) => void;
  readonly onClose: () => void;
}

interface YouTubeChannel {
  readonly channelId: string;
  readonly title: string;
}

function parseChannelEntry(entry: unknown): YouTubeChannel | null {
  if (typeof entry !== "object" || entry === null) return null;
  const row = entry as Record<string, unknown>;
  const channelId = typeof row.channelId === "string" ? row.channelId : "";
  const title = typeof row.title === "string" ? row.title : "";
  return channelId.length > 0 && title.length > 0 ? { channelId, title } : null;
}

function readChannels(payload: unknown): readonly YouTubeChannel[] {
  if (typeof payload !== "object" || payload === null) return [];
  const raw = (payload as Record<string, unknown>).channels;
  if (!Array.isArray(raw)) return [];
  return raw.map(parseChannelEntry).filter((item): item is YouTubeChannel => item !== null);
}

export default function YouTubePublishModal(p: YouTubePublishModalProps) {
  const [channels, setChannels] = useState<readonly YouTubeChannel[]>([]);
  const [channelId, setChannelId] = useState("");
  const [title, setTitle] = useState(p.projectTitle);
  const [privacy, setPrivacy] = useState<"private" | "unlisted" | "public">("unlisted");
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void fetch("/api/youtube/channels", { credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: unknown) => {
        if (!active) return;
        const list = readChannels(data);
        setChannels(list);
        if (list[0] !== undefined) setChannelId(list[0].channelId);
      })
      .catch(() => {
        if (active) setStatus("Unable to load connected YouTube channels.");
      });
    return () => {
      active = false;
    };
  }, []);

  const handleInitUpload = async () => {
    if (channelId.length === 0) {
      setStatus("Connect a YouTube channel before publishing.");
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      const res = await fetch("/api/youtube/upload-init", {
        method: "POST",
        credentials: "same-origin",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          projectId: p.projectId,
          channelId,
          title: title.trim() || p.projectTitle,
          privacyStatus: privacy,
        }),
      });
      if (!res.ok) {
        setStatus(`Upload initialization failed (HTTP ${res.status}).`);
        return;
      }
      const message = "YouTube upload session initialized.";
      p.onAnnounce(message);
      setStatus(message);
    } catch {
      setStatus("Network unavailable while initializing YouTube upload.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      title="Publish to YouTube"
      description="Upload directly through your server-managed OAuth connection. Credentials are never shown here."
      testId="youtube-publish-modal"
      onClose={p.onClose}
    >
      <div className="studio-panel-card">
        <label className="studio-panel-field">
          <span>Channel</span>
          <select value={channelId} onChange={(event) => setChannelId(event.target.value)}>
            {channels.length === 0 ? <option value="">No connected channels</option> : null}
            {channels.map((ch) => (
              <option key={ch.channelId} value={ch.channelId}>
                {ch.title}
              </option>
            ))}
          </select>
        </label>
        <label className="studio-panel-field">
          <span>Video title</span>
          <input
            type="text"
            maxLength={100}
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>
        <label className="studio-panel-field">
          <span>Visibility</span>
          <select
            value={privacy}
            onChange={(event) =>
              setPrivacy(event.target.value as "private" | "unlisted" | "public")
            }
          >
            <option value="private">Private</option>
            <option value="unlisted">Unlisted</option>
            <option value="public">Public</option>
          </select>
        </label>
        {status !== null ? <p className="studio-panel-note">{status}</p> : null}
        <div className="studio-panel-row">
          <button
            type="button"
            className="studio-panel-btn studio-panel-btn--primary"
            disabled={busy}
            onClick={() => void handleInitUpload()}
          >
            {busy ? "Preparing…" : "Initialize Upload"}
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
