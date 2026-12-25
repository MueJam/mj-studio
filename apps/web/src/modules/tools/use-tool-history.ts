"use client";

import type { ToolId } from "@muejam/sdk";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/locale";
import { listWorkspaceProjects, type WorkspaceProjectSummary } from "../projects/projects-api";
import { getCloudToolJobKind, matchesToolHistory } from "./tool-schemas";
import { attachJobToProject, listToolJobs, type ToolJobRecord } from "./tools-api";

async function fetchToolHistoryBundle() {
  const [jobsRes, projRes] = await Promise.all([listToolJobs(40, 0), listWorkspaceProjects()]);
  return { jobsRes, projRes };
}

export function useToolHistory(toolId: ToolId, locale: Locale) {
  const isCloudTool = getCloudToolJobKind(toolId) !== null;
  const [status, setStatus] = useState<"loading" | "ready" | "unavailable" | "error">(
    isCloudTool ? "loading" : "ready",
  );
  const [jobs, setJobs] = useState<readonly ToolJobRecord[]>([]);
  const [projects, setProjects] = useState<readonly WorkspaceProjectSummary[]>([]);
  const [attachingId, setAttachingId] = useState<string | null>(null);
  const seqRef = useRef(0);

  const applyBundle = useCallback(
    (bundle: Awaited<ReturnType<typeof fetchToolHistoryBundle>>) => {
      if (bundle.jobsRes.kind === "unauthenticated") {
        return window.location.assign(`/${locale}/sign-in`);
      }
      if (bundle.projRes.kind === "ok") setProjects(bundle.projRes.projects);
      if (bundle.jobsRes.kind === "ok") {
        setJobs(bundle.jobsRes.jobs.filter((job) => matchesToolHistory(job, toolId)));
        setStatus("ready");
      } else setStatus(bundle.jobsRes.kind === "unavailable" ? "unavailable" : "error");
    },
    [locale, toolId],
  );

  const hydrate = useCallback(async () => {
    if (!isCloudTool) return;
    const seq = ++seqRef.current;
    setStatus("loading");
    const bundle = await fetchToolHistoryBundle();
    if (seqRef.current === seq) applyBundle(bundle);
  }, [applyBundle, isCloudTool]);

  useEffect(() => {
    if (!isCloudTool) return;
    void hydrate();
    return () => {
      seqRef.current += 1;
    };
  }, [hydrate, isCloudTool]);

  const prependJob = useCallback((job: ToolJobRecord) => {
    setJobs((prev) => [job, ...prev.filter((item) => item.id !== job.id)]);
    setStatus("ready");
  }, []);

  const attachProject = useCallback(
    async (jobId: string, projectId: string) => {
      setAttachingId(jobId);
      const res = await attachJobToProject(jobId, projectId);
      setAttachingId(null);
      if (res.kind === "unauthenticated") {
        window.location.assign(`/${locale}/sign-in`);
        return res;
      }
      if (res.kind === "ok") {
        setJobs((prev) => prev.map((item) => (item.id === jobId ? res.job : item)));
      }
      return res;
    },
    [locale],
  );

  return { status, jobs, projects, attachingId, hydrate, prependJob, attachProject };
}
