import { Badge, Button, Card, CardHeader, EmptyState } from "@muejam/ui";
import type { PublicYouTubeChannel, PublicYouTubeJob } from "./youtube-api";

export function ChannelsCard({
  channels,
  isAr,
  onDisconnect,
}: {
  readonly channels: readonly PublicYouTubeChannel[];
  readonly isAr: boolean;
  readonly onDisconnect: (channelId: string) => void;
}) {
  const copy = (en: string, ar: string) => (isAr ? ar : en);
  return (
    <Card>
      <CardHeader title={copy("Connected channels", "القنوات المرتبطة")} />
      {channels.length === 0 ? (
        <EmptyState
          title={copy("No channels connected", "لا توجد قنوات مرتبطة")}
          body={copy(
            "Click Connect YouTube to authorize a channel.",
            "اضغط على ربط قناة يوتيوب للبدء.",
          )}
        />
      ) : (
        <div className="yt-channel-list">
          {channels.map((channel) => (
            <article key={channel.channelId} className="yt-row">
              <div>
                <strong>{channel.channelTitle}</strong>
                <p className="mjs-app__muted">{channel.channelId}</p>
              </div>
              <div className="mjs-app__row">
                <Badge>{channel.isActive ? copy("active", "نشطة") : "inactive"}</Badge>
                <Button variant="default" onClick={() => onDisconnect(channel.channelId)}>
                  {copy("Disconnect", "فصل")}
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}
    </Card>
  );
}

export function UploadJobsCard({
  jobs,
  isAr,
}: {
  readonly jobs: readonly PublicYouTubeJob[];
  readonly isAr: boolean;
}) {
  const copy = (en: string, ar: string) => (isAr ? ar : en);
  return (
    <Card>
      <CardHeader title={copy("Upload jobs", "مهام الرفع")} />
      {jobs.length === 0 ? (
        <EmptyState
          title={copy("No upload jobs yet", "لا توجد مهام رفع بعد")}
          body={copy(
            "Published exports and upload statuses appear here.",
            "ستظهر الفيديوهات المرفوعة وحالتها هنا.",
          )}
        />
      ) : (
        <div className="yt-job-list">
          {jobs.map((job) => (
            <article key={job.id} className="yt-row">
              <div>
                <strong>{job.title}</strong>
                <p className="mjs-app__muted">{job.channelId}</p>
              </div>
              <div className="mjs-app__row">
                <Badge>{job.privacyStatus}</Badge>
                <Badge>{job.status}</Badge>
              </div>
            </article>
          ))}
        </div>
      )}
    </Card>
  );
}
