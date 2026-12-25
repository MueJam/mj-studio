"use client";

import { Link2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "../../components/ui/button";
import { Notice } from "../../components/ui/notice";
import type { Locale } from "../../lib/locale";
import {
  disconnectYoutubeChannel,
  fetchYoutubeOverview,
  mapOAuthErrorCode,
  startYoutubeAuth,
  type YoutubeChannelDto,
  type YoutubeJobDto,
} from "./youtube-api";
import { YoutubeChannelCard } from "./youtube-channel-card";
import { getYoutubeCopy } from "./youtube-copy";
import { YoutubeJobsTable } from "./youtube-jobs-table";
import { YoutubeStatusView } from "./youtube-status-views";

export function YoutubeWorkspace({ locale }: { readonly locale: Locale }) {
  const copy = getYoutubeCopy(locale);
  const [phase, setPhase] = useState<"loading" | "unavailable" | "error" | "ready">("loading");
  const [channels, setChannels] = useState<readonly YoutubeChannelDto[]>([]);
  const [jobs, setJobs] = useState<readonly YoutubeJobDto[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{
    readonly tone: "success" | "error" | "warning";
    readonly text: string;
  } | null>(null);
  const load = useCallback(async () => {
    setPhase("loading");
    const res = await fetchYoutubeOverview();
    if (res.status !== "ok") {
      setPhase(res.status);
      return;
    }
    setChannels(res.channels);
    setJobs(res.jobs);
    setPhase("ready");
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const errCode = params.get("error");
    const connected = params.get("connected");
    if (errCode === null && connected === null) return;
    if (errCode !== null) {
      setNotice({
        tone: "error",
        text: mapOAuthErrorCode(errCode, copy.oauthErrors, copy.oauthErrorFallback),
      });
    } else if (connected === "1" || connected === "true") {
      setNotice({ tone: "success", text: copy.connectedSuccess });
    }
    window.history.replaceState(null, "", window.location.pathname);
  }, [copy]);

  async function handleConnect(): Promise<void> {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    const res = await startYoutubeAuth();
    if (!res.ok) {
      setBusy(false);
      const text = res.reason === "unsafe_url" ? copy.unsafeRedirectError : copy.actionError;
      setNotice({ tone: res.reason === "unavailable" ? "warning" : "error", text });
      return;
    }
    window.location.assign(res.authUrl);
  }

  async function handleDisconnect(channelId: string): Promise<void> {
    setBusy(true);
    const ok = await disconnectYoutubeChannel(channelId);
    setBusy(false);
    if (!ok) {
      setNotice({ tone: "error", text: copy.actionError });
      return;
    }
    setChannels((prev) => prev.filter((c) => c.channelId !== channelId));
    setNotice({ tone: "success", text: copy.disconnectedSuccess });
  }

  return (
    <div className="flex flex-col gap-6" data-testid="youtube-workspace">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="text-h1 font-bold text-ink">{copy.title}</h1>
          <p className="text-body text-ink-muted">{copy.subtitle}</p>
        </div>
        {phase === "ready" ? (
          <Button
            type="button"
            variant="primary"
            disabled={busy}
            onClick={() => void handleConnect()}
          >
            <span className="inline-flex items-center gap-2">
              <Link2 aria-hidden="true" className="size-4" />
              <span>{busy ? copy.connecting : copy.connect}</span>
            </span>
          </Button>
        ) : null}
      </header>
      {notice !== null ? <Notice tone={notice.tone}>{notice.text}</Notice> : null}
      {phase !== "ready" ? (
        <YoutubeStatusView phase={phase} copy={copy} onRetry={() => void load()} />
      ) : (
        <>
          <section className="flex flex-col gap-3">
            <h2 className="text-h2 font-semibold text-ink">{copy.channelsTitle}</h2>
            {channels.length === 0 ? (
              <Notice tone="info">
                <strong>{copy.noChannelsTitle}</strong> — {copy.noChannelsBody}
              </Notice>
            ) : (
              <div className="flex flex-col gap-3">
                {channels.map((ch) => (
                  <YoutubeChannelCard
                    key={ch.channelId}
                    channel={ch}
                    copy={copy}
                    busy={busy}
                    onDisconnect={handleDisconnect}
                  />
                ))}
              </div>
            )}
          </section>
          <section className="flex flex-col gap-3">
            <h2 className="text-h2 font-semibold text-ink">{copy.jobsTitle}</h2>
            <YoutubeJobsTable jobs={jobs} copy={copy} />
          </section>
        </>
      )}
    </div>
  );
}
