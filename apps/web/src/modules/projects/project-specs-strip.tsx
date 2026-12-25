"use client";

import type { WorkspaceProjectSummary } from "./projects-api";
import type { ProjectsCopy } from "./projects-copy";

function formatSpecs(project: WorkspaceProjectSummary) {
  const fps =
    project.fpsNum && project.fpsDen ? `${Math.round(project.fpsNum / project.fpsDen)} fps` : "—";
  const dims = project.width && project.height ? `${project.width}×${project.height}` : "—";
  return { fps, dims, color: project.colorSpace ?? "—", rev: project.timelineRev ?? 0 };
}

export function ProjectSpecsStrip({
  project,
  copy,
}: {
  readonly project: WorkspaceProjectSummary;
  readonly copy: ProjectsCopy;
}) {
  const s = formatSpecs(project);
  const items = [
    {
      label: copy.aspectLabel,
      value: s.dims,
      cls: "font-mono text-body font-bold text-ink tabular-nums",
    },
    {
      label: copy.fpsLabel,
      value: s.fps,
      cls: "font-mono text-body font-bold text-ink tabular-nums",
    },
    {
      label: copy.colorSpaceLabel,
      value: s.color,
      cls: "font-mono text-body font-bold uppercase text-ink",
    },
    {
      label: copy.revisionLabel,
      value: String(s.rev),
      cls: "font-mono text-body font-bold text-ink tabular-nums",
    },
  ];
  return (
    <section
      aria-label={copy.detailSpecsTitle}
      className="grid grid-cols-2 gap-3 border-2 border-border bg-paper-raised p-5 sm:grid-cols-4"
    >
      {items.map((item) => (
        <div key={item.label} className="flex flex-col gap-0.5">
          <span className="text-label text-ink-muted">{item.label}</span>
          <span className={item.cls}>{item.value}</span>
        </div>
      ))}
    </section>
  );
}
