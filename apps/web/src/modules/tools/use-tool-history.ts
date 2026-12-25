"use client";

import type { ToolId } from "@muejam/sdk";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/locale";
import { listWorkspaceProjects, type WorkspaceProjectSummary } from "../projects/projects-api";
import { getCloudToolJobKind, matchesToolHistory } from "./tool-schemas";
import { attachJobToProject, listToolJobs, type ToolJobRecord } from "./tools-api";

async function fetchToolHistoryBundle(signal: AbortSignal) {
  const [jobsRes, projRes] = await Promise.all([
    listToolJobs(100, 0, fetch, signal),
    listWorkspaceProjects(),
  ]);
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
  const hydrateSeqRef = useRef(0);
  const attachSeqRef = useRef(0);
  const hydrateAbortRef = useRef<AbortController | null>(null);
  const attachAbortRef = useRef<AbortController | null>(null);

  const applyBundle = useCallback(
    (bundle: Awaited<ReturnType<typeof fetchToolHistoryBundle>>) => {
      const { jobsRes, projRes } = bundle;
      if (jobsRes.kind === "cancelled") return;
      if (jobsRes.kind === "unauthenticated") return window.location.assign(`/${locale}/sign-in`);
      if (projRes.kind === "ok") setProjects(projRes.projects);
      if (jobsRes.kind === "unavailable") return setStatus("unavailable");
      if (jobsRes.kind !== "ok") return setStatus("error");
      setJobs(jobsRes.jobs.filter((job) => matchesToolHistory(job, toolId)));
      setStatus("ready");
    },
    [locale, toolId],
  );

  const hydrate = useCallback(async () => {
    if (!isCloudTool) return;
    hydrateAbortRef.current?.abort();
    const ac = new AbortController();
    hydrateAbortRef.current = ac;
    const seq = ++hydrateSeqRef.current;
    setStatus("loading");
    const bundle = await fetchToolHistoryBundle(ac.signal);
    if (hydrateSeqRef.current === seq && !ac.signal.aborted) applyBundle(bundle);
  }, [applyBundle, isCloudTool]);

  useEffect(() => {
    if (!isCloudTool) return;
    void hydrate();
    return () => {
      hydrateSeqRef.current += 1;
      attachSeqRef.current += 1;
      hydrateAbortRef.current?.abort();
      attachAbortRef.current?.abort();
      setAttachingId(null);
    };
  }, [hydrate, isCloudTool]);

  const prependJob = useCallback((job: ToolJobRecord) => {
    setJobs((prev) => [job, ...prev.filter((item) => item.id !== job.id)]);
    setStatus("ready");
  }, []);

  const attachProject = useCallback(
    async (jobId: string, projectId: string) => {
      attachAbortRef.current?.abort();
      const ac = new AbortController();
      attachAbortRef.current = ac;
      const seq = ++attachSeqRef.current;
      setAttachingId(jobId);
      const res = await attachJobToProject(jobId, projectId, fetch, ac.signal);
      if (attachSeqRef.current !== seq || ac.signal.aborted) return { kind: "cancelled" as const };
      setAttachingId(null);
      if (res.kind === "unauthenticated") window.location.assign(`/${locale}/sign-in`);
      else if (res.kind === "ok") {
        setJobs((prev) => prev.map((item) => (item.id === jobId ? res.job : item)));
      }
      return res;
    },
    [locale],
  );

  return { status, jobs, projects, attachingId, hydrate, prependJob, attachProject };
}
