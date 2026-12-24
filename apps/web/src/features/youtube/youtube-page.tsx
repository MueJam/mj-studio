import { Button, Notice, PageHeader } from "@muejam/ui";
import { useCallback, useEffect, useState } from "react";
import { useLocale } from "../i18n";
import {
  disconnectYouTubeChannel,
  listYouTubeChannels,
  listYouTubeJobs,
  type PublicYouTubeChannel,
  type PublicYouTubeJob,
  requestYouTubeAuthUrl,
} from "./youtube-api";
import { ChannelsCard, UploadJobsCard } from "./youtube-cards";
import "./youtube.css";

export function YouTubePage() {
  const { locale } = useLocale();
  const isAr = locale === "ar";
  const copy = (en: string, ar: string) => (isAr ? ar : en);
  const [channels, setChannels] = useState<readonly PublicYouTubeChannel[]>([]);
  const [jobs, setJobs] = useState<readonly PublicYouTubeJob[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadData = useCallback(async (): Promise<void> => {
    try {
      const [loadedChannels, loadedJobs] = await Promise.all([
        listYouTubeChannels(),
        listYouTubeJobs(),
      ]);
      setChannels(loadedChannels);
      setJobs(loadedJobs);
    } catch {
      // Unauthenticated or offline state leaves empty lists gracefully.
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleConnect(): Promise<void> {
    setError(null);
    setBusy(true);
    try {
      window.location.assign(await requestYouTubeAuthUrl());
    } catch {
      setError(copy("Failed to start YouTube connection.", "تعذر بدء ربط قناة يوتيوب."));
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnect(channelId: string): Promise<void> {
    setError(null);
    setNotice(null);
    try {
      await disconnectYouTubeChannel(channelId);
      setChannels((prev) => prev.filter((item) => item.channelId !== channelId));
      setNotice(copy("Channel disconnected.", "تم فصل القناة بنجاح."));
    } catch {
      setError(copy("Failed to disconnect channel.", "تعذر فصل القناة."));
    }
  }

  return (
    <div className="yt-layout" data-testid="youtube-page">
      <PageHeader
        eyebrow={copy("YouTube Publish Manager", "يوتيوب والنشر")}
        title={copy("Channels & upload jobs", "إدارة القنوات ومهام الرفع")}
        description={copy(
          "Connect channels, monitor uploads, and disconnect safely. Tokens are never exposed.",
          "اربط قناتك، تابع عمليات الرفع، وافصل الحساب بأمان دون عرض أي رموز وصول.",
        )}
        actions={
          <Button variant="primary" disabled={busy} onClick={() => void handleConnect()}>
            {copy("Connect YouTube", "ربط قناة يوتيوب")}
          </Button>
        }
      />
      {error !== null ? <Notice tone="error">{error}</Notice> : null}
      {notice !== null ? <Notice tone="success">{notice}</Notice> : null}
      <ChannelsCard
        channels={channels}
        isAr={isAr}
        onDisconnect={(id) => void handleDisconnect(id)}
      />
      <UploadJobsCard jobs={jobs} isAr={isAr} />
    </div>
  );
}

export default YouTubePage;
