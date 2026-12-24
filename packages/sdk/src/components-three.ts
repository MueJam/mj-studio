// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: bounded AST/validator helpers keep invariants co-located
export const MAX_THREE_MESHES = 64;
export const MAX_THREE_LIGHTS = 8;
export const MAX_THREE_SCENE_DEPTH = 4;

export const THREE_PRIMITIVES = ["box", "sphere", "plane", "torus", "cylinder", "cone"] as const;
export type ThreePrimitiveType = (typeof THREE_PRIMITIVES)[number];

export const THREE_LIGHT_TYPES = ["ambient", "directional", "point"] as const;
export type ThreeLightType = (typeof THREE_LIGHT_TYPES)[number];

export type Vec3 = readonly [number, number, number];
const HEX_COLOR = /^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const SAFE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export interface ThreeMaterialSpec {
  readonly color?: string;
  readonly emissive?: string;
  readonly metalness?: number;
  readonly roughness?: number;
  readonly opacity?: number;
  readonly transparent?: boolean;
  readonly wireframe?: boolean;
}

export interface ThreeMeshSpec {
  readonly id?: string;
  readonly type: ThreePrimitiveType;
  readonly position?: Vec3;
  readonly rotationDeg?: Vec3;
  readonly spinDegPerFrame?: Vec3;
  readonly scale?: Vec3;
  readonly size?: number;
  readonly width?: number;
  readonly height?: number;
  readonly depth?: number;
  readonly radius?: number;
  readonly tube?: number;
  readonly segments?: number;
  readonly material?: ThreeMaterialSpec;
}

export interface ThreeLightSpec {
  readonly type: ThreeLightType;
  readonly color?: string;
  readonly intensity?: number;
  readonly position?: Vec3;
}

export interface ThreeCameraSpec {
  readonly fovDeg?: number;
  readonly position?: Vec3;
  readonly lookAt?: Vec3;
  readonly near?: number;
  readonly far?: number;
}

export interface ThreeSceneSpec {
  readonly background?: string;
  readonly camera?: ThreeCameraSpec;
  readonly lights?: readonly ThreeLightSpec[];
  readonly meshes?: readonly ThreeMeshSpec[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function finite(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function validVec3(value: unknown): value is Vec3 {
  return (
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((item) => typeof item === "number" && Number.isFinite(item))
  );
}

function validateMesh(mesh: unknown, index: number, errors: string[]): void {
  const path = `threeScene.meshes[${index}]`;
  if (!isRecord(mesh)) {
    errors.push(`${path} must be an object.`);
    return;
  }
  if (
    typeof mesh.type !== "string" ||
    !(THREE_PRIMITIVES as readonly string[]).includes(mesh.type)
  ) {
    errors.push(`${path}.type is not a supported primitive.`);
  }
  if (mesh.id !== undefined && (typeof mesh.id !== "string" || !SAFE_ID.test(mesh.id))) {
    errors.push(`${path}.id is invalid.`);
  }
  for (const field of ["position", "rotationDeg", "spinDegPerFrame", "scale"] as const) {
    if (mesh[field] !== undefined && !validVec3(mesh[field])) {
      errors.push(`${path}.${field} must be a 3-number tuple.`);
    }
  }
  for (const field of ["size", "width", "height", "depth", "radius", "tube"] as const) {
    if (mesh[field] !== undefined) {
      const value = mesh[field];
      if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
        errors.push(`${path}.${field} must be finite and > 0.`);
      }
    }
  }
  if (mesh.segments !== undefined) {
    const seg = mesh.segments;
    if (typeof seg !== "number" || !Number.isSafeInteger(seg) || seg < 3 || seg > 256) {
      errors.push(`${path}.segments must be an integer in 3..256.`);
    }
  }
  if (mesh.material !== undefined) validateMaterial(mesh.material, `${path}.material`, errors);
}

function validateMaterial(material: unknown, path: string, errors: string[]): void {
  if (!isRecord(material)) {
    errors.push(`${path} must be an object.`);
    return;
  }
  for (const field of ["color", "emissive"] as const) {
    if (material[field] !== undefined) {
      const value = material[field];
      if (typeof value !== "string" || !HEX_COLOR.test(value)) {
        errors.push(`${path}.${field} must be a #RRGGBB or #RRGGBBAA color.`);
      }
    }
  }
  for (const field of ["metalness", "roughness", "opacity"] as const) {
    if (material[field] !== undefined) {
      const value = material[field];
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
        errors.push(`${path}.${field} must be in [0, 1].`);
      }
    }
  }
  for (const field of ["transparent", "wireframe"] as const) {
    if (material[field] !== undefined && typeof material[field] !== "boolean") {
      errors.push(`${path}.${field} must be boolean.`);
    }
  }
}

function validateLight(light: unknown, index: number, errors: string[]): void {
  const path = `threeScene.lights[${index}]`;
  if (!isRecord(light)) {
    errors.push(`${path} must be an object.`);
    return;
  }
  if (
    typeof light.type !== "string" ||
    !(THREE_LIGHT_TYPES as readonly string[]).includes(light.type)
  ) {
    errors.push(`${path}.type is not a supported light type.`);
  }
  if (typeof light.color === "string" && !HEX_COLOR.test(light.color)) {
    errors.push(`${path}.color must be a hex color.`);
  }
  if (
    light.intensity !== undefined &&
    (typeof light.intensity !== "number" ||
      !Number.isFinite(light.intensity) ||
      light.intensity < 0)
  ) {
    errors.push(`${path}.intensity must be finite and >= 0.`);
  }
  if (light.position !== undefined && !validVec3(light.position)) {
    errors.push(`${path}.position must be a 3-number tuple.`);
  }
}

function validateCamera(camera: unknown, errors: string[]): void {
  if (camera === undefined) return;
  if (!isRecord(camera)) {
    errors.push("threeScene.camera must be an object.");
    return;
  }
  for (const field of ["position", "lookAt"] as const) {
    if (camera[field] !== undefined && !validVec3(camera[field])) {
      errors.push(`threeScene.camera.${field} must be a 3-number tuple.`);
    }
  }
  for (const field of ["fovDeg", "near", "far"] as const) {
    if (camera[field] !== undefined) {
      const value = camera[field];
      if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
        errors.push(`threeScene.camera.${field} must be finite and > 0.`);
      }
    }
  }
}

