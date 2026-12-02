#!/usr/bin/env bun
/**
 * Board A/B cycle: build the same project twice, once driven through a real local
 * Vercel Board and once through the console API, then compare the evidence.
 *
 *   bun scripts/board-ab-cycle.ts --mode board
 *   bun scripts/board-ab-cycle.ts --mode console
 *   bun scripts/board-ab-cycle.ts --mode both
 *
 * The project is the `url-shortener` factory: a small, tested URL shortener
 * microservice in `site/`. The factory's `spec` gate is human, so the board run
 * decides it with a signed `/factory approve` reply and the console run decides
 * it with the gate API. Everything else (model, prompt, stages, merge policy)
 * is identical.
 *
 * The local board server and watcher are expected at BOARD_URL
 * (`http://127.0.0.1:4100/api/board`) and the factory reaches it at
 * BOARD_FACTORY_URL (`http://host.docker.internal:4100/api/board`).
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gateToken, newFactoryId } from '../packages/core/src/index';

const ENV_FILE = resolve('.env');
if (existsSync(ENV_FILE)) {
  for (const line of readFileSync(ENV_FILE, 'utf8').split('\n')) {
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line.trim());
    if (match && process.env[match[1]!] === undefined) process.env[match[1]!] = match[2]!;
  }
}

const args = process.argv.slice(2);
function flag(name: string): string | undefined {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

const RAW_API = (process.env.API_BASE_URL ?? 'http://localhost:8080').replace(/\/+$/, '');
const API = /\/api\/v1$/.test(RAW_API) ? RAW_API : `${RAW_API}/api/v1`;
const FACTORY_ROOT = resolve(process.env.FACTORY_ROOT ?? './factories');
const FACTORY = 'url-shortener';
const ADMIN_EMAIL = process.env.FACTORY_ADMIN_EMAIL ?? 'admin@factory.local';
const ADMIN_PASSWORD = process.env.FACTORY_ADMIN_PASSWORD ?? 'factory-admin';
const DATABASE_URL = process.env.DATABASE_URL ?? 'postgres://factory:factory@localhost:5433/factory';

const BOARD_URL = (process.env.BOARD_URL ?? 'http://127.0.0.1:4100/api/board').replace(/\/+$/, '');
const BOARD_FACTORY_URL = (
  process.env.BOARD_FACTORY_URL ?? 'http://host.docker.internal:4100/api/board'
).replace(/\/+$/, '');
const BOARD_TOKEN = process.env.BOARD_TOKEN ?? 'factory-board-local-token';
const BOARD_WEBHOOK_SECRET = process.env.BOARD_WEBHOOK_SECRET ?? 'board-webhook-dev-secret';

const FORGE_PUBLIC = (
  process.env.FORGEJO_PUBLIC_URL ?? 'http://localhost:3000/extras/forgejo'
).replace(/\/+$/, '');
const FORGE_API = `${FORGE_PUBLIC}/api/v1`;
const FORGE_TOKEN = process.env.GITHUB_TOKEN ?? '';
const FORGE_ORG = process.env.FORGEJO_ORG ?? 'acme';

const TIMEOUT_MIN = Number(flag('--timeout-min') ?? '45');
const MODE = (flag('--mode') ?? 'both') as 'board' | 'console' | 'both' | 'compare';
const RESUME_RAW = flag('--resume');
const RESUME = RESUME_RAW
  ? (() => {
      const [factoryId, workItemId] = RESUME_RAW.split(':');
      return factoryId && workItemId ? { factoryId, workItemId } : undefined;
    })()
  : undefined;
const OUT_DIR = resolve(process.env.BOARD_AB_DIR ?? '/private/var/folders/bg/wzyvwlr97y5992ghyhgrfzfw0000gn/T/opencode/board-ab');

const TITLE = 'Build a tested URL shortener microservice';
const PROMPT = [
  'Build a small URL shortener microservice in the `site/` directory.',
  '',
  'Requirements:',
  '- `site/package.json` with `dev`, `test` and `build` scripts; TypeScript; no runtime dependencies (use `node:http`).',
  '- `site/src/server.ts` exporting `createServer()` with:',
  '  - `POST /api/shorturl` with JSON `{ "url": "https://…" }` → `201 { "original_url": "…", "short_url": "<code>" }`; invalid/non-http(s) input → `400 { "error": "invalid url" }`.',
  '  - `GET /api/shorturl/:code` → `302` with `Location: <original_url>`; unknown code → `404 { "error": "not found" }`.',
  '  - `GET /api/shorturl` → `200 { "links": [{ "original_url", "short_url" }] }`.',
  '- An in-memory store; the short code is deterministic and idempotent for the same URL (a stable hash in base62 is fine).',
  '- `site/test/server.test.ts` covering create, idempotency, invalid URL, redirect, unknown code and list.',
  '- `site/README.md` with run/test instructions.',
  '- Do not run `npm install`; just write the files. Keep everything inside `site/`.',
].join('\n');

interface RunResult {
  mode: 'board' | 'console';
  factoryId: string;
  workItemId: string;
  startedAt: string;
  terminalAt: string;
  durationMs: number;
  terminal: {
    status: string;
    stage: string;
    prUrl: string | null;
    prNumber: number | null;
    error: string | null;
    summary: string | null;
  };
  gates: Array<{
    stage: string;
    decision: string | null;
    actor: string | null;
    automatic: boolean;
    decidedAt: string | null;
  }>;
  gateDecisionMode: string[];
  events: Array<{ type: string; stage: string | null; actor: string | null; at: string | null }>;
  reviewPacket: Record<string, unknown> | null;
  prDiff: { files: number; additions: number; deletions: number; diffLines: number } | null;
  validation: unknown;
  boardThread: { rootId: string; messages: Array<{ id: string; by: string | null; text: string }> } | null;
  runs: Array<{ id: string; status: string; stage: string | null; durationMs: number | null }>;
}

function fail(message: string): never {
  console.error(`[ab] FAIL: ${message}`);
  process.exit(1);
}

function run(command: string[], env: Record<string, string> = {}): void {
  const result = Bun.spawnSync({
    cmd: command,
    cwd: process.cwd(),
    env: { ...process.env, ...env },
    stdout: 'inherit',
    stderr: 'inherit',
  });
  if (result.exitCode !== 0) fail(`${command.join(' ')} exited ${result.exitCode}`);
}

async function login(): Promise<string> {
  const response = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
  });
  if (!response.ok) fail(`login failed (${response.status})`);
  const cookie = (response.headers.get('set-cookie') ?? '').split(';')[0];
  if (!cookie) fail('login returned no factory_session cookie');
  return cookie;
}

async function request(path: string, cookie: string, init: RequestInit = {}): Promise<Response> {
  return await fetch(`${API}${path}`, {
    ...init,
    headers: { accept: 'application/json', cookie, ...(init.headers ?? {}) },
  });
}

async function boardRequest(path: string, init: RequestInit = {}): Promise<Response> {
  return await fetch(`${BOARD_URL}${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${BOARD_TOKEN}`,
      accept: 'application/json',
      'content-type': 'application/json',
      ...(init.headers ?? {}),
    },
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}

/** Board `by` is `{ actor, principal, profile }`; keep the actor id. */
function actorOf(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && 'actor' in value) {
    return String((value as { actor?: unknown }).actor ?? '');
  }
  return null;
}

