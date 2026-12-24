import { useEffect, useRef } from "react";
import type { TimelineDiffPlan } from "./diff-types";

export function DiffMiniTimeline({ plan }: { readonly plan: TimelineDiffPlan }) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (canvas === null || ctx === null || ctx === undefined) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const tracks = plan.previewTimeline.tracks;
    if (tracks.length === 0) return;
    const maxFlicks = Math.max(1, plan.previewTimeline.durationFlicks);
    const rowH = Math.max(10, Math.floor((h - 8) / tracks.length));
    tracks.forEach((track, idx) => {
      const y = 4 + idx * rowH;
      for (const item of track.items) {
        const x = (item.startFlicks / maxFlicks) * w;
        const bw = Math.max(3, (item.durationFlicks / maxFlicks) * w);
        const touched = plan.rows.some((r) => r.clipId === item.id);
        ctx.fillStyle = touched ? "#4300db" : "rgba(120, 125, 138, 0.55)";
        ctx.fillRect(x, y + 1, bw, Math.max(4, rowH - 3));
      }
    });
    for (const intent of plan.intents.slice(0, 64)) {
      const x = (intent.startFlicks / maxFlicks) * w;
      const bw = Math.max(4, (intent.durationFlicks / maxFlicks) * w);
      ctx.strokeStyle = "#d97706";
      ctx.setLineDash([4, 2]);
      ctx.strokeRect(x, 3, bw, h - 6);
    }
    ctx.setLineDash([]);
  }, [plan]);

  return (
    <canvas
      ref={ref}
      width={440}
      height={96}
      className="studio-diff__canvas"
      role="img"
      aria-label="Visual timeline diff preview"
      data-testid="diff-mini-timeline"
    />
  );
}
