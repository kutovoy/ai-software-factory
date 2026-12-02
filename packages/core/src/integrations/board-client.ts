/**
 * Vercel Board HTTP client (change `add-vercel-board-integration`).
 *
 * A small, dependency-free client over the board's documented HTTP API:
 * <https://github.com/vercel/board/blob/main/packages/board/docs/04-reference/03-http.md>.
 * It talks to the board mount URL (e.g. `https://host/api/board`) with an OIDC bearer
 * token whose audience is that URL. The token is passed in by the caller after resolving
 * the configured secret *name*; it is never stored here or logged.
 *
 * `fetch` is injectable so the client is unit-testable without a board.
 */

export class BoardClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'BoardClientError';
    this.status = status;
    this.code = code;
  }
}

export interface BoardClientOptions {
  /** Board mount URL, e.g. `https://www.example.com/api/board`. */
  boardUrl: string;
  /** OIDC bearer token (audience = `boardUrl`). Never logged. */
  token: string;
  /** Profile the factory writes as (default `factory`). */
  profile?: string;
  /** Injectable fetch for tests. */
  fetch?: typeof fetch;
  /** Per-request timeout in milliseconds (default 15s). */
  timeoutMs?: number;
}

export interface BoardMessageView {
  id: string;
  re: string | null;
  text: string;
  channel: string | null;
  labels: Record<string, string>;
  task?: BoardTaskView | null;
}

export interface BoardTaskView {
  id: string;
  state: string | null;
  owner: string | null;
  by: string | null;
  for: string | null;
  claim: { actor: string | null; until: string | null } | null;
}

export interface BoardClaim {
  task: BoardMessageView;
  epoch: number;
  token: string;
  until: string;
}

export interface BoardThreadView {
  message: BoardMessageView;
  replies: BoardMessageView[];
  cursor: string;
}

export interface BoardMe {
  actor: string;
  principal: string;
  kind: string;
  handle: string;
  name: string;
  can: Record<string, string[]>;
}

function joinUrl(base: string, path: string): string {
  return `${base.replace(/\/+$/, '')}${path}`;
}

function labelsOf(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry === 'string') result[key] = entry;
  }
  return result;
}

function messageView(value: unknown): BoardMessageView | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (typeof record.id !== 'string') return null;
  const task = record.task && typeof record.task === 'object'
    ? (record.task as Record<string, unknown>)
    : null;
  const claim = task?.claim && typeof task.claim === 'object'
    ? (task.claim as Record<string, unknown>)
    : null;
  return {
    id: record.id,
    re: typeof record.re === 'string' ? record.re : null,
    text: typeof record.text === 'string' ? record.text : '',
    channel: typeof record.channel === 'string' ? record.channel : null,
    labels: labelsOf(record.labels),
    task: task
      ? {
          id: typeof task.id === 'string' ? task.id : record.id,
          state: typeof task.state === 'string' ? task.state : null,
          owner: typeof task.owner === 'string' ? task.owner : null,
          by: typeof task.by === 'string' ? task.by : null,
          for: typeof task.for === 'string' ? task.for : null,
          claim: claim
            ? {
                actor: typeof claim.actor === 'string' ? claim.actor : null,
                until: typeof claim.until === 'string' ? claim.until : null,
              }
            : null,
        }
      : null,
  };
}

export interface PostInput {
  channel?: string;
  re?: string;
  text: string;
  labels?: Record<string, string>;
  /** Idempotency key; a retry with the same key never posts twice. */
  id?: string;
  /** Keep the message on the board (never mirror it into a synced channel). */
  noSync?: boolean;
}

export class BoardClient {
  private readonly base: string;
  private readonly token: string;
  private readonly profile: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;

  constructor(options: BoardClientOptions) {
    this.base = options.boardUrl.replace(/\/+$/, '');
    this.token = options.token;
    this.profile = options.profile ?? 'factory';
    this.fetchImpl = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 15_000;
  }

  private async request(
    path: string,
    init: { method?: string; body?: unknown; headers?: Record<string, string> } = {},
  ): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    timer.unref?.();

    const headers: Record<string, string> = {
      authorization: `Bearer ${this.token}`,
      accept: 'application/json',
      ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
      // A profile is how the factory writes without impersonating a person.
      ...(init.method && init.method !== 'GET' ? { 'x-board-profile': this.profile } : {}),
      ...init.headers,
    };

    let response: Response;
    try {
      response = await this.fetchImpl(joinUrl(this.base, path), {
        method: init.method ?? 'GET',
        headers,
        body: init.body === undefined ? undefined : JSON.stringify(init.body),
        signal: controller.signal,
      });
    } catch (error) {
      throw new BoardClientError(
        `board request failed: ${error instanceof Error ? error.message : String(error)}`,
        0,
        'unreachable',
      );
    } finally {
      clearTimeout(timer);
    }