/** Find the `url-shortener` factory id by key. */
async function factoryIdOf(cookie: string): Promise<string> {
  const response = await request('/factories', cookie);
  if (!response.ok) fail(`GET /factories failed (${response.status})`);
  const body = (await response.json()) as {
    factories?: Array<{ id: string | null; key: string; name: string; path: string }>;
  };
  const found = (body.factories ?? []).find(
    (factory) => factory.key === FACTORY || factory.name === FACTORY,
  );
  if (!found?.id) fail(`factory ${FACTORY} is not registered`);
  return found.id;
}

/** Forgejo REST call through the console proxy (session cookie + API token). */
async function forge(path: string, cookie: string, init: RequestInit = {}): Promise<Response> {
  return await fetch(`${FORGE_API}${path}`, {
    ...init,
    headers: {
      accept: 'application/json',
      ...(FORGE_TOKEN ? { authorization: `token ${FORGE_TOKEN}` } : {}),
      cookie,
      ...(init.headers ?? {}),
    },
  });
}

/**
 * Save the previous run's pull-request diff before the forge repository is reset, so the
 * board run's actual patch stays inspectable after run B starts from the same initial commit.
 */
async function snapshotForgeRepo(cookie: string, label: string): Promise<void> {
  const repo = await forge(`/repos/${FORGE_ORG}/${FACTORY}`, cookie);
  if (!repo.ok) {
    console.log(`[ab] forge snapshot skipped (${repo.status})`);
    return;
  }
  const dir = join(OUT_DIR, 'snapshots', `${label}-${Date.now()}`);
  mkdirSync(dir, { recursive: true });

  const tree = await forge(`/repos/${FORGE_ORG}/${FACTORY}/git/trees/main?recursive=1`, cookie);
  if (tree.ok) writeFileSync(join(dir, 'tree-main.json'), JSON.stringify(await tree.json(), null, 2));

  const pulls = await forge(`/repos/${FORGE_ORG}/${FACTORY}/pulls?state=all`, cookie);
  if (pulls.ok) {
    const list = (await pulls.json()) as Array<{
      number: number;
      title: string;
      state: string;
      merged?: boolean;
      head?: { ref?: string };
      base?: { ref?: string };
    }>;
    writeFileSync(join(dir, 'pulls.json'), JSON.stringify(list, null, 2));
    for (const pr of list) {
      const diff = await forge(`/repos/${FORGE_ORG}/${FACTORY}/pulls/${pr.number}.diff`, cookie);
      if (diff.ok) writeFileSync(join(dir, `pr-${pr.number}.diff`), await diff.text());
      const patch = await forge(`/repos/${FORGE_ORG}/${FACTORY}/pulls/${pr.number}.patch`, cookie);
      if (patch.ok) writeFileSync(join(dir, `pr-${pr.number}.patch`), await patch.text());
    }
  }
  console.log(`[ab] forge snapshot -> ${dir}`);
}

