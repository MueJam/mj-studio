"use client";

import { ArrowUpRight, Download, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, Field, Input, Select } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import { buildStudioHardHref } from "../projects/project-id";
import type { WorkspaceProjectSummary } from "../projects/projects-api";
import {
  clearRevokeTimers,
  isValidUuid,
  startDeferredJsonDownload,
  type ToolJobRecord,
} from "./tools-api";
import type { ToolsCopy } from "./tools-copy";

export function ToolPreviewAndActions({
  toolId,
  job,
  locale,
  copy,
  projects,
  busy,
  attaching,
  onAttach,
  onRetry,
  onInvalidProject,
}: {
  readonly toolId: string;
  readonly job: ToolJobRecord;
  readonly locale: Locale;
  readonly copy: ToolsCopy;
  readonly projects: readonly WorkspaceProjectSummary[];
  readonly busy: boolean;
  readonly attaching: boolean;
  readonly onAttach: (jobId: string, projectId: string) => void;
  readonly onRetry: (inputJson: Readonly<Record<string, unknown>>) => void;
  readonly onInvalidProject: () => void;
}) {
  const [selectedProject, setSelectedProject] = useState(projects[0]?.id ?? "");
  const [manualUuid, setManualUuid] = useState("");
  const revokeTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());

  useEffect(() => {
    const timers = revokeTimersRef.current;
    return () => clearRevokeTimers(timers);
  }, []);

  function handleAttachClick() {
    const targetId = manualUuid.trim() || selectedProject.trim();
    if (!isValidUuid(targetId)) return onInvalidProject();
    onAttach(job.id, targetId);
  }

  return (
    <div className="flex flex-col gap-3">
      {job.outputJson !== null ? (
        <pre className="m-0 max-h-56 overflow-auto border border-border-subtle bg-paper p-3 font-mono text-label text-ink">
          {JSON.stringify(job.outputJson, null, 2)}
        </pre>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {job.outputJson !== null ? (
          <Button
            type="button"
            variant="secondary"
            onClick={() => startDeferredJsonDownload(toolId, job, revokeTimersRef.current)}
          >
            <Download aria-hidden="true" className="size-4" />
            {copy.downloadAction}
          </Button>
        ) : null}
        {job.status === "failed" ? (
          <Button
            type="button"
            variant="secondary"
            disabled={busy}
            onClick={() => onRetry(job.inputJson)}
          >
            <RotateCcw aria-hidden="true" className="size-4" />
            {copy.retryAction}
          </Button>
        ) : null}
      </div>
      {job.attachedProjectId ? (
        <a
          href={buildStudioHardHref(locale, job.attachedProjectId)}
          data-hard-nav="studio"
          className="mj-focus-ring inline-flex min-h-11 w-fit items-center gap-2 border-2 border-border bg-iris px-4 text-small font-semibold text-on-iris no-underline hover:bg-iris-pressed"
        >
          {copy.openProjectInStudio}
          <ArrowUpRight aria-hidden="true" className="size-4 rtl:-scale-x-100" />
        </a>
      ) : (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          {projects.length > 0 ? (
            <div className="flex-1">
              <Field label={copy.attachProjectLabel}>
                <Select
                  value={selectedProject}
                  onChange={(event) => setSelectedProject(event.target.value)}
                >
                  <option value="">{copy.attachProjectPlaceholder}</option>
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          ) : null}
          <div className="flex-1">
            <Field label={copy.attachUuidPlaceholder}>
              <Input
                value={manualUuid}
                placeholder={copy.attachUuidPlaceholder}
                onChange={(event) => setManualUuid(event.target.value)}
              />
            </Field>
          </div>
          <Button
            type="button"
            variant="secondary"
            disabled={attaching}
            onClick={handleAttachClick}
          >
            {copy.attachAction}
          </Button>
        </div>
      )}
    </div>
  );
}
