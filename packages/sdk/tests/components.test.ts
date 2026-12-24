import { describe, expect, it } from "vitest";
import {
  AbsoluteFill,
  Circle,
  ComponentRef,
  createDeltaBundle,
  defineComponent,
  evaluateComposition,
  Group,
  interpolate,
  Keyframes,
  Rect,
  type RenderNode,
  revisionNumber,
  Sequence,
  spring,
  Text,
  ThreeScene,
  TrackKind,
  TransactionActor,
  TransactionBuilder,
  trackId,
  transactionId,
  validateComponentDefinition,
  validateComponentLibrary,
  validateDeltaBundle,
  validateThreeScene,
} from "../src";

function findNode(nodes: readonly RenderNode[], id: string): RenderNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const nested = findNode(node.children, id);
    if (nested !== undefined) return nested;
  }
  return undefined;
}

function titleComponent() {
  return defineComponent({
    id: "title-card",
    name: "Title Card",
    widthPx: 1280,
    heightPx: 720,
    durationInFrames: 90,
    root: AbsoluteFill({
      props: { fill: "#111113" },
      children: [
        Rect({
          id: "bg",
          props: { x: 60, y: 60, width: 1160, height: 600, fill: "#f6f0e6", cornerRadius: 24 },
        }),
        Sequence({
          from: 10,
          durationInFrames: 70,
          children: [
            Text({
              id: "headline",
              props: {
                x: 640,
                y: 340,
                align: "center",
                fontFamily: "Inter",
                fontSizePx: 72,
                fill: "#1b1714",
                text: { $prop: "title" },
                opacity: 0,
              },
              animations: {
                opacity: Keyframes([
                  { frame: 0, value: 0, easing: "easeOut" },
                  { frame: 12, value: 1 },
                ]),
                y: Keyframes([
                  { frame: 0, value: 370 },
                  { frame: 12, value: 340, easing: "easeOut" },
                ]),
              },
            }),
          ],
        }),
        Circle({ id: "dot", props: { cx: 640, cy: 500, r: 10, fill: "#4300db" } }),
      ],
    }),
  });
}