/** Delete the target repository so both runs start from the same initial commit. */
async function resetForgeRepo(cookie: string): Promise<void> {
  const response = await forge(`/repos/${FORGE_ORG}/${FACTORY}`, cookie, { method: 'DELETE' });
  console.log(`[ab] forge repo reset -> ${response.status}`);
}

/** Actual patch size from the pull request, independent of the review-packet snapshot. */
async function fetchPrDiff(
  cookie: string,
  number: number,
): Promise<RunResult['prDiff']> {
  const response = await forge(`/repos/${FORGE_ORG}/${FACTORY}/pulls/${number}.diff`, cookie);
  if (!response.ok) return null;
  const text = await response.text();
  let files = 0;
  let additions = 0;
  let deletions = 0;
  for (const line of text.split('\n')) {
    if (line.startsWith('diff --git ')) files += 1;
    else if (line.startsWith('+') && !line.startsWith('+++')) additions += 1;
    else if (line.startsWith('-') && !line.startsWith('---')) deletions += 1;
  }
  return { files, additions, deletions, diffLines: additions + deletions };
}

/**
 * A run that escalates before `ship` never merges, so `main` still holds only the seeded
 * README. In that case the next run already starts from the same base: keep the repo so both
 * pull requests stay live for inspection instead of deleting the first run's evidence.
 */
async function mainIsInitialCommit(cookie: string): Promise<boolean> {
  const response = await forge(`/repos/${FORGE_ORG}/${FACTORY}/git/trees/main?recursive=1`, cookie);
  if (!response.ok) return false;
  const body = (await response.json()) as { tree?: Array<{ path?: string }> };
  const paths = (body.tree ?? []).map((entry) => entry.path).filter(Boolean);
  return paths.length === 0 || (paths.length === 1 && paths[0] === 'README.md');
}

/** Back up, purge, restore with a fresh id, migrate the registry and bootstrap the forge. */
async function resetFactory(cookie: string, existingId: string): Promise<string> {
  const source = join(FACTORY_ROOT, FACTORY);
  if (!existsSync(join(source, 'factory.yaml'))) fail(`definition not found at ${source}`);

  const backup = mkdtempSync(join(tmpdir(), 'url-shortener-ab-'));
  cpSync(source, join(backup, FACTORY), { recursive: true });
  console.log(`[ab] backed up ${source} -> ${backup}`);

  console.log(`[ab] purging ${existingId}`);
  const purge = await request(`/factories/${encodeURIComponent(existingId)}?force=1`, cookie, {
    method: 'DELETE',
  });
  if (!purge.ok) fail(`purge failed (${purge.status}): ${await purge.text()}`);
  rmSync(source, { recursive: true, force: true });
  cpSync(join(backup, FACTORY), source, { recursive: true });

  const id = newFactoryId();
  const manifestPath = join(source, 'factory.yaml');
  const manifest = readFileSync(manifestPath, 'utf8').replace(/^id: fac_.*$/m, `id: ${id}`);
  writeFileSync(manifestPath, manifest, 'utf8');
  console.log(`[ab] recreated ${FACTORY} -> ${id}`);

  run(['bun', 'scripts/migrate-factory-identity.ts'], { DATABASE_URL, FACTORY_ROOT });
  // Keep the previous run's patch. Only reset the repository when a previous run merged;
  // an escalated run leaves `main` at the seeded README, so the next run is already fair.
  await snapshotForgeRepo(cookie, `${FACTORY}-before-${existingId}`);
  if (!(await mainIsInitialCommit(cookie))) {
    await resetForgeRepo(cookie);
  } else {
    console.log('[ab] forge main is still the initial commit; keeping the repository');
  }
  run(['bash', 'scripts/forgejo-bootstrap.sh'], {
    FORGEJO_REPO: FACTORY,
    FORGEJO_FACTORY: FACTORY,
  });
  rmSync(backup, { recursive: true, force: true });
  return id;
}

async function enableAutonomy(cookie: string, factoryId: string): Promise<void> {
  const response = await request(`/factories/${factoryId}/autonomy`, cookie, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      enabled: true,
      actor: 'board-ab',
      reason: 'board A/B verification cycle',
      override: {
        actor: 'board-ab',
        reason: 'fresh factory has no benchmark attestation; audited A/B verification override',
      },
    }),
  });
  if (!response.ok) fail(`autonomy failed (${response.status}): ${await response.text()}`);
  console.log('[ab] autonomy enabled with audited override');
}

async function configureBoard(cookie: string, factoryId: string): Promise<void> {
  const response = await request(`/factories/${factoryId}/integrations/board`, cookie, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      boardUrl: BOARD_FACTORY_URL,
      channel: 'factory',
      secretRef: 'BOARD_OIDC_TOKEN',
      webhookSecretRef: 'BOARD_WEBHOOK_SECRET',
      labels: ['factory-ready'],
      autoCreate: true,
      projectUpdates: true,
      gateReplies: true,
      taskLeases: true,
      enabled: true,
    }),
  });
  if (!response.ok) fail(`configure board failed (${response.status}): ${await response.text()}`);
  const view = (await response.json()) as { secretConfigured?: boolean; webhookSecretConfigured?: boolean };
  console.log(
    `[ab] board configured: token=${view.secretConfigured ? 'resolved' : 'missing'} webhook=${view.webhookSecretConfigured ? 'resolved' : 'missing'}`,
  );
}

