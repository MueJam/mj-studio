/**
 * WGSL shader sources for `WebGpuCompositor` (`T-014`).
 * Synced identically with `math-ref.ts`, `T-007` (`AffineMat3`), and `T-009` (`MTSDF` ABI).
 */

/** Layer compositor shader: Eq. (2) `mat3x3<f32>`, BT.2100 HDR EOTF + tone-map, mask alpha. */
export const LAYER_COMPOSITE_WGSL = /* wgsl */ `
struct LayerUniforms {
  unitQuadToNdc: mat3x3<f32>,
  params0: vec4<f32>, // (opacity, colorMode, toneMapper, hasMask)
  params1: vec4<f32>, // (exposureScale, encodeTargetSrgb, isPremultiplied, 0)
};

@group(0) @binding(0) var<uniform> uLayer: LayerUniforms;
@group(1) @binding(0) var linearSampler: sampler;
@group(1) @binding(1) var srcTex: texture_2d<f32>;
@group(1) @binding(2) var maskTex: texture_2d<f32>;

struct VsOut {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
};

@vertex fn vsMain(@builtin(vertex_index) idx: u32) -> VsOut {
  var unit = array<vec2<f32>, 6>(
    vec2<f32>(0.0, 0.0), vec2<f32>(1.0, 0.0), vec2<f32>(0.0, 1.0),
    vec2<f32>(0.0, 1.0), vec2<f32>(1.0, 0.0), vec2<f32>(1.0, 1.0),
  );
  let p = unit[idx];
  let ndc = uLayer.unitQuadToNdc * vec3<f32>(p.x, p.y, 1.0);
  var out: VsOut;
  out.position = vec4<f32>(ndc.x, ndc.y, 0.0, 1.0);
  out.uv = p;
  return out;
}

fn srgbToLinearChannel(c: f32) -> f32 {
  let v = clamp(c, 0.0, 1.0);
  return select(pow((v + 0.055) / 1.055, 2.4), v / 12.92, v <= 0.04045);
}

fn linearToSrgbChannel(c: f32) -> f32 {
  let v = clamp(c, 0.0, 1.0);
  return select(1.055 * pow(v, 1.0 / 2.4) - 0.055, v * 12.92, v <= 0.0031308);
}

fn decodePqChannel(e: f32) -> f32 {
  let m1 = 2610.0 / 16384.0;
  let m2 = (2523.0 / 4096.0) * 128.0;
  let c1 = 3424.0 / 4096.0;
  let c2 = (2413.0 / 4096.0) * 32.0;
  let c3 = (2392.0 / 4096.0) * 32.0;
  let p = pow(clamp(e, 0.0, 1.0), 1.0 / m2);
  let num = max(p - c1, 0.0);
  let den = max(c2 - c3 * p, 1e-6);
  let nitsNorm = pow(num / den, 1.0 / m1);
  return nitsNorm * (10000.0 / 203.0);
}

fn decodeHlgChannel(e: f32) -> f32 {
  let a = 0.17883277;
  let b = 1.0 - 4.0 * a;
  let c = 0.5 - a * log(4.0 * a);
  let v = clamp(e, 0.0, 1.0);
  let scene = select((exp((v - c) / a) + b) / 12.0, (v * v) / 3.0, v <= 0.5);
  return pow(max(scene, 0.0), 1.2);
}

fn bt2020ToRec709(rgb: vec3<f32>) -> vec3<f32> {
  return max(vec3<f32>(
    1.660491 * rgb.r - 0.587641 * rgb.g - 0.072850 * rgb.b,
    -0.124550 * rgb.r + 1.132900 * rgb.g - 0.008349 * rgb.b,
    -0.018151 * rgb.r - 0.100579 * rgb.g + 1.118730 * rgb.b,
  ), vec3<f32>(0.0));
}

fn toneMapAces(x: f32) -> f32 {
  let v = max(x, 0.0);
  return clamp((v * (2.51 * v + 0.03)) / (v * (2.43 * v + 0.59) + 0.14), 0.0, 1.0);
}

fn hablePartial(x: f32) -> f32 {
  return ((x * (0.15 * x + 0.05) + 0.004) / (x * (0.15 * x + 0.5) + 0.06)) - 0.004 / 0.06;
}

fn toneMapHable(x: f32) -> f32 {
  let v = max(x, 0.0);
  let whiteScale = 1.0 / hablePartial(11.2);
  return clamp(hablePartial(v * 2.0) * whiteScale, 0.0, 1.0);
}

@fragment fn fsMain(in: VsOut) -> @location(0) vec4<f32> {
  let raw = textureSample(srcTex, linearSampler, in.uv);
  let opacity = clamp(uLayer.params0.x, 0.0, 1.0);
  let colorMode = u32(uLayer.params0.y + 0.5);
  let toneMapper = u32(uLayer.params0.z + 0.5);
  let hasMask = uLayer.params0.w > 0.5;
  let exposure = max(uLayer.params1.x, 0.0);
  let encodeTargetSrgb = uLayer.params1.y > 0.5;
  let isPremul = uLayer.params1.z > 0.5;

  var rgb = raw.rgb;
  if (isPremul && raw.a > 1e-6) {
    rgb = rgb / raw.a;
  }

  var outRgb = rgb;
  if (colorMode == 0u) {
    if (!encodeTargetSrgb) {
      outRgb = vec3<f32>(
        srgbToLinearChannel(rgb.r),
        srgbToLinearChannel(rgb.g),
        srgbToLinearChannel(rgb.b),
      );
    }
  } else {
    var lin2020 = rgb;
    if (colorMode == 1u) {
      lin2020 = vec3<f32>(decodePqChannel(rgb.r), decodePqChannel(rgb.g), decodePqChannel(rgb.b));
    } else if (colorMode == 2u) {
      lin2020 = vec3<f32>(decodeHlgChannel(rgb.r), decodeHlgChannel(rgb.g), decodeHlgChannel(rgb.b));
    }
    let lin709 = bt2020ToRec709(lin2020) * exposure;
    if (toneMapper == 1u) {
      outRgb = vec3<f32>(toneMapHable(lin709.r), toneMapHable(lin709.g), toneMapHable(lin709.b));
    } else {
      outRgb = vec3<f32>(toneMapAces(lin709.r), toneMapAces(lin709.g), toneMapAces(lin709.b));
    }
    if (encodeTargetSrgb) {
      outRgb = vec3<f32>(
        linearToSrgbChannel(outRgb.r),
        linearToSrgbChannel(outRgb.g),
        linearToSrgbChannel(outRgb.b),
      );
    }
  }

  var alpha = raw.a * opacity;
  if (hasMask) {
    alpha = alpha * textureSample(maskTex, linearSampler, in.uv).a;
  }
  return vec4<f32>(outRgb * alpha, alpha);
}
`;

