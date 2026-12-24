// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: bounded AI planner/host adapter keeps fixtures co-located
const MAX_PROMPT_CHARS = 800;
const HEX_COLOR = /#[0-9a-fA-F]{6}\b/g;

export interface CodeModePlan {
  readonly prompt: string;
  readonly title: string;
  readonly summary: string;
  readonly markdown: string;
  readonly script: string;
}

type Shape = "box" | "sphere" | "torus" | "cylinder" | "cone";

function safeId(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "component"
  );
}

function quotedText(prompt: string): string | null {
  const match = /["“']([^"”']{1,80})["”']/.exec(prompt);
  return match?.[1]?.trim() ?? null;
}

function extractSeconds(prompt: string): number {
  const match = /(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)\b/i.exec(prompt);
  const raw = match?.[1] === undefined ? 4 : Number(match[1]);
  return Number.isFinite(raw) ? Math.min(20, Math.max(1, raw)) : 4;
}

function pickShape(prompt: string): Shape {
  if (/\bsphere|ball|orb\b/i.test(prompt)) return "sphere";
  if (/\btorus|donut|ring\b/i.test(prompt)) return "torus";
  if (/\bcylinder|can\b/i.test(prompt)) return "cylinder";
  if (/\bcone\b/i.test(prompt)) return "cone";
  return "box";
}

function palette(prompt: string): {
  readonly accent: string;
  readonly text: string;
  readonly background: string;
} {
  const colors = prompt.match(HEX_COLOR) ?? [];
  const accent =
    colors.find((c) => c.toLowerCase() !== colors[0]?.toLowerCase()) ?? colors[0] ?? "#4300db";
  return {
    accent: accent.toLowerCase(),
    text: "#f6f0e6",
    background: "#111113",
  };
}

function dimensions(prompt: string): { readonly widthPx: number; readonly heightPx: number } {
  if (/\b(?:vertical|vertical video|shorts?|reels?|tiktok|9:16)\b/i.test(prompt)) {
    return { widthPx: 720, heightPx: 1280 };
  }
  if (/\b(?:square|1:1)\b/i.test(prompt)) return { widthPx: 1080, heightPx: 1080 };
  return { widthPx: 1280, heightPx: 720 };
}

function isLowerThird(prompt: string): boolean {
  return /\b(?:lower third|lower-third|name tag|banner|strap)\b/i.test(prompt);
}

function isBadge(prompt: string): boolean {
  return /\b(?:badge|pill|sticker|tag)\b/i.test(prompt) && !isLowerThird(prompt);
}

function isProgress(prompt: string): boolean {
  return /\b(?:progress|loading|countdown)\b/i.test(prompt);
}

function wants3d(prompt: string): boolean {
  return /\b(?:3d|three|threejs|webgl|cube|sphere|torus|donut|robot|product|spin|orbit)\b/i.test(
    prompt,
  );
}

function headlineFor(prompt: string): string {
  const quoted = quotedText(prompt);
  if (quoted !== null) return quoted;
  if (isLowerThird(prompt)) return "Ahmed Hassan";
  if (isBadge(prompt)) return "New drop";
  if (isProgress(prompt)) return "Loading";
  return "Make it move";
}

function subtitleFor(prompt: string, lowerThird: boolean): string {
  if (lowerThird) return "Founder, Muejam Studio";
  return /\bsubtitle|caption\b/i.test(prompt) ? "Add your caption here" : "Made with Muejam Studio";
}

function buildLowerThirdScript(
  prompt: string,
  frames: number,
  colors: ReturnType<typeof palette>,
): string {
  const { widthPx, heightPx } = dimensions(prompt);
  const headline = JSON.stringify(headlineFor(prompt));
  const subtitle = JSON.stringify(subtitleFor(prompt, true));
  const height = heightPx - 160;
  return `const component = defineComponent({
  id: "ai-lower-third",
  name: "AI Lower Third",
  widthPx: ${widthPx},
  heightPx: ${heightPx},
  durationInFrames: ${frames},
  root: AbsoluteFill({
    children: [
      Group({
        props: { x: ${Math.round(widthPx * 0.05)}, y: ${height}, width: ${Math.round(widthPx * 0.62)}, height: 120 },
        animations: { x: Keyframes([{ frame: 0, value: -100, easing: "easeOut" }, { frame: 14, value: ${Math.round(widthPx * 0.05)} }]) },
        children: [
          Rect({ id: "plate", props: { x: 0, y: 0, width: ${Math.round(widthPx * 0.62)}, height: 120, fill: "${colors.background}", cornerRadius: 20 } }),
          Rect({ id: "accent", props: { x: 0, y: 0, width: 10, height: 120, fill: "${colors.accent}", cornerRadius: 6 } }),
          Text({ id: "name", props: { x: 40, y: 54, text: ${headline}, fontFamily: "Inter", fontWeight: 700, fontSizePx: 42, fill: "${colors.text}" } }),
          Text({ id: "role", props: { x: 40, y: 94, text: ${subtitle}, fontFamily: "Inter", fontSizePx: 26, fill: "#beb4a9" } }),
        ],
      }),
    ],
  }),
});
createDeltaBundle({
  bundleId: transactionId("bundle-ai-lower-third"),
  baseRev: revisionNumber(getSummary().revision),
  mode: mode === "propose" ? ExecuteMode.Propose : ExecuteMode.DryRun,
  transactions: [],
  components: [component],
});`;
}

