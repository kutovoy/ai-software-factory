import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Hono } from 'hono';
import { z } from 'zod';
import {
  BoardClient,
  BOARD_DEFAULT_CONFIG,
  boardEventKey,
  boardWorkItemTitle,
  claimBoardLease,
  createBoardThread,
  frameBoardText,
  gateToken,
  getBoardIntegration,
  getBoardThread,
  getBoardThreadByRoot,
  getBoardThreadByWorkItem,
  getPendingGate,
  getWorkItem,
  leaseExpiry,
  listBoardThreads,
  markWebhookDelivery,
  matchBoardEvent,
  normalizeBoardEvent,
  parseBoardConnectionConfig,
  parseGateCommand,
  recordWebhookDelivery,
  releaseBoardLease,
  tokensMatch,
  upsertBoardIntegration,
  workItemThreadRoot,
  type BoardConnectionConfig,
  type BoardEvent,
  type BoardThreadRecord,
  type IntegrationRecord,
} from '@factory/core';
import { getSql } from '@factory/orchestration';
import type { ApiConfig } from './config';
import { ApiError, invalidRequest } from './errors';
import { factoryIdForKey, resolveFactory, resolveFactoryDir } from './factories';
import { log } from './logger';
import { API_PREFIX } from './routes';
import { isSecretConfigured, looksLikeSecretValue, resolveSecret } from './secrets';
import { createWorkItemForApi } from './work-items';
import { submitGateDecisionForApi } from './work-items';

/**
 * Vercel Board integration (change `add-vercel-board-integration`).
 *
 * Inbound: a board watcher (deployed beside the board) POSTs the event it saw to
 * `/factories/{id}/integrations/board/events`, signed with the factory's shared HMAC key.
 * A matching root message or task creates a normal work item; a verified reply carrying the
 * gate token decides a pending gate.
 *
 * Outbound: the worker's projector (`projectBoardFactory`) replies in the thread with the
 * deterministic work-item event projection. The factory never becomes a second source of
 * truth: the board holds the conversation, the factory holds definitions and evidence.
 */

const BOARD_MAX_TITLE = 200;

export const boardIntegrationBodySchema = z
  .object({
    /** Board mount URL, e.g. `https://www.example.com/api/board`. */
    boardUrl: z.string().url().max(500),
    /** Channel (or subtree with a trailing slash) the watcher tails. */
    channel: z.string().min(1).max(200),
    /** Secret *name* holding the OIDC bearer token (audience = boardUrl). */
    secretRef: z.string().min(1).max(120),
    /** Secret *name* holding the shared HMAC key for inbound watcher events. */
    webhookSecretRef: z.string().min(1).max(120).optional(),
    /** Labels that qualify a message (`factory-ready` or `step=fix`). */
    labels: z.array(z.string().min(1).max(80)).max(20).optional(),
    source: z.string().min(1).max(120).optional(),
    autoCreate: z.boolean().optional(),
    projectUpdates: z.boolean().optional(),
    gateReplies: z.boolean().optional(),
    taskLeases: z.boolean().optional(),
    leaseTtlMs: z.number().int().min(60_000).max(24 * 60 * 60 * 1000).optional(),
    maxEventsPerMinute: z.number().int().min(1).max(600).optional(),
    enabled: z.boolean().optional(),
  })
  .strict();

export type BoardIntegrationBody = z.infer<typeof boardIntegrationBodySchema>;

export interface BoardIntegrationView {
  configured: boolean;
  provider: 'board';
  factory: string;
  boardUrl: string | null;
  channel: string | null;
  secretRef: string | null;
  webhookSecretRef: string | null;
  secretConfigured: boolean;
  webhookSecretConfigured: boolean;
  labels: string[];
  source: string | null;
  autoCreate: boolean;
  projectUpdates: boolean;
  gateReplies: boolean;
  taskLeases: boolean;
  leaseTtlMs: number;
  maxEventsPerMinute: number;
  enabled: boolean;
  /** Where the board watcher POSTs its events (the console shows it verbatim). */
  eventsUrl: string;
  updatedAt: string | null;
}

export interface BoardThreadView {
  id: string;
  workItemId: string;
  boardUrl: string;
  channel: string;
  rootMessageId: string;
  taskId: string | null;
  leaseActor: string | null;
  leaseExpiresAt: string | null;
  lastProjectedEventId: number;
  status: string;
  createdAt: string | null;
  updatedAt: string | null;
}

