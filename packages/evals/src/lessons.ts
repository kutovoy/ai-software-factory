/**
 * Deterministic session learning (change `add-compounding-and-dark-maintenance`).
 *
 * Lessons are extracted from structured run evidence, not model prose: a failed gate, a
 * failed validation check, a tool error or a repeated context miss. The output is bounded,
 * deduplicated and carries provenance, so an approved lesson can enter a context pack without
 * turning a hallucinated summary into policy.
 */

export type LessonKind = 'gate' | 'validation' | 'tool' | 'context';

export interface LessonSource {
  runId: string | null;
  workItemId: string | null;
  stage: string | null;
  eventId: string | null;
}

export interface Lesson {
  id: string;
  kind: LessonKind;
  /** Bounded, deterministic text; never a model paraphrase. */
  summary: string;
  source: LessonSource;
  confidence: 'high' | 'medium';
}

export interface LessonInput {
  runId?: string | null;
  workItemId?: string | null;
  stage?: string | null;
  gateFeedback?: string | null;
  gateReason?: string | null;
  failedChecks?: Array<{ id: string; detail?: string | null }>;
  toolErrors?: Array<{ tool: string; message: string }>;
  contextMisses?: string[];
}

function stableId(kind: LessonKind, summary: string): string {
  let hash = 2166136261;
  for (let index = 0; index < summary.length; index += 1) {
    hash ^= summary.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `lesson_${kind}_${(hash >>> 0).toString(36)}`;
}

function clean(value: string | null | undefined, max = 240): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.replace(/\s+/g, ' ').trim();
  return trimmed.length > 0 ? trimmed.slice(0, max) : null;
}

/**
 * Extracts at most `limit` lessons. A gate feedback/reason is one lesson; every failed
 * validation check is one; every distinct tool error is one; context misses are grouped.
 */
export function extractLessons(input: LessonInput, limit = 5): Lesson[] {
  const source: LessonSource = {
    runId: input.runId ?? null,
    workItemId: input.workItemId ?? null,
    stage: input.stage ?? null,
    eventId: null,
  };
  const lessons: Lesson[] = [];
  const seen = new Set<string>();
  const push = (kind: LessonKind, summary: string | null, confidence: Lesson['confidence']): void => {
    if (!summary) return;
    const key = `${kind}:${summary}`;
    if (seen.has(key)) return;
    seen.add(key);
    lessons.push({ id: stableId(kind, summary), kind, summary, source, confidence });
  };

  const gate = clean(input.gateFeedback) ?? clean(input.gateReason);
  push('gate', gate ? `gate requested changes: ${gate}` : null, 'high');

  for (const check of input.failedChecks ?? []) {
    const detail = clean(check.detail);
    push(
      'validation',
      detail ? `check ${check.id} failed: ${detail}` : `check ${check.id} failed`,
      'high',
    );
  }

  for (const error of input.toolErrors ?? []) {
    const message = clean(error.message, 160);
    if (!message) continue;
    push('tool', `tool ${error.tool} failed: ${message}`, 'medium');
  }

  const misses = (input.contextMisses ?? [])
    .map((miss) => clean(miss, 120))
    .filter((miss): miss is string => miss !== null);
  if (misses.length > 0) {
    push('context', `context missed: ${[...new Set(misses)].sort().join(', ')}`, 'medium');
  }

  return lessons.slice(0, Math.max(1, limit));
}

/**
 * Merges new lessons into an existing bounded list. Existing order is preserved; a duplicate
 * id is skipped and the oldest entries are dropped when the cap is exceeded.
 */
export function mergeLessons(existing: Lesson[], incoming: Lesson[], max = 20): Lesson[] {
  const byId = new Map(existing.map((lesson) => [lesson.id, lesson]));
  for (const lesson of incoming) {
    if (!byId.has(lesson.id)) byId.set(lesson.id, lesson);
  }
  return [...byId.values()].slice(-Math.max(1, max));
}
