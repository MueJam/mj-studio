import { describe, expect, it } from "vitest";
import { planCodeModeFromPrompt } from "../../src/features/studio/code-mode-ai";

describe("AI Code Mode prompt planner", () => {
  it("plans a 3D spinning cube title card from a natural-language prompt", () => {
    const plan = planCodeModeFromPrompt(
      'Build a 3D title card with a spinning cube and the title "Make it move" for 4 seconds.',
    );
    expect(plan.title).toBe("3D title card");
    expect(plan.summary).toContain("1280×720");
    expect(plan.summary).toContain("120 frames");
    expect(plan.summary).toContain("three.js");
    expect(plan.script).toContain("ThreeScene(");
    expect(plan.script).toContain('type: "box"');
    expect(plan.script).toContain("Make it move");
    expect(plan.script).toContain("createDeltaBundle(");
  });

  it("plans lower-thirds, badges, progress and aspect ratios from prompt keywords", () => {
    const lower = planCodeModeFromPrompt('Animated lower third for "Sara Ali", 9:16, 3 seconds');
    expect(lower.title).toBe("Lower third overlay");
    expect(lower.script).toContain("widthPx: 720");
    expect(lower.script).toContain("heightPx: 1280");
    expect(lower.script).toContain("Sara Ali");
    expect(lower.script).toContain("90");

    const badge = planCodeModeFromPrompt("A glowing badge saying 'New drop' in #ff5500");
    expect(badge.title).toBe("Animated badge");
    expect(badge.script).toContain("#ff5500");
    expect(badge.script).toContain("New drop");

    const progress = planCodeModeFromPrompt("Animated progress bar loading indicator");
    expect(progress.title).toBe("Animated progress badge");
    expect(progress.script).toContain("track");
  });

  it("rejects empty prompts and clamps duration", () => {
    expect(() => planCodeModeFromPrompt("   ")).toThrow(/describe/i);
    const long = planCodeModeFromPrompt("title card for 999 seconds");
    expect(long.summary).toContain("600 frames");
  });
});
