// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: bounded AST/validator helpers keep invariants co-located
import { normalizeThreeScene, type ThreeSceneSpec } from "@muejam/sdk";
import { useEffect, useRef, useState } from "react";
import {
  AmbientLight,
  BoxGeometry,
  type BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DirectionalLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Scene,
  SphereGeometry,
  TorusGeometry,
  WebGLRenderer,
} from "three";

function geometryForMesh(mesh: NonNullable<ThreeSceneSpec["meshes"]>[number]): BufferGeometry {
  const size = mesh.size ?? 1;
  switch (mesh.type) {
    case "box":
      return new BoxGeometry(mesh.width ?? size, mesh.height ?? size, mesh.depth ?? size);
    case "sphere":
      return new SphereGeometry(mesh.radius ?? size / 2, mesh.segments ?? 32, mesh.segments ?? 32);
    case "plane":
      return new PlaneGeometry(mesh.width ?? size * 2, mesh.height ?? size * 2);
    case "torus":
      return new TorusGeometry(mesh.radius ?? size / 2, mesh.tube ?? 0.25, 16, mesh.segments ?? 32);
    case "cylinder":
      return new CylinderGeometry(
        mesh.radius ?? 0.5,
        mesh.radius ?? 0.5,
        mesh.height ?? size,
        mesh.segments ?? 24,
      );
    case "cone":
      return new ConeGeometry(mesh.radius ?? 0.5, mesh.height ?? size, mesh.segments ?? 24);
  }
}

function buildScene(
  spec: ThreeSceneSpec,
  frame: number,
): { scene: Scene; camera: PerspectiveCamera } {
  const scene = new Scene();
  if (spec.background !== undefined) scene.background = new Color(spec.background);
  const cameraSpec = spec.camera ?? {};
  const camera = new PerspectiveCamera(
    cameraSpec.fovDeg ?? 45,
    16 / 9,
    cameraSpec.near ?? 0.1,
    cameraSpec.far ?? 100,
  );
  const cameraPos = cameraSpec.position ?? [0, 1.5, 6];
  camera.position.set(cameraPos[0], cameraPos[1], cameraPos[2]);
  const target = cameraSpec.lookAt ?? [0, 0, 0];
  camera.lookAt(target[0], target[1], target[2]);
  for (const light of spec.lights ?? []) {
    if (light.type === "ambient") {
      scene.add(new AmbientLight(light.color ?? "#ffffff", light.intensity ?? 0.6));
    } else if (light.type === "directional") {
      const directional = new DirectionalLight(light.color ?? "#ffffff", light.intensity ?? 1.4);
      const pos = light.position ?? [4, 6, 8];
      directional.position.set(pos[0], pos[1], pos[2]);
      scene.add(directional);
    } else {
      const point = new PointLight(light.color ?? "#ffffff", light.intensity ?? 1);
      const pos = light.position ?? [2, 2, 2];
      point.position.set(pos[0], pos[1], pos[2]);
      scene.add(point);
    }
  }
  for (const meshSpec of spec.meshes ?? []) {
    const materialSpec = meshSpec.material ?? {};
    const material = new MeshStandardMaterial({
      color: materialSpec.color ?? "#4300DB",
      metalness: materialSpec.metalness ?? 0.2,
      roughness: materialSpec.roughness ?? 0.4,
      transparent: materialSpec.transparent ?? false,
      opacity: materialSpec.opacity ?? 1,
      wireframe: materialSpec.wireframe ?? false,
      ...(materialSpec.emissive !== undefined ? { emissive: materialSpec.emissive } : {}),
    });
    const geometry = geometryForMesh(meshSpec);
    const mesh = new Mesh(geometry, material);
    const pos = meshSpec.position ?? [0, 0, 0];
    const rot = meshSpec.rotationDeg ?? [0, 0, 0];
    const spin = meshSpec.spinDegPerFrame ?? [0, 0, 0];
    const scale = meshSpec.scale ?? [1, 1, 1];
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.rotation.set(
      ((rot[0] + spin[0] * frame) * Math.PI) / 180,
      ((rot[1] + spin[1] * frame) * Math.PI) / 180,
      ((rot[2] + spin[2] * frame) * Math.PI) / 180,
    );
    mesh.scale.set(scale[0], scale[1], scale[2]);
    scene.add(mesh);
  }
  return { scene, camera };
}

function disposeScene(scene: Scene): void {
  scene.traverse((object) => {
    if (object instanceof Mesh) {
      object.geometry.dispose();
      const material = object.material;
      if (Array.isArray(material)) for (const item of material) item.dispose();
      else material.dispose();
    }
  });
}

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
