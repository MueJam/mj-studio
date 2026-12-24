import { Badge, Button, Card, CardHeader, EmptyState, TextInput } from "@muejam/ui";
import { useState } from "react";
import { buildStudioProjectHref, type ToolJobItem } from "./tools-api";

export interface ToolJobHistoryProps {
  readonly jobs: readonly ToolJobItem[];
  readonly isAr: boolean;
  readonly onAttachProject: (jobId: string, projectId: string) => Promise<void>;
}

function JobHistoryItem({
  job,
  isAr,
  draft,
  attaching,
  onDraftChange,
  onAttach,
}: {
  readonly job: ToolJobItem;
  readonly isAr: boolean;
  readonly draft: string;
  readonly attaching: boolean;
  readonly onDraftChange: (value: string) => void;
  readonly onAttach: () => void;
}) {
  const copy = (en: string, ar: string) => (isAr ? ar : en);
  return (
    <article className="tools-history-item" data-job-id={job.id}>
      <div className="tools-history-item__meta">
        <strong>{job.kind}</strong>
        <div className="mjs-app__row">
          <Badge>{job.status}</Badge>
          <Badge>{job.actualCredits ?? job.estimatedCredits} cr</Badge>
        </div>
      </div>
      {job.outputJson !== null ? (
        <pre className="tools-output">{JSON.stringify(job.outputJson, null, 2)}</pre>
      ) : null}
      <div className="mjs-app__row">
        {job.attachedProjectId !== null ? (
          <a
            className="btn btn--primary btn--sm"
            data-hard-nav="studio"
            href={buildStudioProjectHref(job.attachedProjectId)}
          >
            {copy("Open project in Studio", "فتح المشروع في الاستوديو")}
          </a>
        ) : (
          <>
            <TextInput
              aria-label={copy("Project ID", "معرّف المشروع")}
              placeholder={copy("Project UUID", "UUID المشروع")}
              value={draft}
              onChange={(event) => onDraftChange(event.target.value)}
            />
            <Button variant="default" disabled={attaching} onClick={onAttach}>
              {copy("Add to project", "إضافة للمشروع")}
            </Button>
          </>
        )}
      </div>
    </article>
  );
}

export function ToolJobHistory({ jobs, isAr, onAttachProject }: ToolJobHistoryProps) {
  const [projectDrafts, setProjectDrafts] = useState<Readonly<Record<string, string>>>({});
  const [attachingId, setAttachingId] = useState<string | null>(null);
  const copy = (en: string, ar: string) => (isAr ? ar : en);

  async function handleAttach(jobId: string): Promise<void> {
    const projectId = (projectDrafts[jobId] ?? "").trim();
    if (projectId.length === 0) return;
    setAttachingId(jobId);
    try {
      await onAttachProject(jobId, projectId);
    } finally {
      setAttachingId(null);
    }
  }

  return (
    <Card>
      <CardHeader
        title={copy("Job history & project handoff", "سجل المهام والإضافة للمشروع")}
        description={copy(
          "Attach any result to a project and launch directly into Studio.",
          "اربط أي نتيجة بمشروعك ثم افتحه مباشرة في الاستوديو.",
        )}
      />
      {jobs.length === 0 ? (
        <EmptyState
          title={copy("No tool jobs yet", "لا توجد مهام بعد")}
          body={copy(
            "Run the tool above to inspect outputs and send them to a project.",
            "شغّل الأداة أعلاه لعرض النتائج هنا.",
          )}
        />
      ) : (
        <div className="tools-main">
          {jobs.map((job) => (
            <JobHistoryItem
              key={job.id}
              job={job}
              isAr={isAr}
              draft={projectDrafts[job.id] ?? ""}
              attaching={attachingId === job.id}
              onDraftChange={(val) => setProjectDrafts((prev) => ({ ...prev, [job.id]: val }))}
              onAttach={() => void handleAttach(job.id)}
            />
          ))}
        </div>
      )}
    </Card>
  );
}

export default ToolJobHistory;