/** Board run: post the project request, let the watcher create the work item. */
async function createWorkItemViaBoard(cookie: string, factoryId: string): Promise<string> {
  const before = await listWorkItems(cookie, factoryId);
  const beforeIds = new Set(before.map((item) => item.id));

  const post = await boardRequest('/messages', {
    method: 'POST',
    body: JSON.stringify({
      channel: 'factory',
      text: PROMPT,
      labels: { 'factory-ready': 'true' },
      noSync: true,
    }),
  });
  if (!post.ok) fail(`board post failed (${post.status}): ${await post.text()}`);
  const posted = (await post.json()) as { message?: { id?: string } };
  const messageId = posted.message?.id;
  if (!messageId) fail('board post returned no message id');
  console.log(`[ab] board message ${messageId} posted; waiting for the watcher to create work`);

  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const items = await listWorkItems(cookie, factoryId);
    const created = items.find(
      (item) => !beforeIds.has(item.id) && item.source === 'board',
    );
    if (created) {
      console.log(`[ab] work item ${created.id} created from board message ${messageId}`);
      return created.id;
    }
    await sleep(2_000);
  }
  fail('the board watcher did not create a work item within 60s');
}

async function listWorkItems(
  cookie: string,
  factoryId: string,
): Promise<Array<{ id: string; source: string; title: string; status: string }>> {
  const response = await request(`/factories/${factoryId}/work-items?limit=20`, cookie);
  if (!response.ok) fail(`GET work-items failed (${response.status})`);
  const body = (await response.json()) as {
    workItems?: Array<{ id: string; source: string; title: string; status: string }>;
  };
  return body.workItems ?? [];
}

/** Console run: create the same request through the work-item API. */
async function createWorkItemViaConsole(cookie: string, factoryId: string): Promise<string> {
  const response = await request(`/factories/${factoryId}/work-items`, cookie, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      title: TITLE,
      type: 'task',
      source: 'manual',
      prompt: PROMPT,
    }),
  });
  if (!response.ok) fail(`create work item failed (${response.status}): ${await response.text()}`);
  const body = (await response.json()) as { workItem?: { id: string } };
  if (!body.workItem?.id) fail('create work item returned no id');
  console.log(`[ab] work item ${body.workItem.id} created via the console API`);
  return body.workItem.id;
}

interface WorkItemDetail {
  workItem: {
    id: string;
    status: string;
    stage: string;
    attempt: number;
    source: string;
    title: string;
    prUrl: string | null;
    prNumber: number | null;
    error?: string | null;
    summary?: string | null;
  };
  pendingGate?: {
    stage: string;
    attempt: number;
    gate: string;
    requestedAt: string | null;
  } | null;
  gates: Array<{
    stage: string;
    decision: string | null;
    actor: string | null;
    automatic: boolean;
    decidedAt: string | null;
  }>;
  events: Array<{
    id: number;
    type: string;
    stage: string | null;
    actor: string | null;
    payload: Record<string, unknown>;
    createdAt: string | null;
  }>;
  validation: unknown;
}

async function getDetail(
  cookie: string,
  factoryId: string,
  workItemId: string,
): Promise<WorkItemDetail> {
  const response = await request(`/factories/${factoryId}/work-items/${workItemId}`, cookie);
  if (!response.ok) fail(`work item detail failed (${response.status})`);
  return (await response.json()) as WorkItemDetail;
}

/** Decide the pending gate, either through the board reply or the console API. */
async function decideGate(
  cookie: string,
  factoryId: string,
  workItemId: string,
  detail: WorkItemDetail,
  mode: 'board' | 'console',
  decided: Set<string>,
): Promise<void> {
  const gate = detail.pendingGate;
  if (!gate) return;
  const key = `${workItemId}:${gate.stage}:${gate.attempt}`;
  if (decided.has(key)) return;
  decided.add(key);

  if (mode === 'console') {
    const response = await request(
      `/factories/${factoryId}/work-items/${workItemId}/gates/${gate.stage}`,
      cookie,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          decision: 'approve',
          actor: 'ab-console',
          reason: 'A/B console approval',
        }),
      },
    );
    if (!response.ok) fail(`console gate failed (${response.status}): ${await response.text()}`);
    console.log(`[ab] console approved ${gate.stage} (attempt ${gate.attempt})`);
    return;
  }

  // Board run: reply in the thread with the bound token.
  const threadsResponse = await request(`/factories/${factoryId}/board/threads`, cookie);
  if (!threadsResponse.ok) fail(`board threads failed (${threadsResponse.status})`);
  const threads = (await threadsResponse.json()) as {
    threads?: Array<{ workItemId: string; rootMessageId: string }>;
  };
  const thread = (threads.threads ?? []).find((entry) => entry.workItemId === workItemId);
  if (!thread) fail(`no board thread for work item ${workItemId}`);

  const token = gateToken(BOARD_WEBHOOK_SECRET, {
    workItemId,
    stage: gate.stage,
    attempt: gate.attempt,
  });
  const reply = await boardRequest('/messages', {
    method: 'POST',
    body: JSON.stringify({
      re: thread.rootMessageId,
      text: `/factory approve ${workItemId} ${gate.stage} ${token} board A/B approval`,
      noSync: true,
    }),
  });
  if (!reply.ok) fail(`board gate reply failed (${reply.status}): ${await reply.text()}`);
  const posted = (await reply.json()) as { message?: { id?: string } };
  console.log(
    `[ab] board replied ${posted.message?.id ?? '?'} to approve ${gate.stage} (attempt ${gate.attempt})`,
  );
}

