import type { SQL } from 'bun';
import { BoardClient } from './board-client';
import {
  gateToken,
  parseBoardConnectionConfig,
  projectWorkItemEvent,
} from './board';
import {
  advanceBoardProjection,
  closeBoardThread,
  listBoardThreadsDueForProjection,
} from './board-repository';
import { listEnabledIntegrations } from './repository';
import { listWorkItemEvents } from '../work-items/repository';

/**
 * Board thread projector (change `add-vercel-board-integration`).
 *
 * The worker owns the outbound direction: it scans each factory's board threads for
 * `work_item_events` rows above the thread's cursor, formats them deterministically and
 * replies in the thread. Delivery is at-least-once; each post carries an idempotency key
 * (`factory-<workItemId>-<eventId>`) so a retry does not duplicate the message on the board.
 *
 * The projector never invents facts. A gate request is projected only when the factory has
 * a webhook secret, because the reply token is derived from it.
 */

export interface BoardProjectionOptions {
  /** Resolve a secret *name* to its value; values are never logged. */
  resolveSecret: (ref: string) => string | undefined;
  /** Injectable fetch for tests. */
  fetch?: typeof fetch;
  /** Max events projected per thread per pass (default 25). */
  eventLimit?: number;
  /** Max threads per factory per pass (default 25). */
  threadLimit?: number;
  /** Clock for tests. */
  now?: () => Date;
}

export interface BoardProjectionResult {
  factory: string;
  threads: number;
  projected: number;
  closed: number;
  skipped: number;
  errors: Array<{ threadId: string; eventId?: number; message: string }>;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Project one factory's due board threads. */
export async function projectBoardFactory(
  sql: SQL,
  factory: string,
  options: BoardProjectionOptions,
): Promise<BoardProjectionResult> {
  const result: BoardProjectionResult = {
    factory,
    threads: 0,
    projected: 0,
    closed: 0,
    skipped: 0,
    errors: [],
  };

  const integration = await listEnabledIntegrations(sql, 'board').then((entries) =>
    entries.find((entry) => entry.factory === factory) ?? null,
  );
  if (!integration) return result;

  const config = parseBoardConnectionConfig(integration.config);
  if (!config.enabled || !config.projectUpdates || !config.boardUrl) return result;

  const token = options.resolveSecret(config.secretRef);
  if (!token) {
    result.errors.push({
      threadId: '',
      message: `board token secret "${config.secretRef}" is not configured`,
    });
    return result;
  }

  const client = new BoardClient({
    boardUrl: config.boardUrl,
    token,
    ...(options.fetch ? { fetch: options.fetch } : {}),
  });

  const webhookSecret = config.webhookSecretRef
    ? options.resolveSecret(config.webhookSecretRef)
    : undefined;

  const threads = await listBoardThreadsDueForProjection(sql, factory, options.threadLimit ?? 25);
  result.threads = threads.length;

  for (const thread of threads) {
    let events;
    try {
      events = await listWorkItemEvents(sql, thread.workItemId, 1000);
    } catch (error) {
      result.errors.push({ threadId: thread.id, message: errorMessage(error) });
      continue;
    }

    const pending = events.filter((event) => event.id > thread.lastProjectedEventId);
    const limit = options.eventLimit ?? 25;
    const batch = pending.slice(0, limit);
    let cursor = thread.lastProjectedEventId;

    for (const event of batch) {
      const tokenForGate =
        event.type === 'gate.requested' && webhookSecret
          ? gateToken(webhookSecret, {
              workItemId: thread.workItemId,
              stage: event.stage ?? String(event.payload.stage ?? '?'),
              attempt: Number(event.payload.attempt ?? 0),
            })
          : null;

      const projection = projectWorkItemEvent({
        eventType: event.type,
        payload: event.payload,
        workItemId: thread.workItemId,
        eventId: event.id,
        stage: event.stage,
        gateToken: tokenForGate,
      });

      if (!projection) {
        result.skipped += 1;
        cursor = event.id;
        continue;
      }

      try {
        await client.reply(thread.rootMessageId, projection.text, {
          labels: projection.labels,
          id: `factory-${thread.workItemId}-${event.id}`,
          noSync: true,
        });
        result.projected += 1;
        cursor = event.id;
      } catch (error) {
        result.errors.push({ threadId: thread.id, eventId: event.id, message: errorMessage(error) });
        // Stop this thread on a failed post: the cursor stays put so the next pass retries.
        break;
      }
    }

    if (cursor > thread.lastProjectedEventId) {
      await advanceBoardProjection(sql, thread.id, cursor);
    }

    const terminal = batch.find(
      (event) =>
        event.type === 'work_item.status' &&
        (event.payload.status === 'done' || event.payload.status === 'cancelled'),
    );
    if (terminal && cursor >= terminal.id) {
      // Complete the Board task, if any. A claim is required; re-claiming gives us a fresh
      // token, and a task someone else holds simply stays as it is.
      if (config.taskLeases && thread.taskId) {
        try {
          const claim = await client.claimTask(thread.taskId, 300);
          await client.completeTask(
            thread.taskId,
            claim.epoch,
            claim.token,
            String(terminal.payload.status ?? 'done'),
          );
        } catch {
          // The task may be completed already or held by a person; that is not an error
          // for the projection.
        }
      }
      await closeBoardThread(sql, thread.id);
      result.closed += 1;
    }
  }

  return result;
}

/** Project every factory with an enabled Board integration. */
export async function projectAllBoardFactories(
  sql: SQL,
  options: BoardProjectionOptions,
): Promise<BoardProjectionResult[]> {
  const integrations = await listEnabledIntegrations(sql, 'board');
  const results: BoardProjectionResult[] = [];
  for (const integration of integrations) {
    results.push(await projectBoardFactory(sql, integration.factory, options));
  }
  return results;
}
