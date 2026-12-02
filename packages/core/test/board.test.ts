import { describe, expect, test } from 'bun:test';
import {
  BOARD_DEFAULT_CONFIG,
  BoardClient,
  BoardClientError,
  boardEventKey,
  boardWorkItemTitle,
  canClaimLease,
  frameBoardText,
  gateRequestMessage,
  gateToken,
  leaseExpiry,
  matchBoardEvent,
  normalizeBoardEvent,
  parseBoardConnectionConfig,
  parseGateCommand,
  projectWorkItemEvent,
  tokensMatch,
  type BoardEvent,
} from '../src/integrations';

/**
 * Vercel Board integration unit tests (change `add-vercel-board-integration`).
 *
 * Pure data in, facts out: no Postgres, no Temporal, no network. The board's own event
 * shape is `{ cursor, type, payload, message, actor }`; labels are a string map.
 */

const WI = 'wi_01JABCDEFGHJKMNPQRSTVWXYZ0';
const TOKEN = 'abcdef0123456789';

function posted(overrides: Record<string, unknown> = {}): BoardEvent {
  const raw = {
    cursor: '813',
    type: 'message.posted',
    payload: { channel: 'factory', text: 'Fix the retry loop', re: null, labels: { 'factory-ready': 'true' } },
    message: {
      id: '813',
      re: null,
      text: 'Fix the retry loop',
      channel: 'factory',
      labels: { 'factory-ready': 'true' },
      by: 'vercel:user:u_ada',
    },
    actor: { id: 'vercel:user:u_ada', kind: 'person' },
    ...overrides,
  };
  const event = normalizeBoardEvent(raw);
  if (!event) throw new Error('fixture did not normalize');
  return event;
}

describe('board config', () => {
  test('defaults are safe: disabled, auto-create on, gate replies on', () => {
    const config = parseBoardConnectionConfig({});
    expect(config.enabled).toBe(false);
    expect(config.autoCreate).toBe(true);
    expect(config.gateReplies).toBe(true);
    expect(config.taskLeases).toBe(true);
    expect(config.labels).toEqual(BOARD_DEFAULT_CONFIG.labels);
  });

  test('stored jsonb is normalized into a complete config', () => {
    const config = parseBoardConnectionConfig({
      boardUrl: 'https://board.example.com/api/board',
      channel: 'factory',
      labels: ['factory-ready', 'step=fix'],
      autoCreate: false,
      leaseTtlMs: 120_000,
      enabled: true,
    });
    expect(config.boardUrl).toBe('https://board.example.com/api/board');
    expect(config.labels).toEqual(['factory-ready', 'step=fix']);
    expect(config.autoCreate).toBe(false);
    expect(config.leaseTtlMs).toBe(120_000);
    expect(config.enabled).toBe(true);
  });
});

describe('event normalization', () => {
  test('a root post keeps the board event shape', () => {
    const event = posted();
    expect(event.event).toBe('message.posted');
    expect(event.channel).toBe('factory');
    expect(event.message?.id).toBe('813');
    expect(event.message?.labels).toEqual({ 'factory-ready': 'true' });
    expect(event.actor).toBe('vercel:user:u_ada');
  });

  test('a reply keeps the thread root in `re`', () => {
    const event = posted({
      payload: { channel: 'factory', text: '/factory approve ' + TOKEN, re: '813' },
      message: { id: '900', re: '813', replyTo: '820', text: '/factory approve ' + TOKEN, channel: 'factory', labels: {} },
    });
    expect(event.message?.re).toBe('813');
    expect(event.message?.replyTo).toBe('820');
  });

  test('a task event exposes the task state', () => {
    const event = normalizeBoardEvent({
      cursor: '5',
      type: 'task.created',
      payload: { channel: 'work', text: 'fix CVE', re: null },
      message: {
        id: '42',
        re: null,
        text: 'fix CVE',
        channel: 'work',
        labels: { 'step': 'fix' },
        task: { state: 'ready', owner: 'vercel:user:u_ada', by: 'vercel:user:u_ada+triage', for: null, claim: null },
      },
    });
    expect(event?.event).toBe('task.created');
    expect(event?.task?.id).toBe('42');
    expect(event?.task?.state).toBe('ready');
  });

  test('unknown events and events without a message are rejected', () => {
    expect(normalizeBoardEvent({ type: 'actor.seen' })).toBeNull();
    expect(normalizeBoardEvent({ type: 'message.posted', payload: {} })).toBeNull();
    expect(normalizeBoardEvent(null)).toBeNull();
  });

  test('the dedupe key includes the event, message and cursor', () => {
    expect(boardEventKey(posted())).toBe('message.posted:813:813');
  });
});