describe("SDK component/composition AST", () => {
  it("builds, validates and evaluates bindings + keyframes deterministically", () => {
    const def = titleComponent();
    expect(validateComponentDefinition(def)).toEqual({ ok: true });
    expect(def.fpsNum).toBe(30);

    const scene = evaluateComposition(def, { frame: 22, props: { title: "Hello Muejam" } });
    expect(scene.widthPx).toBe(1280);
    expect(scene.children[0]?.type).toBe("group");
    expect(scene.children[0]?.type).toBe("group");
    const text = findNode(scene.children, "headline");
    expect(text?.type).toBe("text");
    expect(text?.text).toBe("Hello Muejam");
    expect(text?.opacityNorm).toBe(1);
    expect(text?.yPx).toBe(340);
    expect(text?.fill).toBe("#1b1714");

    const early = evaluateComposition(def, { frame: 10, props: { title: "Hello" } });
    const earlyText = findNode(early.children, "headline");
    expect(earlyText?.opacityNorm).toBe(0);
    expect(earlyText?.yPx).toBe(370);

    const beforeSequence = evaluateComposition(def, { frame: 5, props: { title: "Hello" } });
    expect(findNode(beforeSequence.children, "headline")).toBeUndefined();

    expect(JSON.stringify(scene)).toBe(
      JSON.stringify(evaluateComposition(def, { frame: 22, props: { title: "Hello Muejam" } })),
    );
    expect(Object.isFrozen(def)).toBe(true);
  });

  it("supports nested reusable components and rejects cycles/missing refs", () => {
    const badge = defineComponent({
      id: "badge",
      name: "Badge",
      widthPx: 300,
      heightPx: 80,
      durationInFrames: 30,
      root: Group({
        props: { x: 0, y: 0, width: 300, height: 80 },
        children: [Rect({ props: { width: 300, height: 80, fill: "#4300db" } })],
      }),
    });
    const host = defineComponent({
      id: "host",
      name: "Host",
      widthPx: 300,
      heightPx: 80,
      durationInFrames: 30,
      root: AbsoluteFill({
        children: [ComponentRef("badge")],
      }),
    });
    const bad = defineComponent({
      id: "bad-ref",
      name: "Bad",
      widthPx: 300,
      heightPx: 80,
      durationInFrames: 30,
      root: AbsoluteFill({ children: [ComponentRef("missing")] }),
    });
    expect(validateComponentLibrary([badge, host])).toEqual({ ok: true });
    expect(validateComponentLibrary([badge, host, bad]).ok).toBe(false);

    const scene = evaluateComposition(host, { frame: 0, library: [badge, host] });
    expect(scene.children[0]?.children.length).toBeGreaterThan(0);
  });

  it("validates malformed trees and unsafe props", () => {
    const bad = {
      schemaVersion: 1,
      id: "bad",
      name: "Bad",
      widthPx: 100,
      heightPx: 100,
      fpsNum: 30,
      fpsDen: 1,
      durationInFrames: 30,
      root: {
        type: "rect",
        props: { src: "https://evil.example/x.png" },
        children: [{ type: "text", props: { text: "nope" } }],
      },
    };
    const result = validateComponentDefinition(bad as never);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.some((error) => error.includes("cannot have children"))).toBe(true);
    }
    expect(
      validateComponentLibrary([
        { ...titleComponent(), id: "dup" },
        { ...titleComponent(), id: "dup" },
      ]).ok,
    ).toBe(false);
  });

  it("evaluates math helpers (interpolate, easing, spring, color keyframes)", () => {
    expect(interpolate(5, [0, 10], [0, 100])).toBe(50);
    expect(interpolate(-5, [0, 10], [0, 100])).toBe(0);
    expect(interpolate(15, [0, 10], [0, 100])).toBe(100);
    expect(interpolate(5, [0, 10], [0, 100], { extrapolateRight: "extend" })).toBe(50);
    expect(spring({ frame: 0, fps: 30 })).toBe(0);
    expect(spring({ frame: 30, fps: 30 })).toBeGreaterThan(0.9);
    const colorDef = defineComponent({
      id: "color-anim",
      name: "Color",
      widthPx: 100,
      heightPx: 100,
      durationInFrames: 30,
      root: Rect({
        props: { width: 100, height: 100, fill: "#000000" },
        animations: {
          fill: Keyframes([
            { frame: 0, value: "#000000" },
            { frame: 10, value: "#ffffff" },
          ]),
        },
      }),
    });
    const scene = evaluateComposition(colorDef, { frame: 5 });
    expect(scene.children[0]?.fill).toBe("#808080");
  });

  it("includes declarative three.js scenes in the validated AST and DeltaBundle", () => {
    const scene = {
      background: "#101014",
      camera: { fovDeg: 40, position: [0, 2, 6] as [number, number, number] },
      lights: [{ type: "ambient" as const, intensity: 0.7 }],
      meshes: [
        {
          id: "cube",
          type: "box" as const,
          size: 1.5,
          spinDegPerFrame: [0.5, 1, 0] as [number, number, number],
          material: { color: "#4300db", metalness: 0.4, roughness: 0.3 },
        },
      ],
    };
    expect(validateThreeScene(scene)).toEqual({ ok: true });
    expect(validateThreeScene({ meshes: [{ type: "cube" }] }).ok).toBe(false);

    const def = defineComponent({
      id: "three-card",
      name: "3D Card",
      widthPx: 640,
      heightPx: 360,
      durationInFrames: 60,
      root: ThreeScene(scene),
    });
    const render = evaluateComposition(def, { frame: 12 });
    expect(render.children[0]?.type).toBe("three-scene");
    expect(render.children[0]?.threeScene?.meshes?.[0]?.type).toBe("box");

    const tx = new TransactionBuilder({
      txId: transactionId("tx-components"),
      baseRev: revisionNumber(0),
      provenance: { actor: TransactionActor.Agent, label: "component test" },
    }).addTrack(trackId("main"), TrackKind.Main, "Main");
    const bundle = createDeltaBundle({
      bundleId: transactionId("bundle-components"),
      baseRev: revisionNumber(0),
      mode: "propose",
      transactions: [tx.build()],
      components: [def],
    });
    expect(bundle.components?.[0]?.id).toBe("three-card");
    expect(validateDeltaBundle(bundle)).toEqual({ ok: true });
    expect(Object.isFrozen(bundle.components?.[0])).toBe(true);
  });
});
