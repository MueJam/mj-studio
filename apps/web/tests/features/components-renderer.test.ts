import {
  AbsoluteFill,
  Circle,
  defineComponent,
  Keyframes,
  Rect,
  Text,
  ThreeScene,
} from "@muejam/sdk";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { describe, expect, it } from "vitest";
import { ComponentRenderer } from "../../src/features/components/component-renderer";

describe("CSP-safe component React/SVG renderer", () => {
  it("renders AI-authored components as React SVG elements without inline styles", () => {
    const def = defineComponent({
      id: "lower-third",
      name: "Lower Third",
      widthPx: 1920,
      heightPx: 1080,
      durationInFrames: 60,
      root: AbsoluteFill({
        children: [
          Rect({
            id: "plate",
            props: { x: 80, y: 860, width: 720, height: 96, fill: "#111113", cornerRadius: 18 },
          }),
          Circle({ id: "dot", props: { cx: 132, cy: 908, r: 18, fill: "#4300db" } }),
          Text({
            id: "name",
            props: { x: 170, y: 922, text: { $prop: "name" }, fontSizePx: 42, fill: "#f6f0e6" },
            animations: {
              opacity: Keyframes([
                { frame: 0, value: 0 },
                { frame: 15, value: 1 },
              ]),
            },
          }),
        ],
      }),
    });
    const html = renderToStaticMarkup(
      createElement(ComponentRenderer, {
        definition: def,
        frame: 15,
        props: { name: "Muejam Studio" },
      }),
    );
    expect(html).toContain("<svg");
    expect(html).toContain('data-component-id="lower-third"');
    expect(html).toContain("Muejam Studio");
    expect(html).toContain('data-node-type="rect"');
    expect(html).toContain('data-node-type="circle"');
    expect(html).not.toContain("style=");
    expect(html).not.toMatch(/<style/i);
    expect(html).toContain('opacity="1"');
  });

  it("renders declarative three.js scenes as a canvas inside foreignObject", () => {
    const def = defineComponent({
      id: "three-card",
      name: "3D Card",
      widthPx: 640,
      heightPx: 360,
      durationInFrames: 30,
      root: ThreeScene({
        background: "#111113",
        meshes: [{ type: "box", size: 1, spinDegPerFrame: [0, 2, 0] }],
      }),
    });
    const html = renderToStaticMarkup(
      createElement(ComponentRenderer, { definition: def, frame: 5 }),
    );
    expect(html).toContain('data-node-type="three-scene"');
    expect(html).toContain("<foreignObject");
    expect(html).toContain("component-three-canvas");
    expect(html).not.toContain("style=");
  });
});