/** Fullscreen triangle vertex shader shared by all `JFA+1` render passes. */
const FULLSCREEN_TRI_VS = /* wgsl */ `
@vertex fn vsMain(@builtin(vertex_index) idx: u32) -> @builtin(position) vec4<f32> {
  var pos = array<vec2<f32>, 3>(
    vec2<f32>(-1.0, -1.0),
    vec2<f32>(3.0, -1.0),
    vec2<f32>(-1.0, 3.0),
  );
  return vec4<f32>(pos[idx], 0.0, 1.0);
}
`;

/** Seeds mask boundary pixels into `rgba16uint`: `(seedX, seedY, isSeeded, 0)`. */
export const JFA_SEED_WGSL = /* wgsl */ `
${FULLSCREEN_TRI_VS}
@group(0) @binding(0) var srcMaskTex: texture_2d<f32>;

@fragment fn fsMain(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<u32> {
  let dims = vec2<i32>(textureDimensions(srcMaskTex, 0));
  let p = vec2<i32>(floor(pos.xy));
  let inside = textureLoad(srcMaskTex, p, 0).a >= 0.5;
  let n0 = textureLoad(srcMaskTex, clamp(p + vec2<i32>(1, 0), vec2<i32>(0), dims - vec2<i32>(1)), 0).a >= 0.5;
  let n1 = textureLoad(srcMaskTex, clamp(p + vec2<i32>(-1, 0), vec2<i32>(0), dims - vec2<i32>(1)), 0).a >= 0.5;
  let n2 = textureLoad(srcMaskTex, clamp(p + vec2<i32>(0, 1), vec2<i32>(0), dims - vec2<i32>(1)), 0).a >= 0.5;
  let n3 = textureLoad(srcMaskTex, clamp(p + vec2<i32>(0, -1), vec2<i32>(0), dims - vec2<i32>(1)), 0).a >= 0.5;
  let isBoundary = (inside != n0) || (inside != n1) || (inside != n2) || (inside != n3);
  if (isBoundary) {
    return vec4<u32>(u32(p.x), u32(p.y), 1u, 0u);
  }
  return vec4<u32>(0u, 0u, 0u, 0u);
}
`;