describe('work creation filter', () => {
  test('a labeled root post matches', () => {
    const config = { ...BOARD_DEFAULT_CONFIG, enabled: true, channel: 'factory', labels: ['factory-ready'] };
    expect(matchBoardEvent(config, posted())).toEqual({ matched: true, reason: 'matched' });
  });

  test('a reply never creates work', () => {
    const config = { ...BOARD_DEFAULT_CONFIG, enabled: true, channel: 'factory', labels: ['factory-ready'] };
    const reply = posted({
      payload: { channel: 'factory', text: 'hello', re: '813' },
      message: { id: '900', re: '813', text: 'hello', channel: 'factory', labels: { 'factory-ready': 'true' } },
    });
    expect(matchBoardEvent(config, reply)).toEqual({ matched: false, reason: 'reply_not_new_work' });
  });

  test('a missing label is ignored; an empty label list accepts any message', () => {
    const config = { ...BOARD_DEFAULT_CONFIG, enabled: true, channel: 'factory', labels: ['factory-ready'] };
    const unlabeled = posted({
      payload: { channel: 'factory', text: 'hello', re: null, labels: {} },
      message: { id: '814', re: null, text: 'hello', channel: 'factory', labels: {} },
    });
    expect(matchBoardEvent(config, unlabeled)).toEqual({ matched: false, reason: 'label_mismatch' });
    expect(matchBoardEvent({ ...config, labels: [] }, unlabeled)).toEqual({ matched: true, reason: 'matched' });
  });

  test('key=value labels match the value', () => {
    const config = { ...BOARD_DEFAULT_CONFIG, enabled: true, channel: 'factory', labels: ['step=fix'] };
    const event = posted({
      payload: { channel: 'factory', text: 'fix it', re: null, labels: { step: 'fix' } },
      message: { id: '815', re: null, text: 'fix it', channel: 'factory', labels: { step: 'fix' } },
    });
    expect(matchBoardEvent(config, event)).toEqual({ matched: true, reason: 'matched' });
    expect(matchBoardEvent({ ...config, labels: ['step=review'] }, event)).toEqual({
      matched: false,
      reason: 'label_mismatch',
    });
  });

  test('a disabled integration or disabled auto-create ignores the event', () => {
    expect(matchBoardEvent({ ...BOARD_DEFAULT_CONFIG, enabled: false }, posted()).reason).toBe(
      'integration_disabled',
    );
    expect(matchBoardEvent({ ...BOARD_DEFAULT_CONFIG, enabled: true, autoCreate: false }, posted()).reason).toBe(
      'auto_create_disabled',
    );
  });

  test('a message outside the configured channel is ignored', () => {
    const config = { ...BOARD_DEFAULT_CONFIG, enabled: true, channel: 'factory', labels: [] };
    const event = posted({
      payload: { channel: 'other', text: 'hello', re: null, labels: {} },
      message: { id: '816', re: null, text: 'hello', channel: 'other', labels: {} },
    });
    expect(matchBoardEvent(config, event)).toEqual({ matched: false, reason: 'channel_mismatch' });
  });
});

describe('gate commands', () => {
  test('the token binds a reply to one gate attempt', () => {
    const token = gateToken('secret', { workItemId: WI, stage: 'verify', attempt: 2 });
    expect(token).toMatch(/^[0-9a-f]{16}$/);
    expect(token).not.toBe(gateToken('secret', { workItemId: WI, stage: 'verify', attempt: 3 }));
    expect(tokensMatch(token, token)).toBe(true);
    expect(tokensMatch(token, token.replace(/.$/, '0'))).toBe(false);
  });

  test('the full form parses work item, stage, token and reason', () => {
    const command = parseGateCommand(`/factory approve ${WI} verify ${TOKEN} looks good`);
    expect(command).toEqual({
      command: 'approve',
      decision: 'approve',
      workItemId: WI,
      stage: 'verify',
      token: TOKEN,
      reason: 'looks good',
    });
  });

  test('the short form parses the token and leaves the gate to the thread', () => {
    const command = parseGateCommand(`/factory reject ${TOKEN} too risky`);
    expect(command?.workItemId).toBeNull();
    expect(command?.stage).toBeNull();
    expect(command?.decision).toBe('reject');
    expect(command?.reason).toBe('too risky');
  });

  test('request-changes maps to request_changes', () => {
    expect(parseGateCommand(`/factory request-changes ${WI} verify ${TOKEN}`)?.decision).toBe(
      'request_changes',
    );
  });

  test('a non-command, an unknown command or a bad token is rejected', () => {
    expect(parseGateCommand('looks good to me')).toBeNull();
    expect(parseGateCommand(`/factory maybe ${WI} verify ${TOKEN}`)).toBeNull();
    expect(parseGateCommand(`/factory approve ${WI} verify not-a-token`)).toBeNull();
    expect(parseGateCommand(`/factory approve ${TOKEN}`)).not.toBeNull();
  });
});

