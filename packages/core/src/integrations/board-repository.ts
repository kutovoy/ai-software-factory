import type { SQL } from 'bun';
import {
  getIntegration,
  upsertIntegration,
  type IntegrationRecord,
} from './repository';
import type { BoardThreadStatus } from './board';

/**
 * Board thread + lease persistence (change `add-vercel-board-integration`).
 *
 * A thread binds one work item to one Board root message. `last_projected_event_id` is the
 * projector cursor: the worker posts every `work_item_events` row above it and then advances
 * the cursor. Delivery is at-least-once, so a crash can duplicate one message; the marker in
 * the text (`factory:event:<id>`) makes a duplicate visible instead of silent.
 */

export interface BoardThreadRecord {
  id: string;
  factory: string;
  workItemId: string;
  boardUrl: string;
  channel: string;
  rootMessageId: string;
  taskId: string | null;
  leaseActor: string | null;
  leaseExpiresAt: string | null;
  lastProjectedEventId: number;
  status: BoardThreadStatus;
  createdAt: string | null;
  updatedAt: string | null;
}

interface BoardThreadRow {
  id: string;
  factory: string;
  work_item_id: string;
  board_url: string;
  channel: string;
  root_message_id: string;
  task_id: string | null;
  lease_actor: string | null;
  lease_expires_at: unknown;
  last_projected_event_id: number | string;
  status: string;
  created_at: unknown;
  updated_at: unknown;
}

