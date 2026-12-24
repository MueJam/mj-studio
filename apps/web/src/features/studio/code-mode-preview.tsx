import type { ComponentDefinition } from "@muejam/sdk";
import { lazy, Suspense, useState } from "react";

const LazyComponentRenderer = lazy(async () => {
  const mod = await import("../components/component-renderer");
  return { default: mod.ComponentRenderer };
});

export function ComponentPreview({
  definition,
  library,
}: {
  definition: ComponentDefinition;
  library: readonly ComponentDefinition[];
}) {
  const [frame, setFrame] = useState(0);
  const maxFrame = Math.max(0, definition.durationInFrames - 1);
  return (
    <figure className="code-preview-card">
      <div className="code-preview-card__canvas">
        <Suspense fallback={<span className="code-preview-card__loading">Loading preview…</span>}>
          <LazyComponentRenderer
            definition={definition}
            frame={Math.min(frame, maxFrame)}
            library={library}
          />
        </Suspense>
      </div>
      <figcaption className="code-preview-card__meta">
        <strong>{definition.name}</strong>
        <span>
          {definition.widthPx}×{definition.heightPx} · {definition.durationInFrames} frames
        </span>
        <input
          type="range"
          aria-label={`Preview frame for ${definition.name}`}
          min={0}
          max={maxFrame}
          value={Math.min(frame, maxFrame)}
          onChange={(event) => setFrame(Number(event.target.value))}
        />
      </figcaption>
    </figure>
  );
}