function eventsUrlFor(config: ApiConfig, factoryId: string | null): string {
  const base = config.webhookPublicUrl.replace(/\/+$/, '');
  if (!factoryId) return `${base}${API_PREFIX}/factories/{factoryId}/integrations/board/events`;
  return `${base}${API_PREFIX}/factories/${factoryId}/integrations/board/events`;
}

export function boardView(
  config: ApiConfig,
  factory: string,
  factoryId: string | null,
  record: IntegrationRecord | null,
): BoardIntegrationView {
  const parsed = record ? parseBoardConnectionConfig(record.config) : BOARD_DEFAULT_CONFIG;
  return {
    configured: Boolean(record),
    provider: 'board',
    factory,
    boardUrl: record ? parsed.boardUrl : null,
    channel: record ? parsed.channel : null,
    secretRef: record?.secretRef ?? null,
    webhookSecretRef: record?.webhookSecretRef ?? null,
    secretConfigured: record ? isSecretConfigured(record.secretRef) : false,
    webhookSecretConfigured: isSecretConfigured(record?.webhookSecretRef ?? ''),
    labels: parsed.labels,
    source: parsed.source,
    autoCreate: parsed.autoCreate,
    projectUpdates: parsed.projectUpdates,
    gateReplies: parsed.gateReplies,
    taskLeases: parsed.taskLeases,
    leaseTtlMs: parsed.leaseTtlMs,
    maxEventsPerMinute: parsed.maxEventsPerMinute,
    enabled: record?.enabled ?? false,
    eventsUrl: eventsUrlFor(config, factoryId),
    updatedAt: record?.updatedAt ?? null,
  };
}

export async function getBoardForApi(
  config: ApiConfig,
  factory: string,
): Promise<BoardIntegrationView> {
  resolveFactoryDir(config, factory);
  const sql = getSql();
  const [record, factoryId] = await Promise.all([
    getBoardIntegration(sql, factory),
    factoryIdForKey(factory),
  ]);
  return boardView(config, factory, factoryId, record);
}

export async function configureBoardForApi(
  config: ApiConfig,
  factory: string,
  body: BoardIntegrationBody,
): Promise<BoardIntegrationView> {
  resolveFactoryDir(config, factory);

  if (looksLikeSecretValue(body.secretRef)) {
    throw invalidRequest('secretRef must be a secret name, never a token value', {
      secretRef: '***',
    });
  }
  if (body.webhookSecretRef && looksLikeSecretValue(body.webhookSecretRef)) {
    throw invalidRequest('webhookSecretRef must be a secret name, never a value', {
      webhookSecretRef: '***',
    });
  }

  const parsed = parseBoardConnectionConfig({
    ...body,
    labels: body.labels ?? BOARD_DEFAULT_CONFIG.labels,
  });
  if (parsed.enabled && !parsed.webhookSecretRef) {
    throw invalidRequest('an enabled Board integration needs a watcher webhook secret reference', {
      webhookSecretRef: null,
    });
  }

  const sql = getSql();
  const record = await upsertBoardIntegration(sql, {
    factory,
    secretRef: body.secretRef,
    webhookSecretRef: body.webhookSecretRef ?? null,
    config: {
      boardUrl: parsed.boardUrl,
      channel: parsed.channel,
      labels: parsed.labels,
      source: parsed.source,
      autoCreate: parsed.autoCreate,
      projectUpdates: parsed.projectUpdates,
      gateReplies: parsed.gateReplies,
      taskLeases: parsed.taskLeases,
      leaseTtlMs: parsed.leaseTtlMs,
      maxEventsPerMinute: parsed.maxEventsPerMinute,
      enabled: parsed.enabled,
    },
    enabled: parsed.enabled,
  });
  const factoryId = await factoryIdForKey(factory);
  return boardView(config, factory, factoryId, record);
}

/* ------------------------------------------------------------- signature */

export function signBoardPayload(raw: string, secret: string): string {
  return `sha256=${createHmac('sha256', secret).update(raw, 'utf8').digest('hex')}`;
}

export function verifyBoardSignature(
  raw: string,
  header: string | null | undefined,
  secret: string,
): boolean {
  if (!header || !secret) return false;
  const match = /^sha256=([0-9a-f]{64})$/i.exec(header.trim());
  if (!match) return false;
  const provided = Buffer.from(match[1] as string, 'hex');
  const expected = createHmac('sha256', secret).update(raw, 'utf8').digest();
  return expected.length === provided.length && timingSafeEqual(expected, provided);
}

/* --------------------------------------------------------------- inbound */

export interface BoardEventResult {
  status: 'accepted' | 'ignored' | 'rejected';
  reason: string;
  workItemId?: string;
  gate?: { stage: string; decision: string };
}

