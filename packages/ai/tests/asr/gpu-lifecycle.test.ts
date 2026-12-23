import { describe, expect, it, vi } from "vitest";
import { AsrGpuLifecycle } from "../../src/asr/gpu-lifecycle";
import type {
  IAsrGpuBufferPort,
  IAsrGpuDeviceLostInfo,
  IAsrGpuDevicePort,
} from "../../src/asr/types";

function createFakeGpu() {
  let resolveLost!: (info: IAsrGpuDeviceLostInfo) => void;
  const lost = new Promise<IAsrGpuDeviceLostInfo>((resolve) => {
    resolveLost = resolve;
  });
  const callOrder: string[] = [];
  const destroy = vi.fn(() => {
    callOrder.push("device.destroy");
    resolveLost({ reason: "destroyed", message: "intentional destroy" });
  });
  const adapter = {
    requestDevice: vi.fn(async () => ({ lost, destroy })),
  };
  return { adapter, destroy, resolveLost, callOrder };
}

describe("AsrGpuLifecycle", () => {
  it("disposes backend before destroying buffers and device, with zero false device-lost", async () => {
    const gpu = createFakeGpu();
    const onDeviceLost = vi.fn();
    const lifecycle = new AsrGpuLifecycle({ adapter: gpu.adapter, onDeviceLost });
    await lifecycle.acquireDevice();

    const buf1: IAsrGpuBufferPort = { destroy: vi.fn(() => gpu.callOrder.push("buf1.destroy")) };
    const buf2: IAsrGpuBufferPort = { destroy: vi.fn(() => gpu.callOrder.push("buf2.destroy")) };
    lifecycle.trackBuffer(buf1);
    lifecycle.trackBuffer(buf2);
    expect(lifecycle.retainedBufferCount).toBe(2);

    const metrics = await lifecycle.teardown(() => {
      gpu.callOrder.push("backend.dispose");
    });
    expect(metrics.destroyed).toBe(true);
    expect(metrics.destroyedBufferCount).toBe(2);
    expect(metrics.retainedBufferCount).toBe(0);
    expect(gpu.callOrder).toEqual([
      "backend.dispose",
      "buf1.destroy",
      "buf2.destroy",
      "device.destroy",
    ]);

    // Wait one microtask for `device.lost` promise reaction.
    await Promise.resolve();
    expect(onDeviceLost).not.toHaveBeenCalled();

    // Idempotent second teardown.
    const second = await lifecycle.teardown();
    expect(second.destroyed).toBe(false);
    expect(gpu.destroy).toHaveBeenCalledTimes(1);
  });

  it("still destroys all buffers and device if backend.dispose throws", async () => {
    const gpu = createFakeGpu();
    const lifecycle = new AsrGpuLifecycle({ adapter: gpu.adapter });
    await lifecycle.acquireDevice();
    const buf: IAsrGpuBufferPort = { destroy: vi.fn() };
    lifecycle.trackBuffer(buf);

    const metrics = await lifecycle.teardown(() => {
      throw new Error("dispose failure");
    });
    expect(metrics.destroyed).toBe(true);
    expect(metrics.retainedBufferCount).toBe(0);
    expect(buf.destroy).toHaveBeenCalledTimes(1);
    expect(gpu.destroy).toHaveBeenCalledTimes(1);
  });

  it("fires onDeviceLost on unexpected GPU device loss before teardown", async () => {
    const gpu = createFakeGpu();
    const onDeviceLost = vi.fn();
    const lifecycle = new AsrGpuLifecycle({ adapter: gpu.adapter, onDeviceLost });
    await lifecycle.acquireDevice();

    gpu.resolveLost({ reason: "unknown", message: "driver reset" });
    await Promise.resolve();
    await Promise.resolve();
    expect(onDeviceLost).toHaveBeenCalledWith({ reason: "unknown", message: "driver reset" });
    expect(lifecycle.isDeviceActive).toBe(false);
    await lifecycle.acquireDevice();
    expect(gpu.adapter.requestDevice).toHaveBeenCalledTimes(2);
  });

  it("single-flights concurrent acquireDevice calls and never leaks a superseded device", async () => {
    let releaseDevice!: (device: IAsrGpuDevicePort) => void;
    const devicePromise = new Promise<IAsrGpuDevicePort>((resolve) => {
      releaseDevice = resolve;
    });
    const destroy = vi.fn();
    const requestDevice = vi.fn(() => devicePromise);
    const lifecycle = new AsrGpuLifecycle({ adapter: { requestDevice } });

    const first = lifecycle.acquireDevice();
    const second = lifecycle.acquireDevice();
    expect(requestDevice).toHaveBeenCalledTimes(1);
    releaseDevice({ lost: new Promise(() => {}), destroy });
    const [a, b] = await Promise.all([first, second]);
    expect(a).toBe(b);
    await lifecycle.teardown();
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it("disposes backend and destroys stale buffers even without a live device", async () => {
    const dispose = vi.fn();
    const lifecycle = new AsrGpuLifecycle({
      adapter: {
        requestDevice: vi.fn<() => Promise<IAsrGpuDevicePort>>(async () => ({
          lost: new Promise<IAsrGpuDeviceLostInfo>(() => {}),
          destroy() {},
        })),
      },
    });
    const idleMetrics = await lifecycle.teardown(dispose);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(idleMetrics.destroyed).toBe(false);

    const gpu = createFakeGpu();
    const active = new AsrGpuLifecycle({ adapter: gpu.adapter });
    await active.acquireDevice();
    await active.teardown();
    const lateBuffer: IAsrGpuBufferPort = { destroy: vi.fn() };
    expect(() => active.trackBuffer(lateBuffer)).toThrowError(
      expect.objectContaining({ code: "ASR_ABORTED" }),
    );
    expect(lateBuffer.destroy).toHaveBeenCalledTimes(1);
    expect(active.retainedBufferCount).toBe(0);

    const fresh = createFakeGpu();
    const rebound = new AsrGpuLifecycle({ adapter: fresh.adapter });
    const staleDevice = await rebound.acquireDevice();
    const staleTracker = rebound.bufferTrackerFor(staleDevice);
    await rebound.teardown();
    const nextDevice = await rebound.acquireDevice();
    expect(nextDevice).not.toBe(staleDevice);
    const staleBuffer: IAsrGpuBufferPort = { destroy: vi.fn() };
    expect(() => staleTracker(staleBuffer)).toThrowError(
      expect.objectContaining({ code: "ASR_ABORTED" }),
    );
    expect(staleBuffer.destroy).toHaveBeenCalledTimes(1);
    expect(rebound.retainedBufferCount).toBe(0);
  });

  it("bounds a hung backend.dispose() and still destroys buffers and device", async () => {
    const gpu = createFakeGpu();
    const lifecycle = new AsrGpuLifecycle({ adapter: gpu.adapter });
    await lifecycle.acquireDevice();
    const buf: IAsrGpuBufferPort = { destroy: vi.fn() };
    lifecycle.trackBuffer(buf);
    const startMs = performance.now();
    const metrics = await lifecycle.teardown(() => new Promise<void>(() => {}));
    expect(performance.now() - startMs).toBeLessThan(400);
    expect(metrics).toMatchObject({
      destroyed: true,
      destroyedBufferCount: 1,
      retainedBufferCount: 0,
    });
    expect(buf.destroy).toHaveBeenCalledTimes(1);
    expect(gpu.destroy).toHaveBeenCalledTimes(1);
  });

  it("destroys a device that resolves after teardown began", async () => {
    let releaseDevice!: (device: IAsrGpuDevicePort) => void;
    const requestDevice = vi.fn(
      () =>
        new Promise<IAsrGpuDevicePort>((resolve) => {
          releaseDevice = resolve;
        }),
    );
    const destroy = vi.fn();
    const lifecycle = new AsrGpuLifecycle({ adapter: { requestDevice } });
    const pending = lifecycle.acquireDevice();
    await lifecycle.teardown();
    releaseDevice({ lost: new Promise(() => {}), destroy });
    await expect(pending).rejects.toMatchObject({ code: "ASR_ABORTED" });
    expect(destroy).toHaveBeenCalledTimes(1);
    expect(lifecycle.retainedBufferCount).toBe(0);
  });

  it("starts a fresh acquisition after teardown even while a pre-teardown request is pending", async () => {
    const resolvers: Array<(device: IAsrGpuDevicePort) => void> = [];
    const requestDevice = vi.fn(
      () =>
        new Promise<IAsrGpuDevicePort>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    const lifecycle = new AsrGpuLifecycle({ adapter: { requestDevice } });
    const first = lifecycle.acquireDevice();
    await lifecycle.teardown();
    const second = lifecycle.acquireDevice();
    expect(requestDevice).toHaveBeenCalledTimes(2);

    const destroyFirst = vi.fn();
    resolvers[0]?.({
      lost: new Promise<IAsrGpuDeviceLostInfo>(() => {}),
      destroy: destroyFirst,
    });
    await expect(first).rejects.toMatchObject({ code: "ASR_ABORTED" });
    expect(destroyFirst).toHaveBeenCalledTimes(1);

    const destroySecond = vi.fn();
    resolvers[1]?.({
      lost: new Promise<IAsrGpuDeviceLostInfo>(() => {}),
      destroy: destroySecond,
    });
    const active = await second;
    expect(active).toBeDefined();
    expect(lifecycle.isDeviceActive).toBe(true);
    const finalMetrics = await lifecycle.teardown();
    expect(finalMetrics.destroyed).toBe(true);
    expect(destroySecond).toHaveBeenCalledTimes(1);
  });
});