    const text = await response.text();
    let parsed: unknown = null;
    if (text.length > 0) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = { message: text };
      }
    }

    if (!response.ok) {
      const record = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
      const code = typeof record.code === 'string' ? record.code : `http_${response.status}`;
      const message = typeof record.message === 'string' ? record.message : `board answered ${response.status}`;
      throw new BoardClientError(message, response.status, code);
    }
    return parsed;
  }

  /** Board discovery (no token needed on the board side, but we send it anyway). */
  async discovery(): Promise<Record<string, unknown>> {
    const parsed = await this.request('/');
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  }

  /** Who this token and profile write as. */
  async me(): Promise<BoardMe> {
    const parsed = (await this.request('/me')) as Record<string, unknown>;
    return {
      actor: typeof parsed.actor === 'string' ? parsed.actor : '',
      principal: typeof parsed.principal === 'string' ? parsed.principal : '',
      kind: typeof parsed.kind === 'string' ? parsed.kind : '',
      handle: typeof parsed.handle === 'string' ? parsed.handle : '',
      name: typeof parsed.name === 'string' ? parsed.name : '',
      can: (parsed.can ?? {}) as Record<string, string[]>,
    };
  }

  /** Post a new thread or reply. The board treats `re` as a reply. */
  async post(input: PostInput): Promise<BoardMessageView> {
    if (!input.channel && !input.re) {
      throw new BoardClientError('post needs a channel or a reply target', 0, 'invalid_request');
    }
    if (input.channel && input.re) {
      throw new BoardClientError('post takes a channel or a reply target, never both', 0, 'invalid_request');
    }
    const parsed = (await this.request('/messages', {
      method: 'POST',
      body: {
        ...(input.channel ? { channel: input.channel } : {}),
        ...(input.re ? { re: input.re } : {}),
        text: input.text,
        ...(input.labels ? { labels: input.labels } : {}),
        ...(input.id ? { id: input.id } : {}),
        ...(input.noSync ? { noSync: true } : {}),
      },
    })) as Record<string, unknown>;
    const message = messageView(parsed.message);
    if (!message) throw new BoardClientError('board returned no message', 502, 'invalid_response');
    return message;
  }

  /** Reply in a thread (any message id in it). */
  async reply(id: string, text: string, options: { labels?: Record<string, string>; id?: string; noSync?: boolean } = {}): Promise<BoardMessageView> {
    return this.post({
      re: id,
      text,
      ...(options.labels ? { labels: options.labels } : {}),
      ...(options.id ? { id: options.id } : {}),
      ...(options.noSync ? { noSync: true } : {}),
    });
  }

  /** Read one thread from any message in it. */
  async thread(id: string): Promise<BoardThreadView> {
    const parsed = (await this.request(`/messages/${encodeURIComponent(id)}`)) as Record<string, unknown>;
    const message = messageView(parsed.message);
    if (!message) throw new BoardClientError('board returned no thread', 502, 'invalid_response');
    const replies = Array.isArray(parsed.replies)
      ? parsed.replies.map(messageView).filter((entry): entry is BoardMessageView => entry !== null)
      : [];
    return { message, replies, cursor: typeof parsed.cursor === 'string' ? parsed.cursor : '' };
  }

  /** Start a task (a thread with a state). */
  async createTask(input: {
    channel: string;
    text: string;
    labels?: Record<string, string>;
    id?: string;
    noSync?: boolean;
  }): Promise<BoardMessageView> {
    const parsed = (await this.request('/tasks', {
      method: 'POST',
      body: {
        channel: input.channel,
        text: input.text,
        ...(input.labels ? { labels: input.labels } : {}),
        ...(input.id ? { id: input.id } : {}),
        ...(input.noSync ? { noSync: true } : {}),
      },
    })) as Record<string, unknown>;
    const task = messageView(parsed.task);
    if (!task) throw new BoardClientError('board returned no task', 502, 'invalid_response');
    return task;
  }

  /** Make an existing thread a task. */
  async taskFromThread(re: string): Promise<BoardMessageView> {
    const parsed = (await this.request('/tasks', {
      method: 'POST',
      body: { re },
    })) as Record<string, unknown>;
    const task = messageView(parsed.task);
    if (!task) throw new BoardClientError('board returned no task', 502, 'invalid_response');
    return task;
  }

  /** Claim a task. A lease is seconds; the board may cap it. */
  async claimTask(id: string, leaseSeconds = 900): Promise<BoardClaim> {
    const parsed = (await this.request(`/tasks/${encodeURIComponent(id)}/claim`, {
      method: 'POST',
      body: { lease: leaseSeconds },
    })) as Record<string, unknown>;
    const task = messageView(parsed.task);
    const claim = parsed.claim && typeof parsed.claim === 'object'
      ? (parsed.claim as Record<string, unknown>)
      : null;
    if (!task || !claim) throw new BoardClientError('board returned no claim', 502, 'invalid_response');
    return {
      task,
      epoch: Number(claim.epoch ?? 0),
      token: typeof claim.token === 'string' ? claim.token : '',
      until: typeof claim.until === 'string' ? claim.until : '',
    };
  }

  async renewTask(id: string, epoch: number, token: string, leaseSeconds = 900): Promise<string> {
    const parsed = (await this.request(`/tasks/${encodeURIComponent(id)}/renew`, {
      method: 'POST',
      body: { epoch, token, lease: leaseSeconds },
    })) as Record<string, unknown>;
    return typeof parsed.until === 'string' ? parsed.until : '';
  }

  async completeTask(id: string, epoch: number, token: string, result?: string): Promise<void> {
    await this.request(`/tasks/${encodeURIComponent(id)}/complete`, {
      method: 'POST',
      body: { epoch, token, ...(result ? { result } : {}) },
    });
  }

  async failTask(id: string, epoch: number, token: string, reason: string): Promise<void> {
    await this.request(`/tasks/${encodeURIComponent(id)}/fail`, {
      method: 'POST',
      body: { epoch, token, reason },
    });
  }

  async releaseTask(id: string, epoch: number, token: string): Promise<void> {
    await this.request(`/tasks/${encodeURIComponent(id)}/release`, {
      method: 'POST',
      body: { epoch, token },
    });
  }
}
