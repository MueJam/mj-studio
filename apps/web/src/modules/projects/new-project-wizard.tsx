"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Notice } from "../../components/ui";
import { getAnalyticsClient } from "../../lib/analytics";
import type { Locale } from "../../lib/locale";
import {
  ASPECT_PRESETS,
  ProjectWizardForm,
  resolvePresetDims,
  resolveSeedFps,
} from "./project-wizard-form";
import {
  createWorkspaceProject,
  type ProjectColorSpace,
  type ProjectSampleRate,
} from "./projects-api";
import { getProjectsCopy } from "./projects-copy";
import { useTemplate } from "./templates-api";

export function NewProjectWizard({
  locale,
  templateId,
}: {
  readonly locale: Locale;
  readonly templateId?: string | undefined;
}) {
  const copy = getProjectsCopy(locale);
  const router = useRouter();
  const appliedRef = useRef<string | null>(null);
  const [title, setTitle] = useState("");
  const [aspect, setAspect] = useState("1920x1080");
  const [fpsNum, setFpsNum] = useState(30);
  const [colorSpace, setColorSpace] = useState<ProjectColorSpace>("rec709");
  const [sampleRate, setSampleRate] = useState<ProjectSampleRate>(48000);
  const [templateNotice, setTemplateNotice] = useState<{
    readonly tone: "info" | "warning";
    readonly text: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [limitReached, setLimitReached] = useState(false);
  const [busy, setBusy] = useState(false);

  function applyTemplateResult(res: Awaited<ReturnType<typeof useTemplate>>) {
    if (res.kind === "unauthenticated") return window.location.assign(`/${locale}/sign-in`);
    if (res.kind !== "ok") {
      setTemplateNotice({ tone: "warning", text: copy.templateUnavailableNotice });
      return;
    }
    setTitle(res.projectPayload.title);
    const dims = resolvePresetDims(res.projectPayload);
    if (dims) setAspect(dims);
    const fps = resolveSeedFps(res.projectPayload);
    if (fps) setFpsNum(fps);
    setTemplateNotice({ tone: "info", text: copy.templateSeedNotice(res.template.name) });
  }

  useEffect(() => {
    if (!templateId || appliedRef.current === templateId) return;
    appliedRef.current = templateId;
    let active = true;
    void useTemplate(templateId).then((res) => {
      if (active) applyTemplateResult(res);
    });
    return () => {
      active = false;
    };
  });

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) return setError(copy.titleRequired);
    const preset = ASPECT_PRESETS.find((p) => p.value === aspect) ?? ASPECT_PRESETS[0];
    setBusy(true);
    setError(null);
    setLimitReached(false);
    const res = await createWorkspaceProject({
      title: trimmed,
      width: preset.width,
      height: preset.height,
      fpsNum,
      fpsDen: 1,
      colorSpace,
      audioSampleRate: sampleRate,
    });
    setBusy(false);
    if (res.kind === "ok") {
      getAnalyticsClient().track("project_created", { source: "cloud", locale });
      router.push(`/${locale}/projects/${encodeURIComponent(res.project.id)}`);
    } else if (res.kind === "unauthenticated") window.location.assign(`/${locale}/sign-in`);
    else if (res.kind === "limit_reached") setLimitReached(true);
    else setError(copy.errorBody);
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6">
      <Link
        href={`/${locale}/projects`}
        className="mj-focus-ring inline-flex min-h-11 w-fit items-center gap-2 text-small font-semibold text-ink-muted no-underline hover:text-ink"
      >
        <ArrowLeft aria-hidden="true" className="size-4 rtl:rotate-180" />
        {copy.backToProjects}
      </Link>
      {templateNotice ? <Notice tone={templateNotice.tone}>{templateNotice.text}</Notice> : null}
      {limitReached ? (
        <Notice
          tone="warning"
          title={copy.limitTitle}
          action={
            <a
              href={`/${locale}/pricing`}
              className="mj-focus-ring inline-flex min-h-11 items-center border-2 border-border bg-paper-raised px-4 text-small font-semibold text-ink no-underline hover:bg-paper-deep"
            >
              {copy.upgradeAction}
            </a>
          }
        >
          {copy.limitBody}
        </Notice>
      ) : null}
      <ProjectWizardForm
        copy={copy}
        title={title}
        aspect={aspect}
        fpsNum={fpsNum}
        colorSpace={colorSpace}
        sampleRate={sampleRate}
        error={error}
        busy={busy}
        onTitleChange={(val) => {
          setTitle(val);
          if (error) setError(null);
        }}
        onAspectChange={setAspect}
        onFpsChange={setFpsNum}
        onColorSpaceChange={setColorSpace}
        onSampleRateChange={setSampleRate}
        onSubmit={(event) => void handleSubmit(event)}
      />
    </div>
  );
}
