import { describe, expect, it } from "vitest";
import { createCodeModeFirewall, createDirectReadHelpers, FirewallError } from "../../src/firewall";
import {
  FIREWALL_SECRET,
  makeHostFixture,
  makePlayhead,
  makeSelection,
  makeSummary,
  SpySandboxPort,
} from "./helpers";

function captureFirewallError(action: () => unknown): FirewallError {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(FirewallError);
    return error as FirewallError;
  }
  throw new Error("expected FirewallError");
}

describe("T-022 direct Code Mode read helpers", () => {
  it("returns validated, secret-stripped, deeply frozen clones for the three fast-path reads", () => {
    const host = makeHostFixture({ withSecrets: true });
    const helpers = createDirectReadHelpers(host.timeline);

    const summary = helpers.getSummary();
    const selection = helpers.getSelection();
    const playhead = helpers.getPlayheadFrame();

    expect(summary.projectId).toBe("project-firewall");
    expect(summary.revision).toBe(3);
    expect(selection.selectedClipIds).toEqual(["clip-1"]);
    expect(selection.selectedTrackId).toBe("main");
    expect(playhead.frameIndex).toBe(30);
    expect(playhead.playheadFlicks).toBe(705_600_000);

    expect((summary as unknown as Record<string, unknown>).apiKey).toBeUndefined();
    expect((selection as unknown as Record<string, unknown>).cookie).toBeUndefined();
    expect((playhead as unknown as Record<string, unknown>).sessionToken).toBeUndefined();
    expect(JSON.stringify({ summary, selection, playhead })).not.toContain(FIREWALL_SECRET);

    expect(Object.isFrozen(summary)).toBe(true);
    expect(Object.isFrozen(selection)).toBe(true);
    expect(Object.isFrozen(selection.selectedClipIds)).toBe(true);
    expect(Object.isFrozen(playhead)).toBe(true);

    const second = helpers.getSummary();
    expect(second).not.toBe(summary);
    expect(second).toEqual(summary);
  });

  it("rejects malformed or throwing host read views with sanitized invalid_request errors", () => {
    const host = makeHostFixture();
    const badSummary = {
      ...host.timeline,
      getSummary: () => ({ ...makeSummary(), revision: Number.MAX_SAFE_INTEGER + 1 }),
    };
    expect(
      captureFirewallError(() => createDirectReadHelpers(badSummary as never).getSummary()).code,
    ).toBe("invalid_request");

    const badSelection = {
      ...host.timeline,
      getSelection: () => ({ ...makeSelection(), selectedClipIds: "clip-1" }),
    };
    expect(
      captureFirewallError(() => createDirectReadHelpers(badSelection as never).getSelection())
        .code,
    ).toBe("invalid_request");

    const throwingPlayhead = {
      ...host.timeline,
      getPlayheadFrame: () => {
        throw new Error("host getter failed");
      },
    };
    const error = captureFirewallError(() =>
      createDirectReadHelpers(throwingPlayhead as never).getPlayheadFrame(),
    );
    expect(error.code).toBe("invalid_request");
    expect(error.message).not.toContain("host getter failed");

    const badPlayhead = {
      ...host.timeline,
      getPlayheadFrame: () => ({ ...makePlayhead(), fpsNum: 0 }),
    };
    expect(
      captureFirewallError(() => createDirectReadHelpers(badPlayhead as never).getPlayheadFrame())
        .code,
    ).toBe("invalid_request");
  });

  it("exposes the three direct helpers on the firewall without touching the sandbox executor", () => {
    const host = makeHostFixture();
    const executor = new SpySandboxPort();
    const firewall = createCodeModeFirewall({ host, executor });
    const { getSummary, getSelection, getPlayheadFrame } = firewall;

    expect(getSummary().projectId).toBe("project-firewall");
    expect(getSelection().selectedTrackId).toBe("main");
    expect(getPlayheadFrame().fpsDen).toBe(1);
    expect(executor.requests).toHaveLength(0);
  });
});
