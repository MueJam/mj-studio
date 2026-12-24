import type { Transaction, TransactionBuilder } from "@muejam/sdk";
import { decodeTimelineSnapshotCbor, encodeTimelineSnapshotCbor } from "../timeline/cbor-snapshot";
import { createTimelineKernelPort } from "../timeline/kernel-factory";
import type { TimelineKernelPort } from "../timeline/kernel-types";
import { materializeTimelineModel } from "../timeline/materialize";
import { mergeDecodedTimeline } from "../timeline/snapshot-merge";
import { type CompileContext, compileTransaction } from "../timeline/transaction-compiler";
import type { TimelineItemView, TimelineViewModel } from "../timeline/types";
import type { StudioMediaBinItem } from "../viewport/types";

export interface KernelApplyArgs {
  readonly projectId: string;
  readonly model: TimelineViewModel;
  readonly binItems: readonly StudioMediaBinItem[];
  readonly label: string;
  readonly configure: (builder: TransactionBuilder) => void;
  readonly mutate: (port: TimelineKernelPort) => void;
  readonly hints?: Readonly<Record<string, Partial<TimelineItemView>>>;
}

export interface KernelApplyOutcome {
  readonly timeline: TimelineViewModel;
  readonly rev: number;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly kernelKind: "wasm" | "memory";
  readonly docHashHex: string;
  readonly transaction: Transaction;
}

export interface KernelRestoreArgs {
  readonly projectId: string;
  readonly model: TimelineViewModel;
  readonly binItems: readonly StudioMediaBinItem[];
}

export type KernelRestoreOutcome = Omit<KernelApplyOutcome, "transaction">;

export type KernelPortFactory = () => Promise<TimelineKernelPort>;

export class TimelineKernelBridge {
  private port: TimelineKernelPort | null = null;
  private projectId: string | null = null;
  private seq = 0;
  private readonly metadata = new Map<string, Partial<TimelineItemView>>();
  private readonly createPort: KernelPortFactory;

  public constructor(createPort?: KernelPortFactory) {
    this.createPort = createPort ?? (() => createTimelineKernelPort());
  }

  public reset(): void {
    if (this.port !== null) {
      this.port.dispose();
      this.port = null;
    }
    this.projectId = null;
    this.metadata.clear();
  }

  private seedMetadata(model: TimelineViewModel): void {
    this.metadata.clear();
    for (const track of model.tracks) {
      for (const item of track.items) {
        this.metadata.set(item.id, {
          label: item.label,
          ...(item.sourceId !== undefined ? { sourceId: item.sourceId } : {}),
          ...(item.peaks !== undefined ? { peaks: item.peaks } : {}),
        });
      }
    }
  }

  private metadataHints(
    extra?: Readonly<Record<string, Partial<TimelineItemView>>>,
  ): Readonly<Record<string, Partial<TimelineItemView>>> {
    const merged: Record<string, Partial<TimelineItemView>> = {};
    for (const [id, hint] of this.metadata) merged[id] = hint;
    if (extra !== undefined) {
      for (const [id, hint] of Object.entries(extra)) {
        merged[id] = { ...(merged[id] ?? {}), ...hint };
        this.metadata.set(id, { ...(this.metadata.get(id) ?? {}), ...hint });
      }
    }
    return merged;
  }

  public async ensure(
    projectId: string,
    model: TimelineViewModel,
    binItems: readonly StudioMediaBinItem[],
  ): Promise<TimelineKernelPort> {
    if (this.port !== null && this.projectId === projectId) return this.port;
    this.reset();
    this.seedMetadata(model);
    const materialized = materializeTimelineModel(model, binItems);
    const cbor = encodeTimelineSnapshotCbor(materialized, binItems);
    const candidate = await this.createPort();
    try {
      candidate.loadSnapshotCbor(cbor);
    } catch (error) {
      if (candidate.kind !== "wasm") {
        candidate.dispose();
        throw error;
      }
      candidate.dispose();
      const { MemoryTimelineKernelPort } = await import("../timeline/memory-port");
      const fallback = new MemoryTimelineKernelPort();
      fallback.loadSnapshotCbor(cbor);
      this.port = fallback;
      this.projectId = projectId;
      return fallback;
    }
    this.port = candidate;
    this.projectId = projectId;
    return candidate;
  }

  public async apply(args: KernelApplyArgs): Promise<KernelApplyOutcome> {
    const port = await this.ensure(args.projectId, args.model, args.binItems);
    this.seq += 1;
    const context: CompileContext = {
      baseRev: port.snapshotRev(),
      seq: this.seq,
      label: args.label,
    };
    const transaction = compileTransaction(context, args.configure);
    args.mutate(port);
    const decoded = decodeTimelineSnapshotCbor(port.canonicalSnapshotCbor());
    return {
      timeline: mergeDecodedTimeline(decoded, args.model, this.metadataHints(args.hints)),
      rev: port.snapshotRev(),
      canUndo: port.canUndo(),
      canRedo: port.canRedo(),
      kernelKind: port.kind,
      docHashHex: port.docHashHex(),
      transaction,
    };
  }

  private decodeOutcome(port: TimelineKernelPort, args: KernelRestoreArgs): KernelRestoreOutcome {
    const decoded = decodeTimelineSnapshotCbor(port.canonicalSnapshotCbor());
    return {
      timeline: mergeDecodedTimeline(decoded, args.model, this.metadataHints()),
      rev: port.snapshotRev(),
      canUndo: port.canUndo(),
      canRedo: port.canRedo(),
      kernelKind: port.kind,
      docHashHex: port.docHashHex(),
    };
  }

  public async undo(args: KernelRestoreArgs): Promise<KernelRestoreOutcome | null> {
    const port = await this.ensure(args.projectId, args.model, args.binItems);
    if (!port.undo()) return null;
    return this.decodeOutcome(port, args);
  }

  public async redo(args: KernelRestoreArgs): Promise<KernelRestoreOutcome | null> {
    const port = await this.ensure(args.projectId, args.model, args.binItems);
    if (!port.redo()) return null;
    return this.decodeOutcome(port, args);
  }
}