function boardSecret(config: BoardConnectionConfig): string | null {
  if (!config.webhookSecretRef) return null;
  return resolveSecret(config.webhookSecretRef) ?? null;
}

function assertEventSize(raw: string, limit: number): void {
  if (Buffer.byteLength(raw, 'utf8') > limit) {
    throw new ApiError('payload_too_large', 413, `board event exceeds the ${limit} byte cap`);
  }
}

async function assertBoardRateLimit(
  factory: string,
  maxPerMinute: number,
): Promise<void> {
  if (maxPerMinute <= 0) return;
  const sql = getSql();
  const rows = (await sql`
    select count(*)::int as count from webhook_deliveries
    where provider = 'board' and factory = ${factory}
      and created_at > now() - interval '1 minute'
  `) as { count: number }[];
  const count = Number(rows[0]?.count ?? 0);
  if (count >= maxPerMinute) {
    throw new ApiError(
      'rate_limited',
      429,
      `board events for this factory exceed ${maxPerMinute}/minute`,
      { factory, maxPerMinute },
    );
  }
}

function threadView(thread: BoardThreadRecord): BoardThreadView {
  return {
    id: thread.id,
    workItemId: thread.workItemId,
    boardUrl: thread.boardUrl,
    channel: thread.channel,
    rootMessageId: thread.rootMessageId,
    taskId: thread.taskId,
    leaseActor: thread.leaseActor,
    leaseExpiresAt: thread.leaseExpiresAt,
    lastProjectedEventId: thread.lastProjectedEventId,
    status: thread.status,
    createdAt: thread.createdAt,
    updatedAt: thread.updatedAt,
  };
}

