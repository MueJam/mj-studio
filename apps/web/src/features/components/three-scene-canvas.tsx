// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: bounded 3D scene preview glue
import { normalizeThreeScene, type ThreeSceneSpec } from "@muejam/sdk";
import { useEffect, useRef, useState } from "react";
import { WebGLRenderer } from "three";
import { buildScene, disposeScene } from "./three-scene-build";

export interface ThreeSceneCanvasProps {
  readonly scene: ThreeSceneSpec;
  readonly frame: number;
  readonly widthPx: number;
  readonly heightPx: number;
}

/** Renders a validated declarative 3D scene with three.js; WebGL is optional. */
export function ThreeSceneCanvas({ scene, frame, widthPx, heightPx }: ThreeSceneCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    const spec = normalizeThreeScene(scene);
    let renderer: WebGLRenderer;
    try {
      renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false });
    } catch {
      setFailed(true);
      return;
    }
    renderer.setPixelRatio(1);
    renderer.setSize(widthPx, heightPx, false);
    const { scene: threeScene, camera } = buildScene(spec, frame);
    camera.aspect = widthPx / Math.max(1, heightPx);
    camera.updateProjectionMatrix();
    renderer.render(threeScene, camera);
    return () => {
      disposeScene(threeScene);
      renderer.dispose();
    };
  }, [scene, frame, widthPx, heightPx]);

  if (failed) {
    return (
      <div
        className="component-three-fallback"
        role="img"
        aria-label="3D scene preview unavailable"
      >
        3D preview unavailable
      </div>
    );
  }
  return (
    <canvas
      ref={canvasRef}
      className="component-three-canvas"
      width={Math.max(1, Math.round(widthPx))}
      height={Math.max(1, Math.round(heightPx))}
      aria-label="3D scene preview"
    />
  );
}
