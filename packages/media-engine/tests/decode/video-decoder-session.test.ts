import { describe, expect, it, type vi } from "vitest";
import {
  computeTextureByteSize,
  DecoderSessionDisposedError,
  TexturePoolExhaustedError,
} from "../../src/decode/types";
import {
  createSessionFixture,
  entryAt,
  keyStr,
  makeDecoderHarness,
  makeFrame,
  makeTex,
  ptsUs,
} from "./session-test-helpers";

describe("SeekableVideoDecoderSession", () => {
  it("takes cache hit fast-path and enforces HDR format toggle pre-decode eviction", async () => {
    const fx = createSessionFixture({ frames: 5 });
    const entry = entryAt(fx.index, 2);
    fx.map.set(
      keyStr({
        assetSha256: "asset-1",
        variant: "master",
        ptsFlicks: entry.ptsFlicks,
        format: "rgba8unorm",
      }),
      makeTex(),
    );
    const hit = await fx.session.seekAtFlicks(entry.ptsFlicks);
    expect(hit.status === "ready" && hit.cacheHit && hit.decodedPacketCount === 0).toBe(true);
    expect(fx.requests).toHaveLength(0);

    fx.session.setTargetFormat("rgba16float");
    (fx.cache.evictToFit as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new TexturePoolExhaustedError(
        computeTextureByteSize(1920, 1080, "rgba16float"),
        0,
        1024,
      );
    });
    await expect(fx.session.seekAtFlicks(entry.ptsFlicks)).rejects.toBeInstanceOf(
      TexturePoolExhaustedError,
    );
    expect(fx.h.createDecoder).not.toHaveBeenCalled();
  });

  it("waits for delayed async output(frame) via waitForDecodeDrain and skips lookahead and flush()", async () => {
    const fx = createSessionFixture({
      onDecode: (c, h) => {
        if (c.decodeIndex === 3) {
          h.setQueueSize(1);
          setTimeout(() => {
            h.emitOutput(makeFrame(c.timestampUs));
            h.setQueueSize(0);
            h.fireDequeue();
          }, 5);
        }
      },
    });
    const res = await fx.session.seekAtFlicks(entryAt(fx.index, 3).ptsFlicks);
    expect(res.status === "ready" && res.decodedPacketCount === 4).toBe(true);
    expect(fx.h.chunks.map((c) => c.decodeIndex)).toEqual([0, 1, 2, 3]);
    expect(fx.h.port.flush).not.toHaveBeenCalled();
    expect(fx.open.size).toBe(0);
  });

  it("feeds +16 B-frame lookahead without overwriting targetChunkTimestampUs and resumes intra-GOP", async () => {
    let targetTs = -1;
    const fx = createSessionFixture({
      frames: 20,
      onDecode: (c, h) => {
        if (c.decodeIndex === 2) targetTs = c.timestampUs;
        if (c.decodeIndex === 4) queueMicrotask(() => h.emitOutput(makeFrame(targetTs)));
        if (c.decodeIndex === 7) queueMicrotask(() => h.emitOutput(makeFrame(c.timestampUs)));
      },
    });
    expect((await fx.session.seekAtFlicks(entryAt(fx.index, 2).ptsFlicks)).status).toBe("ready");
    expect(fx.h.chunks.map((c) => c.decodeIndex)).toEqual([0, 1, 2, 3, 4]);
    expect(fx.h.port.flush).not.toHaveBeenCalled();

    expect((await fx.session.seekAtFlicks(entryAt(fx.index, 7).ptsFlicks)).status).toBe("ready");
    expect(fx.h.port.reset).not.toHaveBeenCalled();
    expect(fx.requests[1]?.resumeFromCursor).toBe(4);
    expect(fx.h.chunks.map((c) => c.decodeIndex)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it("calls flush() at keyframe/EOF boundary, sets requiresKeyframe=true, and forces reset+configure", async () => {
    let targetTs = 0;
    const fx = createSessionFixture({
      frames: 6,
      gopSize: 3,
      onDecode: (c) => {
        if (c.decodeIndex === 1 || c.decodeIndex === 4) targetTs = c.timestampUs;
      },
    });
    (fx.h.port.flush as ReturnType<typeof vi.fn>).mockImplementation(async () =>
      fx.h.emitOutput(makeFrame(targetTs)),
    );
    expect((await fx.session.seekAtFlicks(entryAt(fx.index, 1).ptsFlicks)).status).toBe("ready");
    expect(fx.h.chunks.map((c) => c.decodeIndex)).toEqual([0, 1, 2]);
    expect(fx.h.port.flush).toHaveBeenCalledTimes(1);

    (fx.h.port.flush as ReturnType<typeof vi.fn>).mockImplementationOnce(async () =>
      fx.h.emitOutput(makeFrame(ptsUs(entryAt(fx.index, 2)))),
    );
    await fx.session.seekAtFlicks(entryAt(fx.index, 2).ptsFlicks);
    expect(fx.h.port.reset).toHaveBeenCalledTimes(1);
    expect(fx.h.port.configure).toHaveBeenCalledTimes(2);
  });

  it("enforces output(frame) cache short-circuit, actualBytes evictToFit, putAndPin rollback, error isolation, and +-1us match", async () => {
    const fx = createSessionFixture({
      frames: 5,
      onDecode: (c, h) => {
        if (c.decodeIndex === 1) {
          queueMicrotask(() => {
            h.emitOutput(makeFrame(c.timestampUs + 50));
            fx.map.set(
              keyStr({
                assetSha256: "asset-1",
                variant: "master",
                ptsFlicks: entryAt(fx.index, 1).ptsFlicks,
                format: "rgba8unorm",
              }),
              makeTex(),
            );
            h.emitOutput(makeFrame(c.timestampUs + 1));
          });
        }
      },
    });
    expect((await fx.session.seekAtFlicks(entryAt(fx.index, 1).ptsFlicks)).status).toBe("ready");
    expect(fx.uploadSpy).not.toHaveBeenCalled();

    const frameSpy = makeFrame(ptsUs(entryAt(fx.index, 2)), 3840, 2160);
    const fx2 = createSessionFixture({
      frames: 5,
      onDecode: (c, h) => {
        if (c.decodeIndex === 2) {
          queueMicrotask(() => {
            (fx2.cache.evictToFit as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
              throw new TexturePoolExhaustedError(3840 * 2160 * 4, 0, 1024);
            });
            expect(() => h.emitOutput(frameSpy)).not.toThrow();
          });
        }
      },
    });
    await expect(fx2.session.seekAtFlicks(entryAt(fx2.index, 2).ptsFlicks)).rejects.toBeInstanceOf(
      TexturePoolExhaustedError,
    );
    expect(frameSpy.closedCount).toBe(1);
    expect(fx2.open.size).toBe(0);

    const badTex = makeTex();
    const fx3 = createSessionFixture({
      frames: 5,
      onDecode: (c, h) => {
        if (c.decodeIndex === 0) queueMicrotask(() => h.emitOutput(makeFrame(c.timestampUs)));
      },
    });
    fx3.uploadSpy.mockImplementationOnce((f) => {
      f.close();
      fx3.auditor.onFrameClose(f);
      return badTex;
    });
    (fx3.cache.putAndPin as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new Error("put failed");
    });
    await expect(fx3.session.seekAtFlicks(entryAt(fx3.index, 0).ptsFlicks)).rejects.toThrow(
      "put failed",
    );
    expect(badTex.destroy).toHaveBeenCalledTimes(1);
    expect(fx3.auditor.onTextureDestroy).toHaveBeenCalledWith(1920 * 1080 * 4);

    const uploadFailFrame = makeFrame(ptsUs(entryAt(fx3.index, 0)));
    const fx4 = createSessionFixture({
      frames: 5,
      onDecode: (c, h) => {
        if (c.decodeIndex === 0) queueMicrotask(() => h.emitOutput(uploadFailFrame));
      },
    });
    fx4.uploadSpy.mockImplementationOnce((f) => {
      f.close();
      fx4.auditor.onFrameClose(f);
      throw new Error("submit fault");
    });
    await expect(fx4.session.seekAtFlicks(entryAt(fx4.index, 0).ptsFlicks)).rejects.toThrow(
      "submit fault",
    );
    expect(uploadFailFrame.closedCount).toBe(1);
    expect(fx4.auditor.onFrameClose).toHaveBeenCalledTimes(1);
    expect(fx4.open.size).toBe(0);
  });

  it("skips reset() when state === 'closed', rejects on async error, invalidates GPU, and disposes cleanly", async () => {
    const fx = createSessionFixture({
      frames: 5,
      onDecode: (c, h) => {
        if (c.decodeIndex === 2) {
          h.setState("closed");
          h.setQueueSize(1);
        }
      },
    });
    const ac = new AbortController();
    const p1 = fx.session.seekAtFlicks(entryAt(fx.index, 2).ptsFlicks, ac.signal);
    setTimeout(() => ac.abort(), 5);
    expect((await p1).status).toBe("aborted");
    expect(fx.h.port.reset).not.toHaveBeenCalled();

    const h2 = makeDecoderHarness((c, h) => {
      if (c.decodeIndex === 1) queueMicrotask(() => h.emitError(new Error("hw fault")));
    });
    fx.h.createDecoder.mockImplementationOnce((cb) => h2.createDecoder(cb));
    await expect(fx.session.seekAtFlicks(entryAt(fx.index, 1).ptsFlicks)).rejects.toThrow(
      "hw fault",
    );

    fx.session.invalidateGpuState();
    expect(fx.gpuUploader.invalidateDeviceResources).toHaveBeenCalledTimes(1);
    expect(fx.cache.invalidateAll).toHaveBeenCalledTimes(1);

    fx.session.dispose();
    expect(h2.port.close).toHaveBeenCalledTimes(1);
    await expect(fx.session.seekAtFlicks(0)).rejects.toBeInstanceOf(DecoderSessionDisposedError);
  });
});