function buildThreeTitleScript(
  prompt: string,
  frames: number,
  colors: ReturnType<typeof palette>,
): string {
  const { widthPx, heightPx } = dimensions(prompt);
  const headline = JSON.stringify(headlineFor(prompt));
  const subtitle = JSON.stringify(subtitleFor(prompt, false));
  const shape = pickShape(prompt);
  const spin = shape === "sphere" ? "[1.2, 0.6, 0]" : "[0, 1.4, 0]";
  const meshSize = shape === "box" ? 1.25 : 1.1;
  return `const component = defineComponent({
  id: "ai-3d-title",
  name: "AI 3D Title",
  widthPx: ${widthPx},
  heightPx: ${heightPx},
  durationInFrames: ${frames},
  root: AbsoluteFill({
    children: [
      ThreeScene({
        scene: {
          background: "${colors.background}",
          camera: { position: [0, 1.2, 5] },
          lights: [{ type: "ambient", intensity: 0.6 }, { type: "directional", intensity: 1.6, position: [4, 6, 8] }],
          meshes: [
            { type: "${shape}", size: ${meshSize}, position: [0, 0.5, 0], spinDegPerFrame: ${spin}, material: { color: "${colors.accent}", metalness: 0.4, roughness: 0.3 } },
          ],
        },
      }),
      Text({
        id: "headline",
        props: { x: ${Math.round(widthPx / 2)}, y: ${Math.round(heightPx * 0.82)}, align: "center", fontFamily: "Inter", fontWeight: 700, fontSizePx: ${Math.round(widthPx * 0.055)}, fill: "${colors.text}", text: ${headline}, opacity: 0 },
        animations: {
          opacity: Keyframes([{ frame: 0, value: 0 }, { frame: 18, value: 1 }]),
          y: Keyframes([{ frame: 0, value: ${Math.round(heightPx * 0.86)}, easing: "easeOut" }, { frame: 18, value: ${Math.round(heightPx * 0.82)} }]),
        },
      }),
      Text({ id: "subtitle", props: { x: ${Math.round(widthPx / 2)}, y: ${Math.round(heightPx * 0.9)}, align: "center", fontSizePx: ${Math.round(widthPx * 0.022)}, fill: "#beb4a9", text: ${subtitle} } }),
    ],
  }),
});
createDeltaBundle({
  bundleId: transactionId("bundle-ai-3d-title"),
  baseRev: revisionNumber(getSummary().revision),
  mode: mode === "propose" ? ExecuteMode.Propose : ExecuteMode.DryRun,
  transactions: [],
  components: [component],
});`;
}

function buildBadgeScript(
  prompt: string,
  frames: number,
  colors: ReturnType<typeof palette>,
): string {
  const { widthPx, heightPx } = dimensions(prompt);
  const headline = JSON.stringify(headlineFor(prompt));
  const boxWidth = isProgress(prompt) ? 420 : 300;
  const boxHeight = isProgress(prompt) ? 90 : 64;
  const x = Math.round((widthPx - boxWidth) / 2);
  const y = Math.round((heightPx - boxHeight) / 2);
  const extra = isProgress(prompt)
    ? `\n      Rect({ id: "track", props: { x: 40, y: 46, width: ${boxWidth - 80}, height: 10, fill: "#2a2521", cornerRadius: 5 } }),\n      Rect({ id: "bar", props: { x: 40, y: 46, width: ${boxWidth - 80}, height: 10, fill: "${colors.accent}", cornerRadius: 5 }, animations: { width: Keyframes([{ frame: 0, value: 0 }, { frame: ${frames - 1}, value: ${boxWidth - 80} }]) } }),`
    : "";
  return `const component = defineComponent({
  id: "ai-badge",
  name: "AI Badge",
  widthPx: ${widthPx},
  heightPx: ${heightPx},
  durationInFrames: ${frames},
  root: AbsoluteFill({
    children: [
      Group({
        props: { x: ${x}, y: ${y}, width: ${boxWidth}, height: ${boxHeight} },
        animations: { scale: Keyframes([{ frame: 0, value: 0.8 }, { frame: 10, value: 1, easing: "easeOutBack" }]) },
        children: [
          Rect({ id: "pill", props: { x: 0, y: 0, width: ${boxWidth}, height: ${boxHeight}, fill: "${colors.background}", stroke: "${colors.accent}", strokeWidth: 3, cornerRadius: ${boxHeight / 2} } }),
          Text({ id: "label", props: { x: ${Math.round(boxWidth / 2)}, y: ${isProgress(prompt) ? 32 : 41}, align: "center", fontFamily: "Inter", fontWeight: 600, fontSizePx: 26, fill: "${colors.text}", text: ${headline} } }),${extra}
        ],
      }),
    ],
  }),
});
createDeltaBundle({
  bundleId: transactionId("bundle-ai-badge"),
  baseRev: revisionNumber(getSummary().revision),
  mode: mode === "propose" ? ExecuteMode.Propose : ExecuteMode.DryRun,
  transactions: [],
  components: [component],
});`;
}