/** Validates a declarative three.js scene spec (no DOM/GL objects, pure JSON). */
export function validateThreeScene(
  scene: unknown,
): { readonly ok: true } | { readonly ok: false; readonly errors: readonly string[] } {
  const errors: string[] = [];
  if (!isRecord(scene)) {
    return { ok: false, errors: ["threeScene must be an object."] };
  }
  if (scene.background !== undefined) {
    if (typeof scene.background !== "string" || !HEX_COLOR.test(scene.background)) {
      errors.push("threeScene.background must be a hex color.");
    }
  }
  validateCamera(scene.camera, errors);
  if (scene.lights !== undefined) {
    if (!Array.isArray(scene.lights) || scene.lights.length > MAX_THREE_LIGHTS) {
      errors.push(`threeScene.lights must be an array of <= ${MAX_THREE_LIGHTS} lights.`);
    } else {
      scene.lights.forEach((light, index) => {
        validateLight(light, index, errors);
      });
    }
  }
  if (scene.meshes !== undefined) {
    if (!Array.isArray(scene.meshes) || scene.meshes.length > MAX_THREE_MESHES) {
      errors.push(`threeScene.meshes must be an array of <= ${MAX_THREE_MESHES} meshes.`);
    } else {
      scene.meshes.forEach((mesh, index) => {
        validateMesh(mesh, index, errors);
      });
    }
  }
  return errors.length === 0 ? { ok: true } : { ok: false, errors };
}

/** Normalizes defaults for a validated declarative 3D scene. */
export function normalizeThreeScene(scene: ThreeSceneSpec): ThreeSceneSpec {
  const camera = scene.camera ?? {};
  const lights =
    scene.lights !== undefined && scene.lights.length > 0
      ? scene.lights
      : [
          { type: "ambient" as const, intensity: 0.6 },
          { type: "directional" as const, intensity: 1.4, position: [4, 6, 8] as Vec3 },
        ];
  return {
    background: scene.background ?? "#111113",
    camera: {
      fovDeg: finite(camera.fovDeg, 45),
      position: validVec3(camera.position) ? camera.position : ([0, 1.5, 6] as Vec3),
      lookAt: validVec3(camera.lookAt) ? camera.lookAt : ([0, 0, 0] as Vec3),
      near: finite(camera.near, 0.1),
      far: finite(camera.far, 100),
    },
    lights,
    meshes: (scene.meshes ?? []).map((mesh) => ({
      ...mesh,
      position: validVec3(mesh.position) ? mesh.position : ([0, 0, 0] as Vec3),
      rotationDeg: validVec3(mesh.rotationDeg) ? mesh.rotationDeg : ([0, 0, 0] as Vec3),
      spinDegPerFrame: validVec3(mesh.spinDegPerFrame) ? mesh.spinDegPerFrame : ([0, 0, 0] as Vec3),
      scale: validVec3(mesh.scale) ? mesh.scale : ([1, 1, 1] as Vec3),
      material: {
        color: mesh.material?.color ?? "#4300DB",
        metalness: finite(mesh.material?.metalness, 0.2),
        roughness: finite(mesh.material?.roughness, 0.4),
        opacity: finite(mesh.material?.opacity, 1),
        transparent: mesh.material?.transparent ?? false,
        wireframe: mesh.material?.wireframe ?? false,
        ...(mesh.material?.emissive !== undefined ? { emissive: mesh.material.emissive } : {}),
      },
    })),
  };
}