/** One Jump Flood step reading unfilterable `rgba16uint` strictly via `textureLoad`. */
export const JFA_STEP_WGSL = /* wgsl */ `
${FULLSCREEN_TRI_VS}
struct JfaUniforms {
  params: vec4<u32>, // (stepPx, widthPx, heightPx, 0)
};
@group(0) @binding(0) var<uniform> uJfa: JfaUniforms;
@group(0) @binding(1) var prevSeedTex: texture_2d<u32>;

@fragment fn fsMain(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<u32> {
  let dims = vec2<i32>(i32(uJfa.params.y), i32(uJfa.params.z));
  let p = vec2<i32>(floor(pos.xy));
  let stepPx = i32(uJfa.params.x);
  var best = textureLoad(prevSeedTex, p, 0);
  var bestDistSq = select(1e20, dot(vec2<f32>(p) - vec2<f32>(best.xy), vec2<f32>(p) - vec2<f32>(best.xy)), best.z != 0u);

  for (var dy = -1; dy <= 1; dy = dy + 1) {
    for (var dx = -1; dx <= 1; dx = dx + 1) {
      let q = p + vec2<i32>(dx * stepPx, dy * stepPx);
      if (q.x < 0 || q.y < 0 || q.x >= dims.x || q.y >= dims.y) {
        continue;
      }
      let cand = textureLoad(prevSeedTex, q, 0);
      if (cand.z == 0u) {
        continue;
      }
      let diff = vec2<f32>(p) - vec2<f32>(cand.xy);
      let dSq = dot(diff, diff);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = cand;
      }
    }
  }
  return best;
}
`;

/** Resolves signed distance using `srcMaskTex` sign; uniform masks (`seed.z == 0u`) emit 0 or 1 directly. */
export const JFA_RESOLVE_WGSL = /* wgsl */ `
${FULLSCREEN_TRI_VS}
struct ResolveUniforms {
  params: vec4<f32>, // (featherRadiusPx, widthPx, heightPx, 0)
};
@group(0) @binding(0) var<uniform> uResolve: ResolveUniforms;
@group(0) @binding(1) var srcMaskTex: texture_2d<f32>;
@group(0) @binding(2) var seedTex: texture_2d<u32>;

@fragment fn fsMain(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
  let p = vec2<i32>(floor(pos.xy));
  let inside = textureLoad(srcMaskTex, p, 0).a >= 0.5;
  let seed = textureLoad(seedTex, p, 0);
  if (seed.z == 0u) {
    let solid = select(0.0, 1.0, inside);
    return vec4<f32>(solid, solid, solid, solid);
  }
  let radius = max(uResolve.params.x, 1e-4);
  let dist = length(vec2<f32>(p) - vec2<f32>(seed.xy));
  let signedDist = select(-dist, dist, inside);
  let alpha = smoothstep(-radius, radius, signedDist);
  return vec4<f32>(alpha, alpha, alpha, alpha);
}
`;