function planMarkdown(input: {
  readonly title: string;
  readonly prompt: string;
  readonly widthPx: number;
  readonly heightPx: number;
  readonly frames: number;
  readonly accent: string;
  readonly is3d: boolean;
  readonly kind: string;
}): string {
  const seconds = (input.frames / 30).toFixed(1);
  const bullets =
    input.kind === "lower-third"
      ? "- Animated lower-third plate sliding in from the left\n- Name, role and accent bar with brand color\n- Ease-out entrance over 14 frames"
      : input.is3d
        ? "- three.js scene with camera, ambient + directional lights\n- Animated 3D primitive using spin velocity per frame\n- Headline and subtitle with fade/slide keyframes"
        : "- Rounded badge/pill container with accent border\n- Animated scale entrance (easeOutBack)\n- Optional progress bar animation";
  return [
    "# AI Plan — " + input.title,
    "",
    "## Request",
    "> " + input.prompt.replace(/\n/g, " ").slice(0, 300),
    "",
    "## What I will build",
    bullets,
    "",
    "## Specs",
    "| Property | Value |",
    "| --- | --- |",
    "| Resolution | " + input.widthPx + " × " + input.heightPx + " px |",
    "| Duration | " + input.frames + " frames (" + seconds + " s at 30 fps) |",
    "| Accent color | " + input.accent + " |",
    "| 3D scene | " + (input.is3d ? "Yes — three.js" : "No") + " |",
    "",
    "## Build steps",
    "1. Generate a validated SDK component definition",
    "2. Run it in the pure QuickJS sandbox and check limits/security",
    "3. Wait for your approval",
    "4. Save the component to this project",
    "",
    "**Approve & build** to create this component, or edit your prompt to revise the plan.",
  ].join("\n");
}

/** Deterministic prompt-to-SDK planner: turns a natural-language brief into a plan + safe Code Mode script. */
export function planCodeModeFromPrompt(rawPrompt: string): CodeModePlan {
  const prompt = rawPrompt.trim().slice(0, MAX_PROMPT_CHARS);
  if (prompt.length === 0) throw new RangeError("Describe the component you want to build.");
  const frames = Math.min(600, Math.max(30, Math.round(extractSeconds(prompt) * 30)));
  const colors = palette(prompt);
  const dims = dimensions(prompt);
  const is3d = wants3d(prompt);
  let title = "Title card";
  let kind = "title";
  let script: string;
  if (isLowerThird(prompt)) {
    title = "Lower third overlay";
    kind = "lower-third";
    script = buildLowerThirdScript(prompt, frames, colors);
  } else if (isBadge(prompt) || isProgress(prompt)) {
    title = isProgress(prompt) ? "Animated progress badge" : "Animated badge";
    kind = isProgress(prompt) ? "progress" : "badge";
    script = buildBadgeScript(prompt, frames, colors);
  } else if (is3d) {
    title = "3D title card";
    script = buildThreeTitleScript(prompt, frames, colors);
  } else {
    title = "Title card";
    script = buildThreeTitleScript(prompt, frames, colors);
  }
  const summary = `${title} · ${dims.widthPx}×${dims.heightPx} · ${frames} frames (${(frames / 30).toFixed(1)}s)${is3d ? " · three.js 3D scene" : ""}`;
  const markdown = planMarkdown({
    title,
    prompt,
    widthPx: dims.widthPx,
    heightPx: dims.heightPx,
    frames,
    accent: colors.accent,
    is3d: is3d || kind === "title",
    kind,
  });
  return { prompt, title, summary, markdown, script };
}

export function normalizePromptId(value: string): string {
  return safeId(value);
}