describe('projection', () => {
  test('a gate request carries the reply command and token', () => {
    const projection = projectWorkItemEvent({
      eventType: 'gate.requested',
      payload: { gate: 'human', attempt: 2 },
      workItemId: WI,
      eventId: 7,
      stage: 'verify',
      gateToken: TOKEN,
    });
    expect(projection?.text).toContain(`/factory approve ${WI} verify ${TOKEN}`);
    expect(projection?.text).toContain('attempt 2');
    expect(projection?.text).toContain('factory:event:7');
    expect(projection?.labels).toEqual({ source: 'factory', kind: 'gate' });
  });

  test('a gate request without a token is not projected', () => {
    expect(
      projectWorkItemEvent({
        eventType: 'gate.requested',
        payload: { gate: 'human', attempt: 1 },
        workItemId: WI,
        eventId: 8,
        stage: 'review',
        gateToken: null,
      }),
    ).toBeNull();
  });

  test('an agent gate request is not projected as a waiting gate', () => {
    expect(
      projectWorkItemEvent({
        eventType: 'gate.requested',
        payload: { gate: 'agent', attempt: 1 },
        workItemId: WI,
        eventId: 80,
        stage: 'implement',
        gateToken: TOKEN,
      }),
    ).toBeNull();
  });

  test('a policy gate request is not projected as a waiting gate', () => {
    expect(
      projectWorkItemEvent({
        eventType: 'gate.requested',
        payload: { gate: 'policy:auto_on_green', attempt: 1 },
        workItemId: WI,
        eventId: 81,
        stage: 'review',
        gateToken: TOKEN,
      }),
    ).toBeNull();
  });

  test('an agent gate decision still projects', () => {
    const projection = projectWorkItemEvent({
      eventType: 'gate.decided',
      payload: { decision: 'approve', actor: 'implement', reason: 'agent verdict: approve' },
      workItemId: WI,
      eventId: 82,
      stage: 'implement',
    });
    expect(projection?.text).toContain('**approve**');
    expect(projection?.text).toContain('implement');
  });

  test('stage, PR and terminal status project deterministically', () => {
    expect(
      projectWorkItemEvent({
        eventType: 'stage.changed',
        payload: { from: 'review', to: 'verify' },
        workItemId: WI,
        eventId: 9,
      })?.text,
    ).toContain('`review` → `verify`');

    expect(
      projectWorkItemEvent({
        eventType: 'pr.opened',
        payload: { url: 'https://forge/pr/1', number: 1 },
        workItemId: WI,
        eventId: 10,
      })?.text,
    ).toContain('https://forge/pr/1');

    expect(
      projectWorkItemEvent({
        eventType: 'work_item.status',
        payload: { status: 'done' },
        workItemId: WI,
        eventId: 11,
      })?.text,
    ).toContain('**done**');
  });

  test('unknown events are skipped', () => {
    expect(
      projectWorkItemEvent({
        eventType: 'judgement.call',
        payload: {},
        workItemId: WI,
        eventId: 12,
      }),
    ).toBeNull();
  });

  test('the gate message lists all three decisions', () => {
    const text = gateRequestMessage({
      workItemId: WI,
      stage: 'verify',
      attempt: 1,
      gate: 'human',
      token: TOKEN,
    });
    expect(text).toContain('/factory approve');
    expect(text).toContain('/factory reject');
    expect(text).toContain('/factory request-changes');
  });
});

describe('work item framing', () => {
  test('the first line becomes a bounded title', () => {
    const event = posted({
      payload: { channel: 'factory', text: '  Fix the retry loop\nmore context', re: null, labels: {} },
      message: { id: '817', re: null, text: '  Fix the retry loop\nmore context', channel: 'factory', labels: {} },
    });
    expect(boardWorkItemTitle(event.message!)).toBe('Fix the retry loop');
  });

  test('board text is framed as untrusted data', () => {
    const event = posted();
    const framed = frameBoardText(event.message!, 'https://board.example.com/api/board');
    expect(framed).toContain('UNTRUSTED BOARD DATA');
    expect(framed).toContain('message: 813');
  });
});