async function collectBoardThread(
  cookie: string,
  factoryId: string,
  workItemId: string,
): Promise<RunResult['boardThread']> {
  const response = await request(`/factories/${factoryId}/board/threads`, cookie);
  if (!response.ok) return null;
  const body = (await response.json()) as {
    threads?: Array<{ workItemId: string; rootMessageId: string }>;
  };
  const thread = (body.threads ?? []).find((entry) => entry.workItemId === workItemId);
  if (!thread) return null;

  const read = await boardRequest(`/messages/${encodeURIComponent(thread.rootMessageId)}`);
  if (!read.ok) return { rootId: thread.rootMessageId, messages: [] };
  const threadView = (await read.json()) as {
    message?: { id: string; text?: string; by?: unknown };
    replies?: Array<{ id: string; text?: string; by?: unknown }>;
  };
  const messages = [
    ...(threadView.message
      ? [{ id: threadView.message.id, by: actorOf(threadView.message.by), text: threadView.message.text ?? '' }]
      : []),
    ...(threadView.replies ?? []).map((reply) => ({
      id: reply.id,
      by: actorOf(reply.by),
      text: reply.text ?? '',
    })),
  ];
  return { rootId: thread.rootMessageId, messages };
}

async function listRuns(
  cookie: string,
  factoryId: string,
): Promise<RunResult['runs']> {
  const response = await request(`/factories/${factoryId}/runs?limit=50`, cookie);
  if (!response.ok) return [];
  const body = (await response.json()) as {
    runs?: Array<{ id: string; status: string; stage?: string | null; durationMs?: number | null; workItemId?: string | null }>;
  };
  return (body.runs ?? []).map((run) => ({
    id: run.id,
    status: run.status,
    stage: run.stage ?? null,
    durationMs: run.durationMs ?? null,
  }));
}

async function runOne(
  cookie: string,
  mode: 'board' | 'console',
  resume?: { factoryId: string; workItemId: string },
): Promise<RunResult> {
  console.log(`\n[ab] ===== ${mode.toUpperCase()} RUN =====`);

  let factoryId: string;
  let workItemId: string;
  let startedAt: string;
  let startedMs: number;

  if (resume) {
    factoryId = resume.factoryId;
    workItemId = resume.workItemId;
    const initial = await getDetail(cookie, factoryId, workItemId);
    const firstEvent = initial.events[0];
    startedAt = firstEvent?.createdAt ?? new Date().toISOString();
    startedMs = firstEvent?.createdAt ? Date.parse(firstEvent.createdAt) : Date.now();
    console.log(`[ab] resuming ${mode} run ${workItemId} in ${factoryId} from ${startedAt}`);
  } else {
    const existingId = await factoryIdOf(cookie);
    factoryId = await resetFactory(cookie, existingId);
    if (mode === 'board') await configureBoard(cookie, factoryId);
    await enableAutonomy(cookie, factoryId);
    startedAt = new Date().toISOString();
    startedMs = Date.now();
    workItemId =
      mode === 'board'
        ? await createWorkItemViaBoard(cookie, factoryId)
        : await createWorkItemViaConsole(cookie, factoryId);
  }

  const decided = new Set<string>();
  const gateDecisionMode: string[] = [];

  if (resume) {
    const initial = await getDetail(cookie, factoryId, workItemId);
    for (const gate of initial.gates) {
      if (!gate.decision) continue;
      gateDecisionMode.push(
        `${gate.stage}:${gate.actor?.startsWith('board:') ? 'board-reply' : 'console-api'}`,
      );
    }
  }
  const deadline = Date.now() + TIMEOUT_MIN * 60 * 1000;
  let last = '';

  while (Date.now() < deadline) {
    const detail = await getDetail(cookie, factoryId, workItemId);
    const item = detail.workItem;
    const line = `${item.status}/${item.stage} attempt=${item.attempt} pending=${
      detail.pendingGate?.stage ?? '-'
    } pr=${item.prUrl ?? '-'}`;
    if (line !== last) {
      console.log(`[ab] ${new Date().toISOString()} ${line}`);
      last = line;
    }

    if (detail.pendingGate) {
      await decideGate(cookie, factoryId, workItemId, detail, mode, decided);
      gateDecisionMode.push(
        `${detail.pendingGate.stage}:${mode === 'board' ? 'board-reply' : 'console-api'}`,
      );
    }

    if (['done', 'failed', 'blocked', 'cancelled', 'escalated'].includes(item.status)) {
      const terminalAt = new Date().toISOString();
      const finalDetail = await getDetail(cookie, factoryId, workItemId);
      const reviewPacketEvent = [...finalDetail.events]
        .reverse()
        .find((event) => event.type === 'review.packet');
      const boardThread =
        mode === 'board' ? await collectBoardThread(cookie, factoryId, workItemId) : null;
      const prDiff = item.prNumber ? await fetchPrDiff(cookie, item.prNumber) : null;
      const runs = await listRuns(cookie, factoryId);

      const result: RunResult = {
        mode,
        factoryId,
        workItemId,
        startedAt,
        terminalAt,
        durationMs: Date.now() - startedMs,
        terminal: {
          status: item.status,
          stage: item.stage,
          prUrl: item.prUrl,
          prNumber: item.prNumber,
          error: item.error ?? null,
          summary: item.summary ?? null,
        },
        gates: finalDetail.gates,
        gateDecisionMode,
        events: finalDetail.events.map((event) => ({
          type: event.type,
          stage: event.stage,
          actor: event.actor,
          at: event.createdAt,
        })),
        reviewPacket: (reviewPacketEvent?.payload as Record<string, unknown> | undefined) ?? null,
        prDiff,
        validation: finalDetail.validation,
        boardThread,
        runs,
      };

      const out = join(OUT_DIR, `${mode}.json`);
      writeFileSync(out, JSON.stringify(result, null, 2));
      console.log(`[ab] ${mode} terminal ${item.status}; result -> ${out}`);
      if (boardThread) {
        console.log(`[ab] board thread ${boardThread.rootId}: ${boardThread.messages.length} messages`);
      }
      return result;
    }

    await sleep(15_000);
  }

  fail(`${mode} run timed out after ${TIMEOUT_MIN} minutes`);
}

