"use client";

import type { ToolDescriptor } from "@muejam/sdk";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Locale } from "../../lib/locale";
import { buildDefaultToolInput, validateToolInput } from "./tool-schemas";
import { estimateToolJob, runToolJob, type ToolApiFailure, type ToolJobRecord } from "./tools-api";
import type { ToolsCopy } from "./tools-copy";

export interface RunnerNotice {
  readonly tone: "info" | "success" | "warning" | "error";
  readonly title?: string;
  readonly text: string;
  readonly showPlans?: boolean;
}

function noticeForFailure(kind: ToolApiFailure["kind"], copy: ToolsCopy): RunnerNotice {
  if (kind === "insufficient_credits") {
    return {
      tone: "warning",
      title: copy.insufficientCreditsTitle,
      text: copy.insufficientCreditsBody,
      showPlans: true,
    };
  }
  if (kind === "unavailable") {
    return { tone: "info", title: copy.unavailableTitle, text: copy.unavailableBody };
  }
  if (kind === "cancelled") return { tone: "info", text: copy.cancelledNotice };
  if (kind === "execution_failed") return { tone: "error", text: copy.executionFailedNotice };
  if (kind === "invalid_input") return { tone: "warning", text: copy.invalidInputNotice };
  return { tone: "error", text: copy.genericErrorNotice };
}

export function useToolRunner(
  tool: ToolDescriptor,
  locale: Locale,
  copy: ToolsCopy,
  onJobCreated: (job: ToolJobRecord) => void,
  onExecutionFailed: () => void,
) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    buildDefaultToolInput(tool.id),
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [estimate, setEstimate] = useState<number>(tool.estimatedCredits);
  const [estimating, setEstimating] = useState(false);
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState<RunnerNotice | null>(null);
  const runAbortRef = useRef<AbortController | null>(null);
  const estimateAbortRef = useRef<AbortController | null>(null);
  const runSeqRef = useRef(0);
  const estimateSeqRef = useRef(0);

  useEffect(() => {
    setValues(buildDefaultToolInput(tool.id));
    setErrors({});
    setEstimate(tool.estimatedCredits);
    setEstimating(false);
    setRunning(false);
    setNotice(null);
    return () => {
      runSeqRef.current += 1;
      estimateSeqRef.current += 1;
      runAbortRef.current?.abort();
      estimateAbortRef.current?.abort();
    };
  }, [tool.estimatedCredits, tool.id]);

  const setField = useCallback((name: string, next: string) => {
    setValues((prev) => ({ ...prev, [name]: next }));
    setErrors((prev) => {
      if (!(name in prev)) return prev;
      const copyPrev = { ...prev };
      delete copyPrev[name];
      return copyPrev;
    });
  }, []);

  const cancelRun = useCallback(() => {
    runSeqRef.current += 1;
    runAbortRef.current?.abort();
    runAbortRef.current = null;
    setRunning(false);
    setNotice({ tone: "info", text: copy.cancelledNotice });
  }, [copy.cancelledNotice]);

  const estimateCredits = useCallback(async () => {
    estimateAbortRef.current?.abort();
    const ac = new AbortController();
    estimateAbortRef.current = ac;
    const seq = ++estimateSeqRef.current;
    setEstimating(true);
    setNotice(null);
    const res = await estimateToolJob(tool.id, values, ac.signal);
    if (estimateSeqRef.current !== seq) return;
    setEstimating(false);
    if (res.kind === "unauthenticated") return window.location.assign(`/${locale}/sign-in`);
    if (res.kind === "ok") setEstimate(res.estimatedCredits);
    else if (res.kind !== "cancelled") setNotice(noticeForFailure(res.kind, copy));
  }, [copy, locale, tool.id, values]);

  const applyRunResult = useCallback(
    (res: Awaited<ReturnType<typeof runToolJob>>) => {
      if (res.kind === "unauthenticated") return window.location.assign(`/${locale}/sign-in`);
      if (res.kind === "ok") {
        setNotice({ tone: "success", text: copy.jobSucceededNotice });
        onJobCreated(res.job);
        return;
      }
      setNotice(noticeForFailure(res.kind, copy));
      if (res.kind === "execution_failed") onExecutionFailed();
    },
    [copy, locale, onExecutionFailed, onJobCreated],
  );

  const execute = useCallback(
    async (payload: Readonly<Record<string, unknown>>, validate: boolean) => {
      if (running) return;
      if (validate) {
        const nextErrors = validateToolInput(tool.id, values, copy);
        if (Object.keys(nextErrors).length > 0) return setErrors(nextErrors);
      }
      runAbortRef.current?.abort();
      const ac = new AbortController();
      runAbortRef.current = ac;
      const seq = ++runSeqRef.current;
      setRunning(true);
      setNotice(null);
      const res = await runToolJob(tool.id, payload, ac.signal);
      if (runSeqRef.current !== seq) return;
      setRunning(false);
      applyRunResult(res);
    },
    [applyRunResult, copy, running, tool.id, values],
  );

  return {
    values,
    errors,
    estimate,
    estimating,
    running,
    notice,
    setNotice,
    setField,
    estimateCredits,
    cancelRun,
    submitRun: () => execute(values, true),
    retryJob: (inputJson: Readonly<Record<string, unknown>>) => execute(inputJson, false),
  };
}
