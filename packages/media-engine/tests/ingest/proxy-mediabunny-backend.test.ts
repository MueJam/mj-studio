import { afterEach, describe, expect, it, vi } from "vitest";
import { createMediabunnyProxyBackend } from "../../src/ingest/proxy-mediabunny-backend";
import type {
  IEncodedVideoChunkPacket,
  IProxyWriteStream,
  ProxyStreamChunk,
} from "../../src/ingest/types";

describe("createMediabunnyProxyBackend", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("wires Mp4OutputFormat(fastStart: false), chunked StreamTarget, and EncodedVideoPacketSource", async () => {
    let capturedOutputCb:
      | ((chunk: IEncodedVideoChunkPacket, metadata?: Record<string, unknown>) => void)
      | null = null;
    const configuredConfigs: unknown[] = [];

    class StubVideoEncoder {
      public encodeQueueSize = 0;
      public state = "configured";

      constructor(init: {
        output: (chunk: IEncodedVideoChunkPacket, metadata?: Record<string, unknown>) => void;
      }) {
        capturedOutputCb = init.output;
      }

      configure(config: unknown): void {
        configuredConfigs.push(config);
      }

      encode(_frame: unknown, options?: { keyFrame?: boolean }): void {
        const bytes = new Uint8Array([0x00, 0x00, 0x00, 0x04, 0x65, 0x88, 0x84, 0x21]);
        capturedOutputCb?.(
          {
            byteLength: bytes.byteLength,
            timestamp: 0,
            duration: 33_333,
            type: options?.keyFrame ? "key" : "delta",
            copyTo(dest) {
              dest.set(bytes);
            },
          },
          {
            decoderConfig: {
              codec: "avc1.4d001f",
              codedWidth: 1280,
              codedHeight: 720,
              description: new Uint8Array([
                1, 0x4d, 0, 0x1f, 0xff, 0xe1, 0, 4, 0x67, 0x4d, 0, 0x1f, 1, 0, 2, 0x68, 0xce,
              ]),
            },
          },
        );
      }

      async flush(): Promise<void> {}
      close(): void {
        this.state = "closed";
      }
      addEventListener(): void {}
      removeEventListener(): void {}
    }

    vi.stubGlobal("VideoEncoder", StubVideoEncoder);

    const writtenChunks: ProxyStreamChunk[] = [];
    const proxyStream: IProxyWriteStream = {
      writable: new WritableStream<ProxyStreamChunk>({
        write(chunk) {
          writtenChunks.push(chunk);
        },
      }),
      async commit() {},
      async abort() {},
    };

    const backend = createMediabunnyProxyBackend();
    const { encoder, output, connectOnEncodedChunk } = backend.createOutputAndEncoder({
      widthPx: 1280,
      heightPx: 720,
      bitrateBps: 2_500_000,
      proxyStream,
    });

    const muxPromises: Promise<void>[] = [];
    connectOnEncodedChunk(async (chunk, meta) => {
      const p = output.addEncodedVideoPacket(chunk, meta);
      muxPromises.push(p);
      await p;
    });

    await output.start();
    encoder.encode(
      { timestamp: 0, duration: 33_333, displayWidth: 1280, displayHeight: 720, close() {} },
      { keyFrame: true },
    );
    await encoder.flush();
    await Promise.all(muxPromises);
    await output.finalize();
    encoder.close();

    expect(configuredConfigs).toHaveLength(1);
    expect(writtenChunks.length).toBeGreaterThan(0);
    expect(writtenChunks[0]?.type).toBe("write");
    expect(typeof writtenChunks[0]?.position).toBe("number");
  });
});
