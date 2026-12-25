"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/locale";
import { getWorkspaceProject } from "../projects/projects-api";
import {
  appendBoundedEvents,
  type CreationApiFailure,
  type CreationChatAsset,
  type CreationChatControlAction,
  type CreationChatEvent,
  type CreationChatJob,
  cancelChatJob,
  controlChatJob,
  createChatJob,
  listChatJobs,
  listProjectAssets,
  retryChatJob,
  subscribeJobEvents,
} from "./creation-chat-api";
import type { CreationCopy } from "./creation-copy";

export interface CreationNoticeState {
  readonly tone: "info" | "warning" | "error";
  readonly title?: string;
  readonly text: string;
  readonly showPlans?: boolean;
}

const TERMINAL_TYPES = new Set(["completed", "failed", "cancelled"]);

function toFailureNotice(
  kind: CreationApiFailure["kind"],
  copy: CreationCopy,
): CreationNoticeState {
  if (kind === "insufficient_credits") {
    return {
      tone: "warning",
      title: copy.insufficientCreditsTitle,
      text: copy.insufficientCreditsBody,
      showPlans: true,
    };
  }
  if (kind === "conflict") return { tone: "warning", text: copy.conflictNotice };
  return { tone: "error", text: copy.errorNotice };
}

function redirectSignIn(locale: Locale) {
  window.location.assign(`/${locale}/sign-in`);
}

async function loadInitialChatState(projectId: string) {
  const proj = await getWorkspaceProject(projectId);
  if (proj.kind === "unauthenticated") return { kind: "unauthenticated" as const };
  if (proj.kind === "not_found") return { kind: "missing" as const };
  if (proj.kind === "error") return { kind: "error" as const };
  const [jobsRes, assetsRes] = await Promise.all([
    listChatJobs(projectId),
    listProjectAssets(projectId),
  ]);
  return {
    kind: "ready" as const,
    unavailable: jobsRes.kind === "unavailable" || assetsRes.kind === "unavailable",
    job: jobsRes.kind === "ok" ? (jobsRes.jobs[0] ?? null) : null,
    assets: assetsRes.kind === "ok" ? assetsRes.assets : [],
  };
}

export function useCreationChat(locale: Locale, projectId: string, copy: CreationCopy) {
  const [phase, setPhase] = useState<"loading" | "missing" | "error" | "ready">("loading");
  const [unavailable, setUnavailable] = useState(false);
  const [notice, setNotice] = useState<CreationNoticeState | null>(null);
  const [activeJob, setActiveJob] = useState<CreationChatJob | null>(null);
  const [events, setEvents] = useState<readonly CreationChatEvent[]>([]);
  const [assets, setAssets] = useState<readonly CreationChatAsset[]>([]);
  const [busy, setBusy] = useState(false);
  const streamAbortRef = useRef<AbortController | null>(null);
  const loadSeqRef = useRef(0);

  const handleFailure = useCallback(
    (kind: CreationApiFailure["kind"]) => {
      if (kind === "unauthenticated") redirectSignIn(locale);
      else if (kind === "unavailable") setUnavailable(true);
      else setNotice(toFailureNotice(kind, copy));
    },
    [copy, locale],
  );

  const startStream = useCallback(
    (jobId: string) => {
      streamAbortRef.current?.abort();
      const ac = new AbortController();
      streamAbortRef.current = ac;
      setEvents([]);
      const onEvent = (ev: CreationChatEvent) => {
        setEvents((prev) => appendBoundedEvents(prev, ev));
        if (TERMINAL_TYPES.has(ev.eventType)) {
          const status = ev.eventType as CreationChatJob["status"];
          setActiveJob((prev) => (prev && prev.id === jobId ? { ...prev, status } : prev));
        }
      };
      void subscribeJobEvents(jobId, onEvent, ac.signal).then((res) => {
        if (!ac.signal.aborted && res.kind !== "ok") handleFailure(res.kind);
      });
    },
    [handleFailure],
  );

  const applyInitial = useCallback(
    (res: Awaited<ReturnType<typeof loadInitialChatState>>) => {
      if (res.kind === "unauthenticated") return redirectSignIn(locale);
      if (res.kind === "missing") return setPhase("missing");
      if (res.kind === "error") return setPhase("error");
      setUnavailable(res.unavailable);
      setActiveJob(res.job);
      setAssets(res.assets);
      setPhase("ready");
    },
    [locale],
  );

  const reloadProject = useCallback(() => {
    const seq = loadSeqRef.current + 1;
    loadSeqRef.current = seq;
    setPhase("loading");
    setUnavailable(false);
    setNotice(null);
    void loadInitialChatState(projectId).then((res) => {
      if (loadSeqRef.current === seq) applyInitial(res);
    });
  }, [applyInitial, projectId]);

  useEffect(() => {
    const seq = loadSeqRef.current + 1;
    loadSeqRef.current = seq;
    void loadInitialChatState(projectId).then((res) => {
      if (loadSeqRef.current === seq) applyInitial(res);
    });
    return () => {
      loadSeqRef.current += 1;
      streamAbortRef.current?.abort();
    };
  }, [applyInitial, projectId]);

  const submitPrompt = async (trimmed: string): Promise<boolean> => {
    setBusy(true);
    setNotice(null);
    const res = await createChatJob(projectId, trimmed);
    setBusy(false);
    if (res.kind !== "ok") {
      handleFailure(res.kind);
      return false;
    }
    setActiveJob(res.job);
    startStream(res.job.id);
    return true;
  };

  const controlJob = async (
    action: CreationChatControlAction,
    instruction?: string,
  ): Promise<boolean> => {
    if (!activeJob) return false;
    setBusy(true);
    const res = await controlChatJob(activeJob.id, action, instruction);
    setBusy(false);
    if (res.kind === "ok") {
      setNotice(null);
      setActiveJob(res.job);
      return true;
    }
    handleFailure(res.kind);
    return false;
  };

  const cancelJob = async () => {
    if (!activeJob) return;
    setBusy(true);
    const res = await cancelChatJob(activeJob.id);
    setBusy(false);
    if (res.kind === "ok") {
      streamAbortRef.current?.abort();
      setNotice(null);
      setActiveJob(res.job);
    } else handleFailure(res.kind);
  };

  const retryJob = async () => {
    if (!activeJob) return;
    setBusy(true);
    const res = await retryChatJob(activeJob.id);
    setBusy(false);
    if (res.kind === "ok") {
      setNotice(null);
      setActiveJob(res.job);
      startStream(res.job.id);
    } else handleFailure(res.kind);
  };

  return {
    phase,
    unavailable,
    notice,
    activeJob,
    events,
    assets,
    busy,
    reloadProject,
    submitPrompt,
    controlJob,
    cancelJob,
    retryJob,
  };
}