/** Instanced MTSDF caption shader (`median3` fill + clamped `msd.a` outline + RGBA emoji branch). */
export const CAPTION_MTSDF_WGSL = /* wgsl */ `
struct CaptionUniforms {
  viewportAndOutline: vec4<f32>, // (canvasWidthPx, canvasHeightPx, outlineWidthPx, 0)
  fillColor: vec4<f32>,
  activeColor: vec4<f32>,
  spokenColor: vec4<f32>,
  outlineColor: vec4<f32>,
};

@group(0) @binding(0) var<uniform> uCap: CaptionUniforms;
@group(1) @binding(0) var atlasSampler: sampler;
@group(1) @binding(1) var glyphAtlasTex: texture_2d<f32>;
@group(1) @binding(2) var emojiAtlasTex: texture_2d<f32>;

struct QuadIn {
  @location(0) rectPx: vec4<f32>,   // (xPx, yPx, widthPx, heightPx)
  @location(1) uvRect: vec4<f32>,   // (u0, v0, u1, v1)
  @location(2) meta: vec4<f32>,     // (atlasSource, highlightState, screenPxRange, 0)
};

struct VsOut {
  @builtin(position) position: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) meta: vec4<f32>,
};

@vertex fn vsMain(@builtin(vertex_index) idx: u32, quad: QuadIn) -> VsOut {
  var unit = array<vec2<f32>, 6>(
    vec2<f32>(0.0, 0.0), vec2<f32>(1.0, 0.0), vec2<f32>(0.0, 1.0),
    vec2<f32>(0.0, 1.0), vec2<f32>(1.0, 0.0), vec2<f32>(1.0, 1.0),
  );
  let p = unit[idx];
  let px = quad.rectPx.xy + p * quad.rectPx.zw;
  let ndcX = (px.x / max(uCap.viewportAndOutline.x, 1.0)) * 2.0 - 1.0;
  let ndcY = 1.0 - (px.y / max(uCap.viewportAndOutline.y, 1.0)) * 2.0;
  var out: VsOut;
  out.position = vec4<f32>(ndcX, ndcY, 0.0, 1.0);
  out.uv = mix(quad.uvRect.xy, quad.uvRect.zw, p);
  out.meta = quad.meta;
  return out;
}

fn median3(r: f32, g: f32, b: f32) -> f32 {
  return max(min(r, g), min(max(r, g), b));
}

@fragment fn fsMain(in: VsOut) -> @location(0) vec4<f32> {
  let atlasSource = in.meta.x;
  if (atlasSource >= 0.5) {
    let emoji = textureSample(emojiAtlasTex, atlasSampler, in.uv);
    return vec4<f32>(emoji.rgb * emoji.a, emoji.a);
  }
  let msd = textureSample(glyphAtlasTex, atlasSampler, in.uv);
  let screenPxRange = max(in.meta.z, 1e-4);
  let fillSd = median3(msd.r, msd.g, msd.b);
  let fillAlpha = clamp(screenPxRange * (fillSd - 0.5) + 0.5, 0.0, 1.0);

  let state = u32(in.meta.y + 0.5);
  var fillCol = uCap.fillColor;
  if (state == 1u) {
    fillCol = uCap.activeColor;
  } else if (state == 2u) {
    fillCol = uCap.spokenColor;
  }

  let requestedOutline = uCap.viewportAndOutline.z;
  if (requestedOutline <= 0.0 || screenPxRange < 1.0) {
    let a = fillAlpha * fillCol.a;
    return vec4<f32>(fillCol.rgb * a, a);
  }
  let effectiveOutlinePx = min(requestedOutline, max(0.0, 0.5 * screenPxRange - 0.5));
  let outlineAlpha = clamp(screenPxRange * (msd.a - 0.5) + effectiveOutlinePx + 0.5, 0.0, 1.0);
  let srcA = fillAlpha * fillCol.a;
  let dstA = outlineAlpha * uCap.outlineColor.a;
  let outA = srcA + dstA * (1.0 - srcA);
  let outRgb = fillCol.rgb * srcA + uCap.outlineColor.rgb * dstA * (1.0 - srcA);
  return vec4<f32>(outRgb, outA);
}
`;
