import { type MuejamDatabase, projects, projectTxLog, workspaces } from "@muejam/db";
import { and, desc, eq, gt } from "drizzle-orm";
import type { IProjectsRepository, ProjectDto, ProjectTxEntryDto } from "../routes/projects";

type ProjectRow = typeof projects.$inferSelect;
type ProjectTxRow = typeof projectTxLog.$inferSelect;

function mapProject(row: ProjectRow): ProjectDto {
  return {
    id: row.id,
    ownerId: row.ownerId,
    workspaceId: row.workspaceId,
    title: row.title,
    timelineRev: row.timelineRev,
    width: row.width,
    height: row.height,
    fpsNum: row.fpsNum,
    fpsDen: row.fpsDen,
    colorSpace: row.colorSpace,
    audioSampleRate: row.audioSampleRate,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function mapTx(row: ProjectTxRow): ProjectTxEntryDto {
  return {
    rev: row.rev,
    txId: row.txId,
    opsCborBase64: bytesToBase64(row.opsCbor),
    provenanceJson: (row.provenanceJson ?? {}) as Readonly<Record<string, unknown>>,
  };
}

async function ensureWorkspaceId(db: MuejamDatabase, ownerId: string): Promise<string> {
  const existing = await db
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(eq(workspaces.ownerId, ownerId))
    .limit(1);
  if (existing[0] !== undefined) return existing[0].id;
  const inserted = await db
    .insert(workspaces)
    .values({ ownerId, name: "Personal" })
    .returning({ id: workspaces.id });
  const row = inserted[0];
  if (row === undefined) throw new Error("Failed to create workspace.");
  return row.id;
}

/** PostgreSQL-backed projects repository (shared DB behind Hasura). */
export function createDrizzleProjectsRepository(db: MuejamDatabase): IProjectsRepository {
  return {
    async listByOwner(ownerId) {
      const rows = await db
        .select()
        .from(projects)
        .where(eq(projects.ownerId, ownerId))
        .orderBy(desc(projects.updatedAt));
      return rows.map(mapProject);
    },

    async findByIdForOwner(ownerId, projectId) {
      const rows = await db
        .select()
        .from(projects)
        .where(and(eq(projects.ownerId, ownerId), eq(projects.id, projectId)))
        .limit(1);
      return rows[0] === undefined ? null : mapProject(rows[0]);
    },

    async create(ownerId, input) {
      const workspaceId = await ensureWorkspaceId(db, ownerId);
      const inserted = await db
        .insert(projects)
        .values({
          ownerId,
          workspaceId,
          title: input.title,
          width: input.width,
          height: input.height,
          fpsNum: input.fpsNum,
          fpsDen: input.fpsDen,
          colorSpace: input.colorSpace,
          audioSampleRate: input.audioSampleRate,
        })
        .returning();
      const row = inserted[0];
      if (row === undefined) throw new Error("Failed to insert project.");
      return mapProject(row);
    },

    async update(ownerId, projectId, input) {
      const updated = await db
        .update(projects)
        .set({ ...input, updatedAt: new Date() })
        .where(and(eq(projects.ownerId, ownerId), eq(projects.id, projectId)))
        .returning();
      return updated[0] === undefined ? null : mapProject(updated[0]);
    },

    async remove(ownerId, projectId) {
      const deleted = await db
        .delete(projects)
        .where(and(eq(projects.ownerId, ownerId), eq(projects.id, projectId)))
        .returning({ id: projects.id });
      return deleted.length > 0;
    },

    async listTxSince(ownerId, projectId, sinceRev) {
      const project = await db
        .select({ id: projects.id })
        .from(projects)
        .where(and(eq(projects.ownerId, ownerId), eq(projects.id, projectId)))
        .limit(1);
      if (project[0] === undefined) return null;
      const rows = await db
        .select()
        .from(projectTxLog)
        .where(and(eq(projectTxLog.projectId, projectId), gt(projectTxLog.rev, sinceRev)))
        .orderBy(projectTxLog.rev);
      return rows.map(mapTx);
    },

    async appendTxAtomic(ownerId, projectId, input) {
      return db.transaction(async (tx) => {
        const current = await tx
          .select({ id: projects.id, timelineRev: projects.timelineRev })
          .from(projects)
          .where(and(eq(projects.ownerId, ownerId), eq(projects.id, projectId)))
          .limit(1);
        const row = current[0];
        if (row === undefined) return { ok: false as const, reason: "not_found" as const };
        if (row.timelineRev !== input.baseRev) {
          const missingRows = await tx
            .select()
            .from(projectTxLog)
            .where(and(eq(projectTxLog.projectId, projectId), gt(projectTxLog.rev, input.baseRev)))
            .orderBy(projectTxLog.rev);
          return {
            ok: false as const,
            reason: "conflict" as const,
            currentRev: row.timelineRev,
            missing: missingRows.map(mapTx),
          };
        }
        const nextRev = input.baseRev + 1;
        await tx.insert(projectTxLog).values({
          projectId,
          rev: nextRev,
          txId: input.txId,
          opsCbor: base64ToBytes(input.opsCborBase64),
          provenanceJson: input.provenanceJson,
        });
        await tx
          .update(projects)
          .set({ timelineRev: nextRev, updatedAt: new Date() })
          .where(and(eq(projects.ownerId, ownerId), eq(projects.id, projectId)));
        return { ok: true as const, rev: nextRev };
      });
    },
  };
}