describe('leases', () => {
  test('a free, expired or same-actor lease is claimable', () => {
    const now = new Date('2026-12-02T12:00:00Z');
    expect(canClaimLease(null, 'a', now)).toBe(true);
    expect(canClaimLease({ actor: null, expiresAt: null }, 'a', now)).toBe(true);
    expect(canClaimLease({ actor: 'a', expiresAt: '2026-12-02T13:00:00Z' }, 'a', now)).toBe(true);
    expect(canClaimLease({ actor: 'b', expiresAt: '2026-12-02T11:00:00Z' }, 'a', now)).toBe(true);
    expect(canClaimLease({ actor: 'b', expiresAt: '2026-12-02T13:00:00Z' }, 'a', now)).toBe(false);
  });

  test('lease expiry is ttl from now', () => {
    expect(leaseExpiry(60_000, new Date('2026-12-02T12:00:00Z'))).toBe(
      '2026-12-02T12:01:00.000Z',
    );
  });
});

describe('board client', () => {
  test('post sends the board route, bearer token and profile', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fakeFetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ message: { id: 'm1', text: 'hello', re: null } }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    const client = new BoardClient({
      boardUrl: 'https://board.example.com/api/board/',
      token: 'token',
      fetch: fakeFetch,
    });
    const message = await client.post({ channel: 'factory', text: 'hello', labels: { source: 'factory' } });
    expect(message.id).toBe('m1');
    expect(calls[0]?.url).toBe('https://board.example.com/api/board/messages');
    expect(calls[0]?.init.method).toBe('POST');
    expect((calls[0]?.init.headers as Record<string, string>).authorization).toBe('Bearer token');
    expect((calls[0]?.init.headers as Record<string, string>)['x-board-profile']).toBe('factory');
    expect(JSON.parse(String(calls[0]?.init.body))).toMatchObject({
      channel: 'factory',
      text: 'hello',
      labels: { source: 'factory' },
    });
  });

  test('a reply sends `re` and an idempotency id', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fakeFetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ message: { id: 'm2', text: 'ok', re: 'm1' } }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      });
    }) as unknown as typeof fetch;
    const client = new BoardClient({
      boardUrl: 'https://board.example.com/api/board',
      token: 'token',
      fetch: fakeFetch,
    });
    await client.reply('m1', 'ok', { id: 'factory-wi-1-2', noSync: true });
    expect(JSON.parse(String(calls[0]?.init.body))).toMatchObject({
      re: 'm1',
      text: 'ok',
      id: 'factory-wi-1-2',
      noSync: true,
    });
  });

  test('a board error becomes a typed BoardClientError', async () => {
    const fakeFetch = (async () =>
      new Response(JSON.stringify({ code: 'task_claimed', message: 'held' }), {
        status: 409,
        headers: { 'content-type': 'application/json' },
      })) as unknown as typeof fetch;
    const client = new BoardClient({
      boardUrl: 'https://board.example.com/api/board',
      token: 'token',
      fetch: fakeFetch,
    });
    await expect(client.claimTask('t1')).rejects.toMatchObject({
      name: 'BoardClientError',
      status: 409,
      code: 'task_claimed',
    } satisfies Partial<BoardClientError>);
  });

  test('claim returns the fenced epoch and token', async () => {
    const fakeFetch = (async () =>
      new Response(
        JSON.stringify({
          task: { id: 't1', state: 'claimed', task: { state: 'claimed' } },
          claim: { epoch: 2, token: 'claim-token', until: '2026-12-02T12:05:00Z' },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )) as unknown as typeof fetch;
    const client = new BoardClient({
      boardUrl: 'https://board.example.com/api/board',
      token: 'token',
      fetch: fakeFetch,
    });
    const claim = await client.claimTask('t1', 300);
    expect(claim.epoch).toBe(2);
    expect(claim.token).toBe('claim-token');
    expect(claim.until).toBe('2026-12-02T12:05:00Z');
  });

  test('post requires exactly one of channel and re', async () => {
    const client = new BoardClient({
      boardUrl: 'https://board.example.com/api/board',
      token: 'token',
      fetch: (async () => new Response('{}')) as unknown as typeof fetch,
    });
    await expect(client.post({ text: 'hello' })).rejects.toMatchObject({ code: 'invalid_request' });
    await expect(client.post({ channel: 'c', re: 'm', text: 'hello' })).rejects.toMatchObject({
      code: 'invalid_request',
    });
  });
});
