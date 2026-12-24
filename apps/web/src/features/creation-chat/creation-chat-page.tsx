import { Button, Card, Field, Notice, PageHeader } from "@muejam/ui";
import { type FormEvent, useEffect, useState } from "react";
import { useLocale } from "../i18n";
import { ActiveJobCard } from "./active-job-card";
import { AssetTray } from "./asset-tray";
import {
  appendBoundedEvents,
  buildStudioHref,
  type CreationChatAsset,
  type CreationChatEvent,
  type CreationChatJob,
  controlChatJob,
  createChatJob,
  extractStoryboardScenes,
  listChatJobs,
  listProjectAssets,
  subscribeJobEvents,
} from "./creation-chat-api";
import { StoryboardView } from "./storyboard-view";
import "./creation-chat.css";

export interface CreationChatPageProps {
  readonly projectId: string;
}

export function CreationChatPage({ projectId }: CreationChatPageProps) {
  const { locale } = useLocale();
  const isAr = locale === "ar";
  const copy = (en: string, ar: string) => (isAr ? ar : en);
  const [prompt, setPrompt] = useState("");
  const [activeJob, setActiveJob] = useState<CreationChatJob | null>(null);
  const [events, setEvents] = useState<readonly CreationChatEvent[]>([]);
  const [assets, setAssets] = useState<readonly CreationChatAsset[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    Promise.all([listChatJobs(projectId), listProjectAssets(projectId)])
      .then(([jobs, loadedAssets]) => {
        if (!alive) return;
        setActiveJob(jobs[0] ?? null);
        setAssets(loadedAssets);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [projectId]);

  const activeJobId = activeJob?.id;
  useEffect(() => {
    if (!activeJobId) return;
    const controller = new AbortController();
    void subscribeJobEvents(
      activeJobId,
      (event) => setEvents((prev) => appendBoundedEvents(prev, event)),
      controller.signal,
    ).catch(() => undefined);
    return () => controller.abort();
  }, [activeJobId]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (prompt.trim().length === 0) return;
    setError(null);
    setNotice(null);
    try {
      setActiveJob(await createChatJob(projectId, prompt.trim()));
      setEvents([]);
      setPrompt("");
      setNotice(copy("Creation job started.", "تم بدء مهمة الإنشاء."));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create job.");
    }
  }

  async function runAction(action: () => Promise<CreationChatJob>): Promise<void> {
    setError(null);
    try {
      setActiveJob(await action());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    }
  }

  const jobId = activeJob?.id;
  const steer = (msg: string) =>
    jobId ? () => void runAction(() => controlChatJob(jobId, "steer", msg)) : undefined;
  return (
    <div className="chat-layout" data-testid="creation-chat-page">
      <PageHeader
        eyebrow={copy("Creation Chat", "محادثة الإنشاء")}
        title={copy("Direct your video by chat", "أنشئ الفيديو بالمحادثة")}
        description={copy(
          "Write your brief, follow live SSE progress, and approve the storyboard.",
          "اكتب فكرتك، تابع البث الحي للمراحل، واعتمد لوحة القصة قبل التحرير.",
        )}
        actions={
          <a className="btn btn--primary" data-hard-nav="studio" href={buildStudioHref(projectId)}>
            {copy("Open in Studio", "فتح في الاستوديو")}
          </a>
        }
      />
      {error !== null ? <Notice tone="error">{error}</Notice> : null}
      {notice !== null ? <Notice tone="success">{notice}</Notice> : null}
      <div className="chat-columns">
        <div className="chat-layout">
          <Card>
            <form className="mjs-app__form" onSubmit={(event) => void handleSubmit(event)}>
              <Field label={copy("Video prompt", "وصف الفيديو")} htmlFor="chat-prompt">
                <textarea
                  id="chat-prompt"
                  className="mj-input"
                  rows={3}
                  required
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  placeholder={copy("30-second launch reel...", "فيديو تعريفي 30 ثانية...")}
                />
              </Field>
              <Button type="submit" variant="primary">
                {copy("Start creation", "إرسال")}
              </Button>
            </form>
          </Card>
          {activeJob ? (
            <ActiveJobCard
              job={activeJob}
              events={events}
              isAr={isAr}
              onAction={(fn) => void runAction(fn)}
            />
          ) : null}
          <StoryboardView
            scenes={extractStoryboardScenes(activeJob)}
            isAr={isAr}
            onApprove={steer("approve_storyboard")}
            onRevise={steer("revise_storyboard")}
          />
        </div>
        <AssetTray projectId={projectId} assets={assets} isAr={isAr} />
      </div>
    </div>
  );
}

export default CreationChatPage;
