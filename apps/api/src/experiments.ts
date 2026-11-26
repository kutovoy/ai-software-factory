import { createHash } from 'node:crypto';
import type { Context, Hono } from 'hono';
import { z } from 'zod';
import { appendWorkItemEvent } from '@factory/core';
import { getSql } from '@factory/orchestration';
import type { ApiConfig } from './config';
import type { AuthVariables } from './auth';
import { ApiError, invalidRequest } from './errors';
import { log } from './logger';

/**
 * App-facing experiment ingest (change `add-experiment-outcomes-and-cleanup`).
 *
 * A generated app records that a unit saw a variant and what the metric did. The route
 * resolves the work item that owns the flag, hashes the unit id (SHA-256 with a salt) and
 * appends an `experiment.exposure` / `experiment.outcome` event. Raw unit ids and emails
 * never enter the event log.
 *
 * Auth: `x-experiment-token` must match `EXPERIMENT_INGEST_TOKEN` when that is configured;
 * otherwise an admin console session is required. The token is factory-local infrastructure,
 * not a user credential.
 */

const exposureBodySchema = z
  .object({
    variant: z.string().min(1).max(80),
    unitId: z.string().min(1).max(200),
  })
  .strict();

const outcomeBodySchema = z
  .object({
    variant: z.string().min(1).max(80),
    metric: z.string().min(1).max(120),
    value: z.number().finite(),
    unitId: z.string().min(1).max(200),
  })
  .strict();

function hashUnit(unitId: string): string {
  const salt = process.env.EXPERIMENT_HASH_SALT ?? 'factory-experiment';
  return createHash('sha256').update(`${salt}:${unitId}`).digest('hex');
}

async function parseBody<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    throw invalidRequest('request body must be JSON');
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ApiError('invalid_request', 400, 'invalid request body', {
      issues: parsed.error.issues,
    });
  }
  return parsed.data;
}

function requireIngest(config: ApiConfig, c: Context): void {
  const expected = process.env.EXPERIMENT_INGEST_TOKEN;
  if (expected) {
    const supplied = c.req.header('x-experiment-token');
    if (supplied !== expected) {
      throw new ApiError('experiment_token_invalid', 403, 'invalid experiment ingest token');
    }
    return;
  }
  const user = (c.get('user') as { role?: string } | null | undefined) ?? null;
  if (!user || user.role !== 'admin') {
    throw new ApiError(
      'experiment_token_required',
      403,
      'set x-experiment-token or sign in as an admin',
    );
  }
}

/** Newest work item that created this flag. */
async function workItemForFlag(flag: string): Promise<string | null> {
  const sql = getSql();
  const rows = (await sql`
    select work_item_id
    from work_item_events
    where type = 'experiment.flag_created'
      and payload->>'flag' = ${flag}
    order by id desc
    limit 1
  `) as { work_item_id: string }[];
  return rows[0]?.work_item_id ?? null;
}

function assertFlag(flag: string): void {
  if (flag.length === 0 || flag.length > 200) {
    throw new ApiError('invalid_flag', 400, 'invalid flag id', { flag });
  }
}

export function registerExperiments(
  api: Hono<{ Variables: AuthVariables }>,
  config: ApiConfig,
): void {
  api.post('/experiments/:flag/exposures', async (c) => {
    requireIngest(config, c);
    const flag = c.req.param('flag');
    assertFlag(flag);
    const body = await parseBody(c, exposureBodySchema);
    const workItemId = await workItemForFlag(flag);
    if (!workItemId) {
      throw new ApiError('experiment_not_found', 404, `no work item owns flag "${flag}"`, { flag });
    }
    const at = new Date().toISOString();
    await appendWorkItemEvent(getSql(), {
      workItemId,
      type: 'experiment.exposure',
      stage: null,
      actor: 'app',
      payload: { flag, variant: body.variant, unitHash: hashUnit(body.unitId), at },
    });
    log('info', 'experiment_exposure', { flag, variant: body.variant });
    return c.json({ ok: true }, 201);
  });

  api.post('/experiments/:flag/outcomes', async (c) => {
    requireIngest(config, c);
    const flag = c.req.param('flag');
    assertFlag(flag);
    const body = await parseBody(c, outcomeBodySchema);
    const workItemId = await workItemForFlag(flag);
    if (!workItemId) {
      throw new ApiError('experiment_not_found', 404, `no work item owns flag "${flag}"`, { flag });
    }
    const at = new Date().toISOString();
    await appendWorkItemEvent(getSql(), {
      workItemId,
      type: 'experiment.outcome',
      stage: null,
      actor: 'app',
      payload: {
        flag,
        variant: body.variant,
        metric: body.metric,
        value: body.value,
        at,
      },
    });
    log('info', 'experiment_outcome', { flag, variant: body.variant, metric: body.metric });
    return c.json({ ok: true }, 201);
  });
}
