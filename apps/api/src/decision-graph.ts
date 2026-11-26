import { getSql } from '@factory/orchestration';
import type { ApiConfig } from './config';

/**
 * Unified decision graph (change `harden-verification-and-review`).
 *
 * Reconstructs one change end to end from the read model: mission → work item → gates →
 * pull request → merge, plus the experiment flag/result. It is a projection, not a new
 * source of truth; every node carries the row/event it came from and missing links are
 * omitted rather than inferred.
 */

export type DecisionNodeKind =
  | 'mission'
  | 'work_item'
  | 'gate'
  | 'pull_request'
  | 'merge'
  | 'experiment';

export interface DecisionNode {
  id: string;
  kind: DecisionNodeKind;
  label: string;
  status: string | null;
  at: string | null;
  ref: string | null;
}

export interface DecisionEdge {
  from: string;
  to: string;
  kind: string;
}

export interface DecisionGraph {
  factory: string;
  generatedAt: string;
  nodes: DecisionNode[];
  edges: DecisionEdge[];
}

function iso(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

function stringOf(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

export async function getDecisionGraphForApi(
  config: ApiConfig,
  factory: string,
): Promise<DecisionGraph> {
  const sql = getSql();

  const items = (await sql`
    select id, title, status, stage, mission_id, pr_url, pr_number, created_at, updated_at
    from work_items
    where factory = ${factory}
    order by created_at asc
    limit 500
  `) as Array<{
    id: string;
    title: string;
    status: string;
    stage: string;
    mission_id: string | null;
    pr_url: string | null;
    pr_number: number | null;
    created_at: unknown;
    updated_at: unknown;
  }>;

  const gates = (await sql`
    select g.work_item_id, g.stage, g.gate, g.decision, g.actor, g.automatic,
           g.requested_at, g.decided_at
    from gate_decisions g
    join work_items w on w.id = g.work_item_id
    where w.factory = ${factory}
    order by g.requested_at asc
    limit 2000
  `) as Array<{
    work_item_id: string;
    stage: string;
    gate: string;
    decision: string | null;
    actor: string | null;
    automatic: boolean;
    requested_at: unknown;
    decided_at: unknown;
  }>;

  const experimentEvents = (await sql`
    select e.work_item_id, e.type, e.payload, e.created_at
    from work_item_events e
    join work_items w on w.id = e.work_item_id
    where w.factory = ${factory}
      and e.type in ('experiment.flag_created', 'experiment.result', 'experiment.cleaned')
    order by e.id asc
    limit 2000
  `) as Array<{
    work_item_id: string;
    type: string;
    payload: Record<string, unknown>;
    created_at: unknown;
  }>;

  const nodes = new Map<string, DecisionNode>();
  const edges: DecisionEdge[] = [];
  const addNode = (node: DecisionNode): void => {
    if (!nodes.has(node.id)) nodes.set(node.id, node);
  };

  for (const item of items) {
    const workItemId = `work_item:${item.id}`;
    addNode({
      id: workItemId,
      kind: 'work_item',
      label: item.title,
      status: item.status,
      at: iso(item.created_at),
      ref: item.id,
    });

    if (item.mission_id) {
      const missionId = `mission:${item.mission_id}`;
      addNode({
        id: missionId,
        kind: 'mission',
        label: item.mission_id,
        status: null,
        at: null,
        ref: item.mission_id,
      });
      edges.push({ from: missionId, to: workItemId, kind: 'contains' });
    }

    if (item.pr_url || item.pr_number !== null) {
      const prId = `pull_request:${item.pr_number ?? item.pr_url}`;
      addNode({
        id: prId,
        kind: 'pull_request',
        label: item.pr_url ?? `PR #${item.pr_number}`,
        status: item.status === 'done' ? 'merged_or_done' : item.status,
        at: iso(item.updated_at),
        ref: item.pr_url ?? (item.pr_number !== null ? String(item.pr_number) : null),
      });
      edges.push({ from: workItemId, to: prId, kind: 'opened' });
    }
  }

  for (const gate of gates) {
    const workItemId = `work_item:${gate.work_item_id}`;
    if (!nodes.has(workItemId)) continue;
    const gateId = `gate:${gate.work_item_id}:${gate.stage}:${gate.gate}`;
    addNode({
      id: gateId,
      kind: 'gate',
      label: `${gate.stage} · ${gate.gate}`,
      status: gate.decision ?? 'pending',
      at: iso(gate.decided_at ?? gate.requested_at),
      ref: gate.actor,
    });
    edges.push({ from: workItemId, to: gateId, kind: 'waits_on' });
    if (gate.decision === 'approve') {
      for (const [id, node] of nodes) {
        if (node.kind === 'pull_request') {
          edges.push({ from: gateId, to: id, kind: 'approved' });
        }
      }
    }
  }

  for (const event of experimentEvents) {
    const workItemId = `work_item:${event.work_item_id}`;
    if (!nodes.has(workItemId)) continue;
    const flag = stringOf(event.payload.flag);
    if (!flag) continue;
    const experimentId = `experiment:${flag}`;
    addNode({
      id: experimentId,
      kind: 'experiment',
      label: flag,
      status:
        event.type === 'experiment.cleaned'
          ? 'cleaned'
          : event.type === 'experiment.result'
            ? stringOf(event.payload.sampleStatus) ?? 'result'
            : 'created',
      at: iso(event.created_at),
      ref: flag,
    });
    edges.push({ from: workItemId, to: experimentId, kind: event.type });
  }

  return {
    factory,
    generatedAt: new Date().toISOString(),
    nodes: [...nodes.values()],
    edges,
  };
}
