import { describe, expect, it } from "vitest";
import { SandboxError } from "../../src/runtime/errors";
import {
  buildSandboxReadSnapshot,
  createEmptyReadSnapshot,
  parseReadSnapshot,
  stringifyReadSnapshot,
} from "../../src/runtime/host-snapshot";
import { MAX_READ_SNAPSHOT_BYTES } from "../../src/runtime/limits";
import { makeHostFixture, SENTINEL_SECRET } from "./helpers";

function captureError(action: () => unknown): SandboxError {
  try {
    action();
  } catch (error) {
    expect(error).toBeInstanceOf(SandboxError);
    return error as SandboxError;
  }
  throw new Error("expected SandboxError");
}

describe("sandbox read snapshot boundary", () => {
  it("builds a strict plain-JSON snapshot and strips unknown secret/functions", () => {
    const snapshot = buildSandboxReadSnapshot(makeHostFixture({ mode: "propose" }));
    const serialized = JSON.stringify(snapshot);

    expect(snapshot.mode).toBe("propose");
    expect(snapshot.timeline.summary.projectId).toBe("project-fixture");
    expect(snapshot.timeline.tracks).toHaveLength(2);
    expect(snapshot.timeline.clips).toHaveLength(1);
    expect(snapshot.timeline.assets).toHaveLength(2);
    expect(snapshot.semantic.words).toHaveLength(2);
    expect(snapshot.semantic.silences).toHaveLength(1);
    expect(serialized).not.toContain(SENTINEL_SECRET);
    expect(serialized).not.toContain("apiKey");
    expect(serialized).not.toContain("cookie");
    expect(JSON.parse(serialized)).toEqual(snapshot);
  });

  it("rejects malformed snapshots including unknown enums and non-finite numbers", () => {
    const valid = createEmptyReadSnapshot();
    const badKind = {
      ...valid,
      timeline: {
        ...valid.timeline,
        tracks: [
          {
            trackId: "main",
            kind: "scripted_host",
            name: "Main",
            muted: false,
            locked: false,
            clipCount: 0,
          },
        ],
      },
    };
    const badNumber = {
      ...valid,
      timeline: {
        ...valid.timeline,
        summary: { ...valid.timeline.summary, revision: Number.NaN },
      },
    };
    const badUnsafeInt = {
      ...valid,
      timeline: {
        ...valid.timeline,
        summary: {
          ...valid.timeline.summary,
          revision: Number.MAX_SAFE_INTEGER + 1,
        },
      },
    };
    const withFunction = {
      ...valid,
      timeline: {
        ...valid.timeline,
        summary: { ...valid.timeline.summary, projectId: () => "nope" },
      },
    };

    for (const candidate of [badKind, badNumber, badUnsafeInt, withFunction, null, "x"]) {
      const error = captureError(() => parseReadSnapshot(candidate));
      expect(error.code).toBe("invalid_request");
    }
  });

  it("serializes only bounded plain JSON and enforces the snapshot byte cap", () => {
    const valid = createEmptyReadSnapshot();
    const json = stringifyReadSnapshot(valid);
    expect(JSON.parse(json)).toEqual(valid);
    expect(json).not.toContain("undefined");

    const clips = Array.from({ length: 400 }, (_, index) => ({
      clipId: `clip-${index}`,
      trackId: "main",
      mediaKind: "video",
      startFlicks: 0,
      durationFlicks: 1,
      sourceInFlicks: 0,
      speedMultiplier: 1,
      captionText: "x".repeat(1000),
    }));
    const oversized = {
      ...valid,
      timeline: { ...valid.timeline, clips },
    };
    const error = captureError(() => stringifyReadSnapshot(oversized as never));
    expect(error.code).toBe("limit_exceeded");
    expect(JSON.stringify(oversized).length).toBeGreaterThan(MAX_READ_SNAPSHOT_BYTES);
  });

  it("rejects invalid hosts and returns fresh clones from host read methods", () => {
    const error = captureError(() => buildSandboxReadSnapshot(null as never));
    expect(error.code).toBe("invalid_request");

    const host = makeHostFixture({ mode: "dry_run" });
    const first = buildSandboxReadSnapshot(host);
    const second = buildSandboxReadSnapshot(host);
    expect(first).not.toBe(second);
    expect(first.timeline.clips).not.toBe(second.timeline.clips);
    expect(first.timeline.summary).not.toBe(second.timeline.summary);
  });
});
