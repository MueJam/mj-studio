import { useEffect, useRef } from "react";
import { StagePlaybackEngine } from "../viewport/stage-playback-engine";
import { ViewportGizmoController } from "../viewport/viewport-gizmo";
import type { UseStageEnginesParams } from "./stage-engines-types";

export type { UseStageEnginesParams } from "./stage-engines-types";

/** Thin hook (`<= 60` LOC) binding main-thread stage playback + `<canvas>` gizmo. */
export function useStageEngines(p: UseStageEnginesParams): void {
  const engineRef = useRef<StagePlaybackEngine | null>(null);
  const gizmoRef = useRef<ViewportGizmoController | null>(null);
  const refs = useRef(p);
  refs.current = p;
  const { videoCanvasRef, gizmoCanvasRef, driftRef, bridge, stageWidthPx, stageHeightPx } = p;

  useEffect(() => {
    const video = videoCanvasRef.current;
    if (video === null) return;
    const engine = new StagePlaybackEngine({
      canvas: video,
      bridge,
      model: refs.current.model,
      binItems: refs.current.binItems,
      driftEl: driftRef.current,
    });
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, [videoCanvasRef, driftRef, bridge, stageWidthPx, stageHeightPx]);

  useEffect(() => {
    engineRef.current?.updateScene(refs.current.model, refs.current.binItems);
  }, [p.model, p.binItems]);

  useEffect(() => {
    const overlay = gizmoCanvasRef.current;
    if (overlay === null) return;
    const gizmo = new ViewportGizmoController({
      canvas: overlay,
      onCommitTransform: (id, next) => refs.current.onCommitTransform(id, next),
      onAnnounce: (msg) => refs.current.onAnnounce(msg),
    });
    gizmoRef.current = gizmo;
    return () => {
      gizmo.dispose();
      gizmoRef.current = null;
    };
  }, [gizmoCanvasRef, stageWidthPx, stageHeightPx]);

  useEffect(() => {
    gizmoRef.current?.updateSelection(
      refs.current.selectedTrack,
      refs.current.selectedItem,
      refs.current.binItems,
    );
  }, [p.selectedTrack, p.selectedItem, p.binItems, stageWidthPx, stageHeightPx]);
}
