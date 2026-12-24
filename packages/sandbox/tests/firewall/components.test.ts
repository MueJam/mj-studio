import { validateDeltaBundle } from "@muejam/sdk";
import { describe, expect, it } from "vitest";
import { createCodeModeFirewall, createLocalSandboxPort } from "../../src/firewall";
import { createSandboxEngine } from "../../src/runtime";
import { makeHostFixture } from "./helpers";

const COMPONENT_SCRIPT = `
const summary = getSummary();
const intro = defineComponent({
  id: "intro-card",
  name: "Intro Card",
  widthPx: 1280,
  heightPx: 720,
  durationInFrames: 60,
  root: AbsoluteFill({
    props: { fill: "#111113" },
    children: [
      ThreeScene({
        scene: {
          background: "#111113",
          meshes: [{ type: "box", size: 1, spinDegPerFrame: [0, 1, 0], material: { color: "#4300db" } }],
        },
      }),
      Text({
        id: "title",
        props: { x: 80, y: 120, text: { $prop: "title" }, fontSizePx: 64, fill: "#f6f0e6", opacity: 0 },
        animations: { opacity: Keyframes([{ frame: 0, value: 0 }, { frame: 12, value: 1 }]) },
      }),
    ],
  }),
});
const tx = new TransactionBuilder({
  txId: transactionId("tx-component-script"),
  baseRev: revisionNumber(summary.revision),
  provenance: { actor: TransactionActor.Agent, label: "component script" },
});
tx.addTrack(trackId("main"), TrackKind.Main, "Main");
const bundle = createDeltaBundle({
  bundleId: transactionId("bundle-component-script"),
  baseRev: revisionNumber(summary.revision),
  mode: mode === "propose" ? ExecuteMode.Propose : ExecuteMode.DryRun,
  transactions: [tx.build()],
  components: [intro],
});
bundle;
`;

describe("Code Mode component authoring inside QuickJS", () => {
  it("lets sandboxed SDK code define components with 2D keyframes and 3D scenes", async () => {
    const engine = await createSandboxEngine();
    engine.warmup();
    const firewall = createCodeModeFirewall({
      host: makeHostFixture({ mode: "dry_run", revision: 3 }),
      executor: createLocalSandboxPort(engine),
    });
    const result = await firewall.execute(COMPONENT_SCRIPT, "propose");
    expect(result.bundle.components).toHaveLength(1);
    const component = result.bundle.components?.[0];
    expect(component?.id).toBe("intro-card");
    expect(component?.root.children?.[0]?.type).toBe("three-scene");
    expect(validateDeltaBundle(result.bundle)).toEqual({ ok: true });
    expect(Object.isFrozen(result.bundle.components?.[0])).toBe(true);
  });

  it("rejects invalid component libraries returned from the sandbox", async () => {
    const engine = await createSandboxEngine();
    engine.warmup();
    const firewall = createCodeModeFirewall({
      host: makeHostFixture({ mode: "dry_run", revision: 3 }),
      executor: createLocalSandboxPort(engine),
    });
    const badScript = COMPONENT_SCRIPT.replace('id: "intro-card"', 'id: "bad id!"');
    await expect(firewall.execute(badScript, "dry_run")).rejects.toThrow(
      /invalid|validation|must match/i,
    );
  });
});
