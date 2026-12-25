"use client";

import { Button, Field, Input, Notice, Select } from "../../components/ui";
import type { Locale } from "../../lib/locale";
import type { ProjectColorSpace, ProjectSampleRate } from "./projects-api";
import type { ProjectsCopy } from "./projects-copy";
import type { TemplateProjectSeed } from "./templates-api";

export function ProjectLimitNotice({
  locale,
  copy,
}: {
  readonly locale: Locale;
  readonly copy: ProjectsCopy;
}) {
  return (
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
  );
}

export const ASPECT_PRESETS = [
  { value: "1920x1080", width: 1920, height: 1080, label: "16:9 — 1920×1080" },
  { value: "1080x1920", width: 1080, height: 1920, label: "9:16 — 1080×1920" },
  { value: "1080x1080", width: 1080, height: 1080, label: "1:1 — 1080×1080" },
] as const;

export function resolvePresetDims(seed: TemplateProjectSeed): string | null {
  const dims = `${seed.widthPx}x${seed.heightPx}`;
  return ASPECT_PRESETS.some((p) => p.value === dims) ? dims : null;
}

const SUPPORTED_FPS = [24, 25, 30, 50, 60] as const;

export function resolveSeedFps(seed: TemplateProjectSeed): number | null {
  if (seed.fpsNum <= 0 || seed.fpsDen <= 0) return null;
  const rounded = Math.round(seed.fpsNum / seed.fpsDen);
  return (SUPPORTED_FPS as readonly number[]).includes(rounded) ? rounded : null;
}

export function ProjectWizardForm(props: {
  readonly copy: ProjectsCopy;
  readonly title: string;
  readonly aspect: string;
  readonly fpsNum: number;
  readonly colorSpace: ProjectColorSpace;
  readonly sampleRate: ProjectSampleRate;
  readonly error: string | null;
  readonly busy: boolean;
  readonly onTitleChange: (value: string) => void;
  readonly onAspectChange: (value: string) => void;
  readonly onFpsChange: (value: number) => void;
  readonly onColorSpaceChange: (value: ProjectColorSpace) => void;
  readonly onSampleRateChange: (value: ProjectSampleRate) => void;
  readonly onSubmit: (event: React.FormEvent) => void;
}) {
  const { copy } = props;
  return (
    <form
      onSubmit={props.onSubmit}
      className="flex flex-col gap-4 border-2 border-border bg-paper-raised p-6"
    >
      <Field label={copy.titleLabel} required error={props.error}>
        <Input
          value={props.title}
          maxLength={200}
          placeholder={copy.titlePlaceholder}
          onChange={(event) => props.onTitleChange(event.target.value)}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={copy.aspectLabel}>
          <Select
            value={props.aspect}
            onChange={(event) => props.onAspectChange(event.target.value)}
          >
            {ASPECT_PRESETS.map((preset) => (
              <option key={preset.value} value={preset.value}>
                {preset.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={copy.fpsLabel}>
          <Select
            value={String(props.fpsNum)}
            onChange={(event) => props.onFpsChange(Number(event.target.value))}
          >
            {SUPPORTED_FPS.map((fps) => (
              <option key={fps} value={String(fps)}>
                {fps} fps
              </option>
            ))}
          </Select>
        </Field>
        <Field label={copy.colorSpaceLabel}>
          <Select
            value={props.colorSpace}
            onChange={(event) => props.onColorSpaceChange(event.target.value as ProjectColorSpace)}
          >
            <option value="rec709">Rec.709</option>
            <option value="bt2020_pq">BT.2020 PQ</option>
            <option value="bt2020_hlg">BT.2020 HLG</option>
          </Select>
        </Field>
        <Field label={copy.sampleRateLabel}>
          <Select
            value={String(props.sampleRate)}
            onChange={(event) =>
              props.onSampleRateChange(Number(event.target.value) as ProjectSampleRate)
            }
          >
            <option value="44100">44,100 Hz</option>
            <option value="48000">48,000 Hz</option>
            <option value="96000">96,000 Hz</option>
          </Select>
        </Field>
      </div>
      <div className="flex flex-wrap justify-end gap-2 pt-2">
        <Button type="submit" disabled={props.busy}>
          {props.busy ? copy.creating : copy.create}
        </Button>
      </div>
    </form>
  );
}
