'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { BoardIntegrationWire } from '@/lib/types';

/**
 * Vercel Board connection form (change `add-vercel-board-integration`).
 *
 * The console never receives a token: it sends secret *names*, and the API resolves the
 * values at run time (ADR-023). The board watcher signs forwarded events with the webhook
 * secret; a verified reply may decide a gate only when it carries the gate token.
 */
export function BoardIntegrationForm({
  factoryId,
  integration,
}: {
  factoryId: string;
  integration: BoardIntegrationWire;
}) {
  const router = useRouter();
  const [boardUrl, setBoardUrl] = useState(integration.boardUrl ?? '');
  const [channel, setChannel] = useState(integration.channel ?? 'factory');
  const [secretRef, setSecretRef] = useState(integration.secretRef ?? 'BOARD_OIDC_TOKEN');
  const [webhookSecretRef, setWebhookSecretRef] = useState(
    integration.webhookSecretRef ?? 'BOARD_WEBHOOK_SECRET',
  );
  const [labels, setLabels] = useState(integration.labels.join(', ') || 'factory-ready');
  const [source, setSource] = useState(integration.source ?? '');
  const [autoCreate, setAutoCreate] = useState(integration.autoCreate);
  const [projectUpdates, setProjectUpdates] = useState(integration.projectUpdates);
  const [gateReplies, setGateReplies] = useState(integration.gateReplies);
  const [taskLeases, setTaskLeases] = useState(integration.taskLeases);
  const [enabled, setEnabled] = useState(integration.enabled);
  const [leaseMinutes, setLeaseMinutes] = useState(
    Math.max(1, Math.round(integration.leaseTtlMs / 60_000)),
  );
  const [maxEventsPerMinute, setMaxEventsPerMinute] = useState(integration.maxEventsPerMinute);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const submit = async (): Promise<void> => {
    setError(null);
    setNotice(null);
    if (!boardUrl.trim()) {
      setError('a board URL is required (the mount URL, ending in /api/board)');
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(
        `/api/v1/factories/${encodeURIComponent(factoryId)}/integrations/board`,
        {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            boardUrl: boardUrl.trim(),
            channel: channel.trim(),
            secretRef: secretRef.trim(),
            webhookSecretRef: webhookSecretRef.trim(),
            labels: labels.split(',').map((entry) => entry.trim()).filter(Boolean),
            ...(source.trim() ? { source: source.trim() } : {}),
            autoCreate,
            projectUpdates,
            gateReplies,
            taskLeases,
            leaseTtlMs: Math.max(1, leaseMinutes) * 60_000,
            maxEventsPerMinute,
            enabled,
          }),
        },
      );
      const payload = (await response.json().catch(() => ({}))) as {
        message?: string;
        code?: string;
      };
      if (!response.ok) {
        throw new Error(payload.message ?? payload.code ?? `request failed (${response.status})`);
      }
      setNotice('Board connection saved.');
      router.refresh();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : String(submitError));
    } finally {
      setBusy(false);
    }
  };

  const field =
    'mt-1 block w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900';

  return (
    <div className="space-y-3" data-testid="board-integration-form">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-slate-600">
          Board URL
          <input
            data-testid="board-url-input"
            value={boardUrl}
            onChange={(event) => setBoardUrl(event.target.value)}
            placeholder="https://board.example.com/api/board"
            className={field}
          />
          <span className="mt-1 block text-[11px] text-slate-500">
            The board mount URL. The OIDC token&apos;s audience must equal it exactly.
          </span>
        </label>
        <label className="text-xs text-slate-600">
          Channel (or subtree)
          <input
            data-testid="board-channel-input"
            value={channel}
            onChange={(event) => setChannel(event.target.value)}
            placeholder="factory"
            className={field}
          />
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-slate-600">
          Board token secret reference
          <input
            data-testid="board-secret-ref-input"
            value={secretRef}
            onChange={(event) => setSecretRef(event.target.value)}
            className={field}
          />
          <span className="mt-1 block text-[11px] text-slate-500">
            A secret name, never a value. Use a Vercel OIDC token scoped to this board URL.
          </span>
        </label>
        <label className="text-xs text-slate-600">
          Watcher webhook secret reference
          <input
            data-testid="board-webhook-secret-ref-input"
            value={webhookSecretRef}
            onChange={(event) => setWebhookSecretRef(event.target.value)}
            className={field}
          />
          <span className="mt-1 block text-[11px] text-slate-500">
            The shared HMAC key the board watcher signs forwarded events with.
          </span>
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-slate-600">
          Labels that qualify a message
          <input
            data-testid="board-labels-input"
            value={labels}
            onChange={(event) => setLabels(event.target.value)}
            placeholder="factory-ready"
            className={field}
          />
          <span className="mt-1 block text-[11px] text-slate-500">
            Comma separated. `key` matches presence, `key=value` matches the value. Empty accepts all.
          </span>
        </label>
        <label className="text-xs text-slate-600">
          Source filter (optional)
          <input
            data-testid="board-source-input"
            value={source}
            onChange={(event) => setSource(event.target.value)}
            placeholder="vercel"
            className={field}
          />
        </label>
      </div>

      <div className="flex flex-wrap gap-4 text-xs text-slate-700">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            data-testid="board-auto-create-input"
            checked={autoCreate}
            onChange={(event) => setAutoCreate(event.target.checked)}
          />
          Create work items from matching messages
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            data-testid="board-project-updates-input"
            checked={projectUpdates}
            onChange={(event) => setProjectUpdates(event.target.checked)}
          />
          Project stage/gate/PR updates into the thread
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            data-testid="board-gate-replies-input"
            checked={gateReplies}
            onChange={(event) => setGateReplies(event.target.checked)}
          />
          Verified replies may decide gates
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            data-testid="board-task-leases-input"
            checked={taskLeases}
            onChange={(event) => setTaskLeases(event.target.checked)}
          />
          Map Board tasks to advisory leases
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            data-testid="board-enabled-input"
            checked={enabled}
            onChange={(event) => setEnabled(event.target.checked)}
          />
          Enabled
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-xs text-slate-600">
          Lease TTL (minutes)
          <input
            type="number"
            min={1}
            max={1440}
            data-testid="board-lease-minutes-input"
            value={leaseMinutes}
            onChange={(event) => setLeaseMinutes(Number(event.target.value) || 1)}
            className={field}
          />
        </label>
        <label className="text-xs text-slate-600">
          Max events per minute
          <input
            type="number"
            min={1}
            max={600}
            data-testid="board-max-events-input"
            value={maxEventsPerMinute}
            onChange={(event) => setMaxEventsPerMinute(Number(event.target.value) || 1)}
            className={field}
          />
        </label>
      </div>

      <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
        <div className="font-medium text-slate-700">Watcher events URL</div>
        <div data-testid="board-events-url" className="mt-1 break-all font-mono text-[11px] text-slate-800">
          {integration.eventsUrl}
        </div>
        <p className="mt-2">
          Add a watcher beside the board (see <code>docs/BOARD-WATCHER.md</code>) with
          <code> tail: &quot;{channel || 'factory'}&quot;</code>. Its <code>run</code> forwards the event here with
          <code> x-factory-signature: sha256=…</code>.
        </p>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          data-testid="board-save"
          onClick={() => void submit()}
          disabled={busy}
          className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50"
        >
          {busy ? 'Saving…' : 'Save connection'}
        </button>
        {error ? (
          <span data-testid="board-form-error" className="text-xs text-red-700">
            {error}
          </span>
        ) : null}
        {notice ? (
          <span data-testid="board-form-notice" className="text-xs text-emerald-700">
            {notice}
          </span>
        ) : null}
      </div>
    </div>
  );
}