function iso(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function mapThread(row: BoardThreadRow): BoardThreadRecord {
  return {
    id: row.id,
    factory: row.factory,
    workItemId: row.work_item_id,
    boardUrl: row.board_url,
    channel: row.channel,
    rootMessageId: row.root_message_id,
    taskId: row.task_id,
    leaseActor: row.lease_actor,
    leaseExpiresAt: iso(row.lease_expires_at),
    lastProjectedEventId: Number(row.last_projected_event_id),
    status: row.status as BoardThreadStatus,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

/** Board threads use `bt_` + a 26-character Crockford base32 ULID. */
export const BOARD_THREAD_ID_RE = /^bt_[0-9A-HJKMNP-TV-Z]{26}$/;

const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** A dependency-free ULID (48-bit time + 80-bit randomness, Crockford base32). */
export function newBoardThreadId(now: number = Date.now()): string {
  let time = '';
  let remaining = now;
  for (let index = 0; index < 10; index += 1) {
    time = CROCKFORD[remaining % 32] + time;
    remaining = Math.floor(remaining / 32);
  }
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  let random = '';
  for (const byte of bytes) random += CROCKFORD[byte % 32];
  return `bt_${time}${random}`;
}

/* -------------------------------------------------------------- integration */

export async function getBoardIntegration(
  sql: SQL,
  factory: string,
): Promise<IntegrationRecord | null> {
  return getIntegration(sql, factory, 'board');
}

export interface UpsertBoardIntegrationArgs {
  factory: string;
  secretRef: string;
  webhookSecretRef: string | null;
  config: Record<string, unknown>;
  enabled: boolean;
}

export async function upsertBoardIntegration(
  sql: SQL,
  args: UpsertBoardIntegrationArgs,
): Promise<IntegrationRecord> {
  return upsertIntegration(sql, {
    factory: args.factory,
    provider: 'board',
    secretRef: args.secretRef,
    webhookSecretRef: args.webhookSecretRef,
    repos: [],
    config: args.config,
    dryRun: false,
    enabled: args.enabled,
  });
}

/* ------------------------------------------------------------------ threads */

export interface CreateBoardThreadArgs {
  factory: string;
  workItemId: string;
  boardUrl: string;
  channel: string;
  rootMessageId: string;
  taskId?: string | null;
}

export async function createBoardThread(
  sql: SQL,
  args: CreateBoardThreadArgs,
): Promise<BoardThreadRecord> {
  const id = newBoardThreadId();
  const rows = (await sql`
    insert into board_threads (
      id, factory, work_item_id, board_url, channel, root_message_id, task_id
    ) values (
      ${id}, ${args.factory}, ${args.workItemId}, ${args.boardUrl}, ${args.channel},
      ${args.rootMessageId}, ${args.taskId ?? null}
    )
    on conflict (work_item_id) do update set
      board_url = excluded.board_url,
      channel = excluded.channel,
      root_message_id = excluded.root_message_id,
      task_id = coalesce(excluded.task_id, board_threads.task_id),
      updated_at = now()
    returning *
  `) as BoardThreadRow[];
  return mapThread(rows[0] as BoardThreadRow);
}

export async function getBoardThread(sql: SQL, id: string): Promise<BoardThreadRecord | null> {
  const rows = (await sql`
    select * from board_threads where id = ${id} limit 1
  `) as BoardThreadRow[];
  return rows[0] ? mapThread(rows[0]) : null;
}

export async function getBoardThreadByWorkItem(
  sql: SQL,
  workItemId: string,
): Promise<BoardThreadRecord | null> {
  const rows = (await sql`
    select * from board_threads where work_item_id = ${workItemId} limit 1
  `) as BoardThreadRow[];
  return rows[0] ? mapThread(rows[0]) : null;
}

export async function getBoardThreadByRoot(
  sql: SQL,
  factory: string,
  boardUrl: string,
  rootMessageId: string,
): Promise<BoardThreadRecord | null> {
  const rows = (await sql`
    select * from board_threads
    where factory = ${factory} and board_url = ${boardUrl} and root_message_id = ${rootMessageId}
    limit 1
  `) as BoardThreadRow[];
  return rows[0] ? mapThread(rows[0]) : null;
}

export async function listBoardThreads(
  sql: SQL,
  factory: string,
  limit = 100,
): Promise<BoardThreadRecord[]> {
  const rows = (await sql`
    select * from board_threads
    where factory = ${factory}
    order by updated_at desc
    limit ${Math.min(Math.max(limit, 1), 500)}
  `) as BoardThreadRow[];
  return rows.map(mapThread);
}

/**
 * Threads with at least one unprojected event. The projector is per factory so one noisy
 * board cannot starve another.
 */
export async function listBoardThreadsDueForProjection(
  sql: SQL,
  factory: string,
  limit = 25,
): Promise<BoardThreadRecord[]> {
  const rows = (await sql`
    select t.* from board_threads t
    where t.factory = ${factory}
      and t.status = 'open'
      and exists (
        select 1 from work_item_events e
        where e.work_item_id = t.work_item_id
          and e.id > t.last_projected_event_id
      )
    order by t.updated_at asc
    limit ${Math.min(Math.max(limit, 1), 200)}
  `) as BoardThreadRow[];
  return rows.map(mapThread);
}

export async function advanceBoardProjection(
  sql: SQL,
  id: string,
  eventId: number,
): Promise<void> {
  await sql`
    update board_threads
    set last_projected_event_id = greatest(last_projected_event_id, ${eventId}),
        updated_at = now()
    where id = ${id}
  `;
}

export async function closeBoardThread(sql: SQL, id: string): Promise<void> {
  await sql`
    update board_threads set status = 'closed', lease_actor = null, lease_expires_at = null,
      updated_at = now()
    where id = ${id}
  `;
}

export async function touchBoardThread(sql: SQL, id: string): Promise<void> {
  await sql`update board_threads set updated_at = now() where id = ${id}`;
}

/* ------------------------------------------------------------------- leases */

export async function claimBoardLease(
  sql: SQL,
  id: string,
  actor: string,
  expiresAt: string,
): Promise<BoardThreadRecord | null> {
  // Atomic claim: only a free, expired, or same-actor lease can be taken.
  const rows = (await sql`
    update board_threads set
      lease_actor = ${actor},
      lease_expires_at = ${expiresAt},
      updated_at = now()
    where id = ${id}
      and status = 'open'
      and (
        lease_actor is null
        or lease_actor = ${actor}
        or lease_expires_at is null
        or lease_expires_at <= now()
      )
    returning *
  `) as BoardThreadRow[];
  return rows[0] ? mapThread(rows[0]) : null;
}

export async function releaseBoardLease(
  sql: SQL,
  id: string,
  actor: string,
): Promise<void> {
  await sql`
    update board_threads set lease_actor = null, lease_expires_at = null, updated_at = now()
    where id = ${id} and lease_actor = ${actor}
  `;
}

export async function setBoardThreadTask(
  sql: SQL,
  id: string,
  taskId: string | null,
): Promise<void> {
  await sql`
    update board_threads set task_id = ${taskId}, updated_at = now() where id = ${id}
  `;
}