interface ReviewPacketView {
  changedFiles?: number;
  diffStats?: { additions?: number; deletions?: number };
  riskTier?: string;
  slopStatus?: string;
  slopActual?: { diffLines?: number; changedFiles?: number; newDependencies?: number };
  slopBudget?: { maxDiffLines?: number; maxChangedFiles?: number; maxNewDependencies?: number };
  reviewerChecklist?: unknown[];
  acceptanceCriteria?: unknown[];
  proofArtifacts?: unknown[];
}

interface ValidationView {
  contract?: { checks?: Array<{ required?: boolean }> };
  status?: string;
  checks?: Array<{ status?: string }>;
}

function countType(result: RunResult, type: string): number {
  return result.events.filter((event) => event.type === type).length;
}

/** Seconds between the gate request and the decision for a human-decided stage. */
function gateLatencySeconds(result: RunResult, stage: string): number | null {
  const gate = result.gates.find(
    (entry) =>
      entry.stage === stage &&
      (entry.actor?.startsWith('board:') || entry.actor === 'ab-console') &&
      entry.requestedAt &&
      entry.decidedAt,
  );
  if (!gate?.requestedAt || !gate.decidedAt) return null;
  const ms = Date.parse(gate.decidedAt) - Date.parse(gate.requestedAt);
  return Number.isFinite(ms) && ms >= 0 ? Math.round(ms / 1000) : null;
}

function validationSummary(result: RunResult): string {
  const validation = result.validation as ValidationView | null;
  const checks = validation?.contract?.checks ?? [];
  const required = checks.filter((check) => check.required).length;
  const evidenceEvents = countType(result, 'validation.evidence');
  const status = evidenceEvents > 0 ? 'evaluated' : 'not reached';
  return `${status} (${checks.length} contract checks, ${required} required, ${evidenceEvents} evidence event${evidenceEvents === 1 ? '' : 's'})`;
}

function packetSummary(packet: ReviewPacketView | null): string {
  if (!packet) return '—';
  const actual = packet.slopActual?.diffLines;
  const budget = packet.slopBudget?.maxDiffLines;
  const slop =
    actual !== undefined && budget !== undefined
      ? `${actual}/${budget} ${packet.slopStatus ?? '?'}`
      : (packet.slopStatus ?? '—');
  return `${packet.changedFiles ?? '?'} files, +${packet.diffStats?.additions ?? '?'}/-${
    packet.diffStats?.deletions ?? '?'
  }, risk ${packet.riskTier ?? '?'}, slop ${slop}`;
}

/** `board-reply` for a board-authored gate, `console-api` for the A/B console actor, else agent. */
function gateModes(result: RunResult): string[] {
  return result.gates.map((gate) => {
    const actor = gate.actor ?? '';
    const how = actor.startsWith('board:')
      ? 'board-reply'
      : actor === 'ab-console'
        ? 'console-api'
        : 'agent';
    return `${gate.stage}:${how}`;
  });
}

function prDiffSummary(diff: RunResult['prDiff']): string {
  return diff ? `${diff.files} files, +${diff.additions}/-${diff.deletions}` : '—';
}

function boardThreadSummary(thread: RunResult['boardThread']): string {
  if (!thread) return '— (console inbox/event log)';
  const projected = thread.messages.filter((message) => message.by?.includes('+factory')).length;
  const human = thread.messages.length - projected;
  return `${thread.messages.length} messages (${human} human/agent posts, ${projected} projections)`;
}

