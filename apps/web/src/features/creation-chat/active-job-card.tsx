import { Badge, Button, Card, CardHeader } from "@muejam/ui";
import {
  type CreationChatEvent,
  type CreationChatJob,
  cancelChatJob,
  controlChatJob,
  retryChatJob,
} from "./creation-chat-api";

export function ActiveJobCard({
  job,
  events,
  isAr,
  onAction,
}: {
  readonly job: CreationChatJob;
  readonly events: readonly CreationChatEvent[];
  readonly isAr: boolean;
  readonly onAction: (fn: () => Promise<CreationChatJob>) => void;
}) {
  const copy = (en: string, ar: string) => (isAr ? ar : en);
  return (
    <Card>
      <CardHeader title={`Job ${job.id.slice(0, 8)}`} action={<Badge>{job.status}</Badge>} />
      <div className="mjs-app__row">
        <Button variant="default" onClick={() => onAction(() => controlChatJob(job.id, "pause"))}>
          {copy("Pause", "إيقاف مؤقت")}
        </Button>
        <Button variant="default" onClick={() => onAction(() => controlChatJob(job.id, "resume"))}>
          {copy("Resume", "استئناف")}
        </Button>
        <Button variant="default" onClick={() => onAction(() => cancelChatJob(job.id))}>
          {copy("Cancel", "إلغاء")}
        </Button>
        <Button variant="default" onClick={() => onAction(() => retryChatJob(job.id))}>
          {copy("Retry", "إعادة المحاولة")}
        </Button>
      </div>
      <ul className="chat-event-log" aria-live="polite" data-testid="sse-event-log">
        {events.map((item) => (
          <li key={item.id || String(item.seq)}>
            <strong>{item.eventType}</strong>
            <span className="mjs-app__muted">#{item.seq}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
