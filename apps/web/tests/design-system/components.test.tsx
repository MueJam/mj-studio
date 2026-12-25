import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import * as UI from "../../src/components/ui";
import { resolveMenuTarget } from "../../src/components/ui/menu-focus";

const REQUIRED_EXPORTS = [
  "Button",
  "IconButton",
  "Field",
  "Input",
  "Select",
  "Tabs",
  "Dialog",
  "Sheet",
  "Menu",
  "Tooltip",
  "Toast",
  "Notice",
  "Badge",
  "Accordion",
  "Table",
  "Progress",
  "Skeleton",
  "EmptyState",
  "ErrorState",
  "OfflineState",
  "MediaFrame",
];

function render(element: React.ReactElement): string {
  return renderToStaticMarkup(element);
}

describe("T-057 Base UI/CSP-safe component contract", () => {
  it("exports every required primitive and no markup contains inline style attributes", () => {
    for (const name of REQUIRED_EXPORTS) expect(name in UI, name).toBe(true);
    const markup = [
      render(<UI.Button>Save</UI.Button>),
      render(
        <UI.Button loading loadingLabel="Saving…">
          Save
        </UI.Button>,
      ),
      render(<UI.Button disabled>Save</UI.Button>),
      render(<UI.IconButton label="Add item" icon={<span>+</span>} />),
      render(
        <UI.Field
          id="email"
          label="Email"
          description="We never share it."
          error="Invalid email."
          required
        >
          <UI.Input defaultValue="x" />
        </UI.Field>,
      ),
      render(
        <UI.Field id="format" label="Format">
          <UI.Select defaultValue="mp4">
            <option value="mp4">MP4</option>
          </UI.Select>
        </UI.Field>,
      ),
      render(
        <UI.Tabs
          label="Sections"
          dir="rtl"
          items={[
            { value: "one", label: "One", content: <p>One</p> },
            { value: "two", label: "Two", content: <p>Two</p> },
          ]}
        />,
      ),
      render(
        <UI.Dialog
          trigger="Open dialog"
          title="Dialog"
          description="Description"
          closeLabel="Close"
        >
          Body
        </UI.Dialog>,
      ),
      render(
        <UI.Sheet trigger="Open sheet" title="Sheet" closeLabel="Close" side="inline-end">
          Body
        </UI.Sheet>,
      ),
      render(<UI.Menu trigger="Menu" items={[{ id: "a", label: "Action" }]} />),
      render(
        <UI.Tooltip content="Hint">
          <UI.IconButton label="Target" icon={<span>+</span>} />
        </UI.Tooltip>,
      ),
      render(
        <UI.Toast
          title="Saved"
          tone="success"
          dismissLabel="Dismiss notification"
          onDismiss={() => undefined}
        >
          Done
        </UI.Toast>,
      ),
      render(
        <UI.Notice tone="error" title="Error">
          Failed
        </UI.Notice>,
      ),
      render(<UI.Badge tone="warning">Beta</UI.Badge>),
      render(<UI.Accordion items={[{ id: "one", title: "One", content: "Panel" }]} label="FAQ" />),
      render(
        <UI.Table>
          <UI.TableCaption>Projects</UI.TableCaption>
          <UI.TableHeader>
            <UI.TableRow>
              <UI.TableHead>Name</UI.TableHead>
            </UI.TableRow>
          </UI.TableHeader>
          <UI.TableBody>
            <UI.TableRow>
              <UI.TableCell>Cairo</UI.TableCell>
            </UI.TableRow>
          </UI.TableBody>
        </UI.Table>,
      ),
      render(<UI.Progress label="Export" value={50} />),
      render(<UI.Skeleton lines={2} />),
      render(<UI.EmptyState title="Empty" description="No data" />),
      render(<UI.ErrorState title="Error" description="Try again" />),
      render(<UI.OfflineState title="Offline" description="Local only" />),
      render(<UI.MediaFrame aspect="16/9" state="loading" label="Preview" />),
      render(
        <UI.MediaFrame aspect="16/9" state="ready" label="Preview">
          <img src="/icon.svg" alt="Mark" width={32} height={32} />
        </UI.MediaFrame>,
      ),
    ];
    for (const html of markup) {
      expect(html).not.toMatch(/\sstyle=/i);
      expect(html).not.toMatch(/<style\b/i);
      expect(html).not.toContain("dangerouslySetInnerHTML");
    }
  });

  it("provides SSR-safe labels, ARIA state and loading/disabled/error states", () => {
    const fields = render(
      <UI.Field id="email" label="Email" description="Helper" error="Enter a valid email" required>
        <UI.Input type="email" />
      </UI.Field>,
    );
    expect(fields).toContain('for="email"');
    expect(fields).toContain('id="email"');
    expect(fields).toContain('aria-describedby="email-description email-error"');
    expect(fields).toContain('aria-invalid="true"');
    expect(fields).toContain('required=""');
    expect(fields).toContain('id="email-error"');
    expect(fields).toContain('role="alert"');

    const loading = render(
      <UI.Button loading loadingLabel="Saving…">
        Save
      </UI.Button>,
    );
    expect(loading).toContain('aria-busy="true"');
    expect(loading).toContain("disabled");
    expect(loading).toContain("Saving…");
    expect(render(<UI.Button disabled>Save</UI.Button>)).toContain("disabled");
    expect(render(<UI.Button>Save</UI.Button>)).toContain("min-h-11");
    expect(render(<UI.IconButton label="Add item" icon={<span>+</span>} />)).toContain(
      'aria-label="Add item"',
    );

    const tabs = render(
      <UI.Tabs
        label="Sections"
        dir="rtl"
        defaultValue="one"
        items={[{ value: "one", label: "One", content: "First" }]}
      />,
    );
    expect(tabs).toContain('role="tablist"');
    expect(tabs).toContain('role="tab"');
    expect(tabs).toContain('aria-selected="true"');
    expect(tabs).toContain('role="tabpanel"');

    const accordion = render(
      <UI.Accordion label="FAQ" items={[{ id: "one", title: "One", content: "Panel" }]} />,
    );
    expect(accordion).toContain('aria-expanded="false"');
    expect(accordion).toContain("aria-controls=");
    expect(accordion).toContain('aria-label="FAQ"');

    const table = render(
      <UI.Table>
        <UI.TableCaption>Recent</UI.TableCaption>
        <UI.TableHeader>
          <UI.TableRow>
            <UI.TableHead>Name</UI.TableHead>
          </UI.TableRow>
        </UI.TableHeader>
        <UI.TableBody>
          <UI.TableRow>
            <UI.TableCell>Cairo</UI.TableCell>
          </UI.TableRow>
        </UI.TableBody>
      </UI.Table>,
    );
    expect(table).toContain("<caption");
    expect(table).toContain('scope="col"');
    expect(table).toContain("overflow-x-auto");

    const media = render(
      <UI.MediaFrame aspect="16/9" state="error" label="Preview" fallback="Unavailable" />,
    );
    expect(media).toContain("Unavailable");
    expect(media).toContain('aria-label="Preview"');
    expect(media).toContain('data-state="error"');
    const mediaWithoutFallback = render(
      <UI.MediaFrame aspect="16/9" state="empty" label="Preview" />,
    );
    expect(mediaWithoutFallback).not.toContain("Media unavailable");
    expect(mediaWithoutFallback).not.toContain("No media selected");
    expect(
      render(<UI.EmptyState headingLevel="h3" title="Empty" description="No data" />),
    ).toContain("<h3");
    expect(render(<UI.Progress label="Export" value={40} />)).toContain("<progress");
    expect(render(<UI.Skeleton />)).toContain('aria-hidden="true"');

    const labelledProgress = render(
      <UI.Progress label={<span>Exporting clip</span>} value={50} max={0} />,
    );
    const progressLabelId = /<span id="([^"]+)" class="font-semibold">/.exec(labelledProgress)?.[1];
    expect(progressLabelId).toBeTruthy();
    expect(labelledProgress).toContain(`aria-labelledby="${progressLabelId}"`);
    expect(labelledProgress).toContain('max="100"');
    expect(labelledProgress).not.toContain("NaN");
  });

  it("resolves menu focus targets from no active item and skips disabled entries", () => {
    expect(resolveMenuTarget("next", [0, 2, 3], -1)).toBe(0);
    expect(resolveMenuTarget("previous", [0, 2, 3], -1)).toBe(3);
    expect(resolveMenuTarget("next", [0, 2, 3], 0)).toBe(2);
    expect(resolveMenuTarget("previous", [0, 2, 3], 2)).toBe(0);
    expect(resolveMenuTarget("previous", [0, 2, 3], 3)).toBe(2);
    expect(resolveMenuTarget("first", [0, 2], 2)).toBe(0);
    expect(resolveMenuTarget("last", [0, 2], 0)).toBe(2);
    expect(resolveMenuTarget("next", [], -1)).toBe(-1);
  });
});