function comparison(results: RunResult[]): string {
  const [a, b] = results;
  if (!a || !b) return '# Board A/B comparison\n\nOne run did not complete.\n';
  const aPacket = a.reviewPacket as ReviewPacketView | null;
  const bPacket = b.reviewPacket as ReviewPacketView | null;
  const humanStages = (result: RunResult): string[] =>
    result.gates
      .filter((gate) => gate.actor?.startsWith('board:') || gate.actor === 'ab-console')
      .map((gate) => gate.stage)
      .filter((stage, index, all) => all.indexOf(stage) === index);

  const lines: string[] = [];
  lines.push('# Board A/B comparison — URL shortener');
  lines.push('');
  lines.push('Same project, same `url-shortener` factory, same prompt, model, stages and merge');
  lines.push('policy. The only difference is how the work entered the factory and how the two');
  lines.push('human gates (`triage`, `spec`) were decided.');
  lines.push('');
  lines.push('| Metric | Board run | Console run |');
  lines.push('|---|---|---|');
  lines.push(`| Entry | board message → signed watcher → work item | console API work item |`);
  lines.push(`| Factory id | \`${a.factoryId}\` | \`${b.factoryId}\` |`);
  lines.push(`| Work item | \`${a.workItemId}\` | \`${b.workItemId}\` |`);
  lines.push(`| Terminal | **${a.terminal.status}** at \`${a.terminal.stage}\` | **${b.terminal.status}** at \`${b.terminal.stage}\` |`);
  lines.push(`| Duration | ${(a.durationMs / 1000).toFixed(0)}s | ${(b.durationMs / 1000).toFixed(0)}s |`);
  lines.push(`| PR | ${a.terminal.prUrl ?? '—'} | ${b.terminal.prUrl ?? '—'} |`);
  lines.push(`| PR diff | ${prDiffSummary(a.prDiff)} | ${prDiffSummary(b.prDiff)} |`);
  lines.push(`| Gate decisions | ${gateModes(a).join(', ') || '—'} | ${gateModes(b).join(', ') || '—'} |`);
  lines.push(`| Gate actors | ${a.gates.map((g) => `${g.stage}:${g.actor ?? '?'}`).join(', ')} | ${b.gates.map((g) => `${g.stage}:${g.actor ?? '?'}`).join(', ')} |`);
  lines.push(`| Review loops | ${countType(a, 'loop.requested_changes')} request_changes, ${countType(a, 'loop.escalated')} escalated | ${countType(b, 'loop.requested_changes')} request_changes, ${countType(b, 'loop.escalated')} escalated |`);
  lines.push(`| Review verdicts | ${countType(a, 'review.verdict')} | ${countType(b, 'review.verdict')} |`);
  lines.push(`| Review packet | ${packetSummary(aPacket)} | ${packetSummary(bPacket)} |`);
  lines.push(`| Validation | ${validationSummary(a)} | ${validationSummary(b)} |`);
  lines.push(`| Events | ${a.events.length} | ${b.events.length} |`);
  lines.push(`| Board thread | ${boardThreadSummary(a.boardThread)} | ${boardThreadSummary(b.boardThread)} |`);
  lines.push('');
  lines.push('## Result quality');
  lines.push('');
  const verifyGate = (result: RunResult): (typeof result.gates)[number] | undefined =>
    [...result.gates].reverse().find((gate) => gate.stage === 'verify');
  const aVerify = verifyGate(a);
  const bVerify = verifyGate(b);
  lines.push(
    `- Verify: board ${aVerify ? `reached (${aVerify.decision})` : 'not reached'}; console ${
      bVerify ? `reached (${bVerify.decision})` : 'not reached'
    }.`,
  );
  if (aVerify?.verdict?.summary) {
    lines.push(`  Board QA verdict: ${String(aVerify.verdict.summary).replace(/\s+/g, ' ').slice(0, 320)}`);
  }
  lines.push(
    `- PR diff: board ${prDiffSummary(a.prDiff)}; console ${prDiffSummary(b.prDiff)}.`,
  );
  lines.push(
    `- Review packet at the last review: board ${packetSummary(aPacket)}; console ${packetSummary(bPacket)}.`,
  );
  const reviewApprovals = (result: RunResult): number =>
    result.events.filter((event) => event.type === 'review.verdict').length;
  lines.push(
    `- Review committee verdict events: board ${reviewApprovals(a)}, console ${reviewApprovals(b)}.`,
  );
  lines.push('');
  lines.push('## Human-gate latency');
  lines.push('');
  lines.push('| Gate | Board | Console |');
  lines.push('|---|---|---|');
  for (const stage of ['triage', 'spec']) {
    const boardLatency = gateLatencySeconds(a, stage);
    const consoleLatency = gateLatencySeconds(b, stage);
    lines.push(
      `| ${stage} | ${boardLatency === null ? '—' : `${boardLatency}s (signed board reply)`} | ${
        consoleLatency === null ? '—' : `${consoleLatency}s (console API)`
      } |`,
    );
  }
  lines.push('');
  lines.push('Latency is request → decision inside the run. It measures the harness, not a real');
  lines.push('human; both were decided by the A/B script as soon as the gate appeared.');
  lines.push('');
  lines.push('## What the board adds');
  lines.push('');
  lines.push('- One human-readable thread carries the intake, each gate request with its bound');
  lines.push('  token, the signed reply, the decision, PR commits/opens, slop and review packets,');
  lines.push('  and every stage transition. The console run has the same facts split across the');
  lines.push('  event log, inbox and work-item page.');
  lines.push('- The board reply is authenticated by the HMAC token bound to');
  lines.push('  `(workItemId, stage, attempt)` and by the board author identity; the console run');
  lines.push('  uses the session-authenticated gate API. Both reach the same gate service.');
  lines.push('- The board run records the human gate actor as `board:<board-user>`; the console run');
  lines.push('  records `ab-console`. That identity is visible in the audit trail.');
  lines.push('- The thread is a durable, append-only record outside the factory database: useful');
  lines.push('  for stakeholders who do not have a console session.');
  lines.push('');
  lines.push('## What the board does not change');
  lines.push('');
  lines.push('The board is an intake/projection surface, not a second source of truth. Generation,');
  lines.push('review, slop budgets, validation, merge policy and the patch itself run through the');
  lines.push('same worker and agents in both runs. A difference in code, findings or QA verdict is');
  lines.push('model variance, not the board. The board is worse only when it is unavailable: a');
  lines.push('down board stops intake and projections, while the console API keeps working.');
  lines.push('');
  lines.push('## Observations');
  lines.push('');
  const lastGate = (result: RunResult): string => {
    const gate = [...result.gates].reverse().find((entry) => entry.decision);
    return gate ? `${gate.stage}: ${gate.decision}${gate.reason ? ` (${gate.reason})` : ''}` : '—';
  };
  const aLast = lastGate(a);
  const bLast = lastGate(b);
  lines.push(`- Final gate: board ${aLast}; console ${bLast}.`);
  if (aLast.includes('validation incomplete') && bLast.includes('validation incomplete')) {
    lines.push(
      '- Both runs hit the same verify-stage validation gap: the QA agent proved the service',
    );
    lines.push(
      '  with `npm test`/`tsc`/curl, but the factory contract also demanded repo-level `bun`',
    );
    lines.push(
      '  checks and a pre-patch regression proof for a brand-new test file. That gap lives in',
    );
    lines.push('  the factory definition/verify gate, not in the board.');
  }
  const aSlopActual = aPacket?.slopActual?.diffLines;
  const aSlopBudget = aPacket?.slopBudget?.maxDiffLines;
  const bSlopActual = bPacket?.slopActual?.diffLines;
  const bSlopBudget = bPacket?.slopBudget?.maxDiffLines;
  lines.push(
    `- Slop: board ${aSlopActual ?? '?'}/${aSlopBudget ?? '?'} (${aPacket?.slopStatus ?? '?'}); console ${
      bSlopActual ?? '?'}/${bSlopBudget ?? '?'} (${bPacket?.slopStatus ?? '?'}).`,
  );
  if (aSlopActual !== undefined && aSlopActual === aSlopBudget) {
    lines.push(
      '  The board run converged on exactly the cap after two `request_changes` loops; that is',
    );
    lines.push(
      '  budget-fitting, not necessarily less redundancy. The review packet should say which',
    );
    lines.push('  files were trimmed and why.');
  }
  lines.push('- The board thread is complete but verbose: every worker event becomes a reply, so');
  lines.push('  one small run produced dozens of messages. Grouping stage transitions would help.');
  lines.push('- The board gate request message exposes the token in plain text in the thread. That');
  lines.push('  is convenient for a human reply but means anyone who can read the thread can decide');
  lines.push('  the gate; scope the channel accordingly.');
  lines.push('');
  lines.push('## Raw results');
  lines.push('');
  lines.push(`- \`${join(OUT_DIR, 'board.json')}\``);
  lines.push(`- \`${join(OUT_DIR, 'console.json')}\``);
  lines.push(`- \`${join(OUT_DIR, 'snapshots')}\` (saved PR diffs before each repository reset)`);
  return lines.join('\n');
}