async function createThreadForEvent(
  factory: string,
  boardConfig: BoardConnectionConfig,
  event: BoardEvent,
  workItemId: string,
): Promise<BoardThreadRecord> {
  const message = event.message;
  if (!message) throw invalidRequest('board event has no message');
  const sql = getSql();
  const thread = await createBoardThread(sql, {
    factory,
    workItemId,
    boardUrl: boardConfig.boardUrl,
    channel: event.channel ?? message.channel ?? boardConfig.channel,
    rootMessageId: message.id,
    taskId: event.task?.id ?? null,
  });

  // A task lease is advisory: claim it so a second agent does not pick the same work.
  if (boardConfig.taskLeases && event.task?.id) {
    const token = resolveSecret(boardConfig.secretRef);
    if (token) {
      try {
        const client = new BoardClient({ boardUrl: boardConfig.boardUrl, token });
        const claim = await client.claimTask(event.task.id, Math.min(300, Math.floor(boardConfig.leaseTtlMs / 1000)));
        await sql`
          update board_threads set
            lease_actor = ${claim.task.task?.by ?? event.task.by ?? 'factory'},
            lease_expires_at = ${claim.until},
            updated_at = now()
          where id = ${thread.id}
        `;
      } catch (error) {
        log('error', 'board_task_claim_failed', {
          factory,
          workItemId,
          taskId: event.task.id,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  return thread;
}

/**
 * Handle one signed board watcher event. The caller (route) supplies the raw body and the
 * signature header; this function owns verification, dedupe, filtering and the two actions
 * the factory supports (create work, decide a gate).
 */
export async function boardEventForApi(
  config: ApiConfig,
  factory: string,
  factoryId: string | null,
  raw: string,
  signature: string | null | undefined,
): Promise<BoardEventResult> {
  assertEventSize(raw, config.webhookMaxBytes);

  const sql = getSql();
  const integration = await getBoardIntegration(sql, factory);
  if (!integration) {
    throw new ApiError('board_not_configured', 409, 'the Board integration is not configured');
  }
  const boardConfig = parseBoardConnectionConfig(integration.config);
  if (!boardConfig.enabled) {
    throw new ApiError('board_disabled', 409, 'the Board integration is disabled');
  }

  const secret = boardSecret(boardConfig);
  if (!secret) {
    throw new ApiError(
      'board_secret_missing',
      409,
      `the webhook secret "${boardConfig.webhookSecretRef ?? ''}" is not configured`,
    );
  }
  if (!verifyBoardSignature(raw, signature, secret)) {
    throw new ApiError('invalid_signature', 401, 'board event signature verification failed');
  }

  await assertBoardRateLimit(factory, boardConfig.maxEventsPerMinute);

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    throw invalidRequest('board event is not valid JSON');
  }

  const event = normalizeBoardEvent(body);
  if (!event) {
    throw invalidRequest('board event is not a recognized board event', {
      supported: [
        'message.posted',
        'labels.changed',
        'task.created',
        'task.claimed',
        'task.completed',
        'task.failed',
      ],
    });
  }

  const delivery = await recordWebhookDelivery(sql, {
    provider: 'board',
    deliveryId: boardEventKey(event),
    event: event.event,
    action: null,
    factory,
    status: 'received',
    payload: event.payload,
    payloadBytes: Buffer.byteLength(raw, 'utf8'),
  });
  if (delivery.duplicate) {
    return { status: 'ignored', reason: 'duplicate_delivery' };
  }

  const finish = async (
    result: BoardEventResult,
  ): Promise<BoardEventResult> => {
    if (delivery.delivery) {
      await markWebhookDelivery(sql, {
        id: delivery.delivery.id,
        status: result.status,
        reason: result.reason,
        ...(result.workItemId ? { workItemId: result.workItemId } : {}),
      });
    }
    return result;
  };

  // A reply belongs to an existing thread; it may decide a gate, never create work.
  if (event.event === 'message.posted' && event.message?.re) {
    if (!boardConfig.gateReplies) {
      return finish({ status: 'ignored', reason: 'gate_replies_disabled' });
    }
    const message = event.message;
    const rootId = message.re ?? message.id;
    const thread =
      (await getBoardThreadByRoot(sql, factory, boardConfig.boardUrl, rootId)) ??
      (await getBoardThreadByRoot(sql, factory, boardConfig.boardUrl, message.id));
    const command = parseGateCommand(message.text);
    if (!command) {
      return finish({ status: 'ignored', reason: 'not_a_gate_command' });
    }

    const workItemId = command.workItemId ?? thread?.workItemId ?? null;
    if (!workItemId) {
      return finish({ status: 'ignored', reason: 'no_thread_for_reply' });
    }
    const pending = await getPendingGate(sql, {
      workItemId,
      ...(command.stage ? { stage: command.stage } : {}),
    });
    if (!pending) {
      return finish({ status: 'ignored', reason: 'no_pending_gate' });
    }

    const expected = gateToken(secret, {
      workItemId,
      stage: pending.stage,
      attempt: pending.attempt,
    });
    if (!tokensMatch(expected, command.token)) {
      return finish({ status: 'rejected', reason: 'invalid_gate_token', workItemId });
    }

    try {
      await submitGateDecisionForApi(
        config,
        workItemId,
        pending.stage,
        {
          decision: command.decision,
          actor: `board:${message.by ?? event.actor ?? 'unknown'}`,
          reason:
            command.reason ??
            `decided from board message ${message.id}${message.by ? ` by ${message.by}` : ''}`,
        },
        null,
        factoryId,
      );
    } catch (error) {
      log('error', 'board_gate_decision_failed', {
        factory,
        workItemId,
        stage: pending.stage,
        message: error instanceof Error ? error.message : String(error),
      });
      return finish({
        status: 'rejected',
        reason: error instanceof Error ? error.message : 'gate_decision_failed',
        workItemId,
      });
    }

    return finish({
      status: 'accepted',
      reason: 'gate_decided',
      workItemId,
      gate: { stage: pending.stage, decision: command.decision },
    });
  }

  // Everything else either creates work or is ignored.
  const match = matchBoardEvent(boardConfig, event);
  if (!match.matched) {
    return finish({ status: 'ignored', reason: match.reason });
  }

  const message = event.message;
  if (!message) return finish({ status: 'ignored', reason: 'no_message' });

  const title = boardWorkItemTitle(message);
  if (title.length > BOARD_MAX_TITLE) {
    throw invalidRequest(`board message title exceeds ${BOARD_MAX_TITLE} characters`);
  }

  const created = await createWorkItemForApi(
    config,
    factory,
    {
      title,
      type: 'task',
      source: 'board',
      sourceRef: {
        kind: 'board',
        id: message.id,
        url: `${boardConfig.boardUrl.replace(/\/+$/, '')}/messages/${encodeURIComponent(message.id)}`,
        channel: event.channel ?? message.channel,
        by: message.by,
        taskId: event.task?.id ?? null,
        untrusted: true,
      },
      prompt: frameBoardText(message, boardConfig.boardUrl),
    },
    null,
    factoryId,
  );

  await createThreadForEvent(factory, boardConfig, event, created.workItem.id);
  return finish({
    status: 'accepted',
    reason: event.event === 'task.created' ? 'task_created' : 'work_item_created',
    workItemId: created.workItem.id,
  });
}

/* --------------------------------------------------------------- threads */

export async function listBoardThreadsForApi(
  config: ApiConfig,
  factory: string,
): Promise<{ factory: string; threads: BoardThreadView[] }> {
  resolveFactoryDir(config, factory);
  const sql = getSql();
  const threads = await listBoardThreads(sql, factory);
  return { factory, threads: threads.map(threadView) };
}

export async function createBoardThreadForApi(
  config: ApiConfig,
  factory: string,
  factoryId: string | null,
  workItemId: string,
  actor: string,
): Promise<BoardThreadView> {
  const sql = getSql();
  const [integration, item] = await Promise.all([
    getBoardIntegration(sql, factory),
    getWorkItem(sql, workItemId),
  ]);
  if (!integration) throw new ApiError('board_not_configured', 409, 'the Board integration is not configured');
  if (!item) throw new ApiError('work_item_not_found', 404, `work item ${workItemId} not found`);
  if (item.factory !== factory) {
    throw new ApiError('work_item_not_found', 404, `work item ${workItemId} is not in this factory`);
  }

  const boardConfig = parseBoardConnectionConfig(integration.config);
  if (!boardConfig.enabled || !boardConfig.boardUrl) {
    throw new ApiError('board_disabled', 409, 'the Board integration is disabled or has no board URL');
  }
  const existing = await getBoardThreadByWorkItem(sql, workItemId);
  if (existing) return threadView(existing);

  const token = resolveSecret(boardConfig.secretRef);
  if (!token) {
    throw new ApiError(
      'board_secret_missing',
      409,
      `the board token secret "${boardConfig.secretRef}" is not configured`,
    );
  }

  const client = new BoardClient({ boardUrl: boardConfig.boardUrl, token });
  const message = await client.post({
    channel: boardConfig.channel,
    text: workItemThreadRoot({
      workItemId,
      title: item.title,
      factory,
      stage: item.stage,
    }),
    labels: { source: 'factory', kind: 'work-item' },
    id: `factory-root-${workItemId}`,
    noSync: true,
  });

  const thread = await createBoardThread(sql, {
    factory,
    workItemId,
    boardUrl: boardConfig.boardUrl,
    channel: boardConfig.channel,
    rootMessageId: message.id,
    taskId: null,
  });
  log('info', 'board_thread_created', { factory, workItemId, threadId: thread.id, actor });
  return threadView(thread);
}

/* ------------------------------------------------------------------ lease */

export async function claimBoardThreadForApi(
  config: ApiConfig,
  factory: string,
  threadId: string,
  actor: string,
): Promise<BoardThreadView> {
  resolveFactoryDir(config, factory);
  const sql = getSql();
  const found = await getBoardThread(sql, threadId);
  if (!found || found.factory !== factory) {
    throw new ApiError('board_thread_not_found', 404, `board thread ${threadId} not found`);
  }
  const integration = await getBoardIntegration(sql, factory);
  const boardConfig = parseBoardConnectionConfig(integration?.config ?? {});
  const claimed = await claimBoardLease(
    sql,
    threadId,
    actor,
    leaseExpiry(boardConfig.leaseTtlMs),
  );
  if (!claimed) {
    throw new ApiError('board_lease_unavailable', 409, 'the board thread lease is held by another actor');
  }
  return threadView(claimed);
}

export async function releaseBoardThreadForApi(
  config: ApiConfig,
  factory: string,
  threadId: string,
  actor: string,
): Promise<{ released: boolean }> {
  resolveFactoryDir(config, factory);
  const sql = getSql();
  const found = await getBoardThread(sql, threadId);
  if (!found || found.factory !== factory) {
    throw new ApiError('board_thread_not_found', 404, `board thread ${threadId} not found`);
  }
  if (found.leaseActor !== actor) {
    throw new ApiError('board_lease_not_held', 409, `the lease is held by ${found.leaseActor ?? 'nobody'}`);
  }
  await releaseBoardLease(sql, threadId, actor);
  return { released: true };
}

/**
 * The watcher ingress is server-to-server: it carries an HMAC signature, not a console
 * session. Registering it on the root app (like the runner-agent routes) keeps
 * `AUTH_REQUIRED=1` from locking the board out; the signature is the authentication.
 */
export function registerBoardEvents<E extends Hono<any, any, any>>(
  app: E,
  config: ApiConfig,
): void {
  app.post(`${API_PREFIX}/factories/:factoryId/integrations/board/events`, async (c: any) => {
    const factoryId = c.req.param('factoryId');
    const record = await resolveFactory(config, factoryId, null);
    const raw = await c.req.text();
    const signature = c.req.header('x-factory-signature');
    const result = await boardEventForApi(config, record.key, record.id, raw, signature);
    return c.json(result, result.status === 'accepted' ? 202 : 200);
  });
}
