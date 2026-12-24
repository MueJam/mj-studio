import { getToolById, type ToolDescriptor, type ToolId } from "@muejam/sdk";
import { Badge, EmptyState, Notice, PageHeader } from "@muejam/ui";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { useLocale } from "../i18n";
import { GlobalToolsRail } from "./global-tools-rail";
import { ToolJobHistory } from "./tool-job-history";
import { StudioLauncherCard, ToolRunCard } from "./tool-workspace-cards";
import {
  attachJobToProject,
  buildDefaultToolInput,
  estimateToolJob,
  listToolJobs,
  runToolJob,
  TOOL_JOB_KIND_BY_ID,
  type ToolJobItem,
} from "./tools-api";
import "./tools.css";

export interface ToolWorkspacePageProps {
  readonly toolId: string;
}

function ActiveToolWorkspace({
  tool,
  isAr,
}: {
  readonly tool: ToolDescriptor;
  readonly isAr: boolean;
}) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    buildDefaultToolInput(tool.id),
  );
  const [estimate, setEstimate] = useState<number>(tool.estimatedCredits);
  const [jobs, setJobs] = useState<readonly ToolJobItem[]>([]);
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toolId: ToolId = tool.id;

  useEffect(() => {
    setValues(buildDefaultToolInput(toolId));
    setEstimate(tool.estimatedCredits);
  }, [toolId, tool.estimatedCredits]);

  const refreshJobs = useCallback(async (): Promise<void> => {
    try {
      const loaded = await listToolJobs(20);
      setJobs(loaded.filter((job) => job.kind === TOOL_JOB_KIND_BY_ID[toolId]));
    } catch {
      // Unauthenticated or offline state leaves history empty.
    }
  }, [toolId]);

  useEffect(() => {
    void refreshJobs();
  }, [refreshJobs]);

  async function handleEstimate(): Promise<void> {
    setError(null);
    try {
      setEstimate(await estimateToolJob(toolId, values));
    } catch {
      setError(isAr ? "تعذر حساب الرصيد التقديري." : "Could not calculate credit estimate.");
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    setStatus(null);
    setRunning(true);
    try {
      const job = await runToolJob(toolId, values);
      setJobs((prev) => [job, ...prev]);
      setStatus(isAr ? "تم تنفيذ المهمة بنجاح." : "Tool job completed.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Tool execution failed.");
    } finally {
      setRunning(false);
    }
  }

  async function handleAttach(jobId: string, projectId: string): Promise<void> {
    setError(null);
    try {
      const updated = await attachJobToProject(jobId, projectId);
      setJobs((prev) => prev.map((item) => (item.id === jobId ? updated : item)));
      setStatus(isAr ? "تم ربط النتيجة بالمشروع." : "Attached result to project.");
    } catch {
      setError(isAr ? "تعذر ربط النتيجة بالمشروع." : "Failed to attach job to project.");
    }
  }

  return (
    <div className="tools-layout" data-testid={`tool-workspace-${toolId}`}>
      <GlobalToolsRail activeToolId={toolId} activePath={tool.routePath} />
      <section className="tools-main">
        <PageHeader
          eyebrow={tool.category}
          title={isAr ? tool.labelAr : tool.labelEn}
          description={isAr ? tool.descriptionAr : tool.descriptionEn}
          actions={<Badge>{estimate} cr</Badge>}
        />
        {error !== null ? <Notice tone="error">{error}</Notice> : null}
        {status !== null ? <Notice tone="success">{status}</Notice> : null}
        {toolId === "video-studio" ? (
          <StudioLauncherCard isAr={isAr} />
        ) : (
          <ToolRunCard
            tool={tool}
            values={values}
            isAr={isAr}
            running={running}
            onChange={(name, next) => setValues((prev) => ({ ...prev, [name]: next }))}
            onEstimate={() => void handleEstimate()}
            onSubmit={(event) => void handleSubmit(event)}
          />
        )}
        <ToolJobHistory jobs={jobs} isAr={isAr} onAttachProject={handleAttach} />
      </section>
    </div>
  );
}

export function ToolWorkspacePage({ toolId }: ToolWorkspacePageProps) {
  const { locale } = useLocale();
  const isAr = locale === "ar";
  const tool = getToolById(toolId);

  if (!tool) {
    return (
      <div className="tools-layout">
        <GlobalToolsRail activePath="/tools" />
        <EmptyState
          title={isAr ? "الأداة غير موجودة" : "Tool not found"}
          body={
            isAr ? "اختر أداة من القائمة الجانبية." : "Select one of the 11 tools from the rail."
          }
        />
      </div>
    );
  }
  return <ActiveToolWorkspace tool={tool} isAr={isAr} />;
}

export default ToolWorkspacePage;