/** Rebuild the report from the two saved result files (no API calls). */
function writeComparison(): void {
  const boardFile = join(OUT_DIR, 'board.json');
  const consoleFile = join(OUT_DIR, 'console.json');
  if (!existsSync(boardFile) || !existsSync(consoleFile)) {
    console.log('[ab] comparison needs both board.json and console.json');
    return;
  }
  const board = JSON.parse(readFileSync(boardFile, 'utf8')) as RunResult;
  const consoleResult = JSON.parse(readFileSync(consoleFile, 'utf8')) as RunResult;
  const report = comparison([board, consoleResult]);
  const out = join(OUT_DIR, 'comparison.md');
  writeFileSync(out, report);
  console.log(`\n[ab] comparison -> ${out}\n`);
  console.log(report);
}

async function main(): Promise<void> {
  mkdirSync(OUT_DIR, { recursive: true });
  if (MODE === 'compare') {
    writeComparison();
    return;
  }

  const cookie = await login();
  const results: RunResult[] = [];

  if (MODE === 'board' || MODE === 'both') {
    results.push(await runOne(cookie, 'board', RESUME));
  }
  if (MODE === 'console' || MODE === 'both') {
    results.push(await runOne(cookie, 'console'));
  }

  // Generate the comparison from whatever results exist on disk, so a resumed board run
  // and a later console run still produce one report.
  writeComparison();
}

await main();
