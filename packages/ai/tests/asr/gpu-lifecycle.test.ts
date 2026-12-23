import { describe, expect, it, vi } from "vitest";
import { AsrGpuLifecycle } from "../../src/asr/gpu-lifecycle";
import type { IAsrGpuBufferPort, IAsrGpuDeviceLostInfo } from "../../src/asr/types";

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
});
