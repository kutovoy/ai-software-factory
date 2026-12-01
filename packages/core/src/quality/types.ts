import { RISK_TIERS, type RiskTier } from '../governance/risk';

/**
 * Risk-tiered slop budgets and proof requirements (change
 * `add-anti-slop-budgets-and-proof`).
 *
 * Pure data + defaults only: no Node APIs, safe for the workflow sandbox. Resolution and
 * parsing live in `./slop`.
 */

/** The tiers a budget is declared for; aliases `RISK_TIERS` so the unions never drift. */
export const SLOP_BUDGET_TIERS = RISK_TIERS;
export type SlopBudgetTier = RiskTier;

/** Caps for one risk tier; a metric above its cap is a slop overage. */
export interface SlopBudget {
  maxDiffLines: number;
  maxChangedFiles: number;
  maxNewDependencies: number;
  maxDuplicationDeltaPercent: number;
  maxComplexityDelta: number;
}

export const DEFAULT_SLOP_BUDGETS: Record<RiskTier, SlopBudget> = {
  low: {
    maxDiffLines: 200,
    maxChangedFiles: 5,
    maxNewDependencies: 0,
    maxDuplicationDeltaPercent: 0.5,
    maxComplexityDelta: 5,
  },
  medium: {
    maxDiffLines: 400,
    maxChangedFiles: 10,
    maxNewDependencies: 1,
    maxDuplicationDeltaPercent: 1,
    maxComplexityDelta: 10,
  },
  high: {
    maxDiffLines: 800,
    maxChangedFiles: 20,
    maxNewDependencies: 2,
    maxDuplicationDeltaPercent: 2,
    maxComplexityDelta: 20,
  },
};

/** A partial per-tier override; missing fields and tiers inherit the defaults. */
export interface SlopBudgetConfig {
  low?: Partial<SlopBudget>;
  medium?: Partial<SlopBudget>;
  high?: Partial<SlopBudget>;
}

export const PROOF_KINDS = ['screenshot', 'video', 'html', 'curl', 'report', 'file'] as const;
export type ProofKind = (typeof PROOF_KINDS)[number];

/**
 * Factory-level attention budget (change `add-review-capacity-and-compounding`).
 *
 * The factory can produce more changes than a team can review; these caps make review
 * capacity an explicit, measurable backpressure signal. Every field is optional so old
 * factories validate with the shipped defaults.
 */
export interface ReviewCapacityConfig {
  /** Maximum pending review gates across the factory. */
  maxOpenGates?: number;
  /** Maximum unread diff lines across pending review gates. */
  maxUnreadDiffLines?: number;
  /** Maximum age (hours) of the oldest pending review gate. */
  maxGateAgeHours?: number;
  /** Maximum review effort (hours) the team can spend per week. */
  maxReviewHoursPerWeek?: number;
  /** Maximum unreviewed top-level modules; omitted means "report only, do not gate". */
  maxUnreviewedModules?: number;
}

/** Shipped review-capacity defaults. */
export const DEFAULT_REVIEW_CAPACITY = {
  maxOpenGates: 20,
  maxUnreadDiffLines: 4000,
  maxGateAgeHours: 48,
  maxReviewHoursPerWeek: 20,
} as const;

/** A capacity config with every cap resolved to a number. */
export interface ResolvedReviewCapacity {
  maxOpenGates: number;
  maxUnreadDiffLines: number;
  maxGateAgeHours: number;
  maxReviewHoursPerWeek: number;
  /** Omitted when the factory did not opt into a comprehension-debt gate. */
  maxUnreviewedModules?: number;
}

/** Current factory review pressure against the resolved caps. */
export interface ReviewCapacityStatus {
  saturated: boolean;
  openGates: number;
  unreadDiffLines: number;
  oldestGateHours: number;
  /** Human-readable reasons, e.g. `open gates 21 > 20`; empty when within bounds. */
  reasons: string[];
}

/**
 * Honest aggregate comprehension proxies. They never claim a human read a specific diff;
 * they report how much shipped work has not been reviewed by a human.
 */
export interface ComprehensionMetrics {
  unreadDiffLines: number;
  itemsWithoutHumanReview: number;
  modulesWithoutHumanTouch: number;
  reviewCoveragePercent: number;
  /** Top-level modules/paths with unreviewed work; sorted, aggregate only. */
  modules: string[];
}

/**
 * Factory-level standards guard (change `add-risk-aware-routing-and-standards`).
 *
 * Caps the blast radius a single change may have: how many public API surfaces and schema
 * files it touches. Defaults are shipped, so old factories validate unchanged.
 */
export interface QualityStandards {
  maxPublicApiChanges: number;
  maxSchemaChanges: number;
  /** Recorded for future use; the P2 gate evaluates the counts only. */
  requireMigrationForSchemaChange: boolean;
}

/** Shipped standards defaults. */
export const DEFAULT_QUALITY_STANDARDS: QualityStandards = {
  maxPublicApiChanges: 5,
  maxSchemaChanges: 3,
  requireMigrationForSchemaChange: false,
};

/** Measured blast radius against the resolved caps. */
export interface StandardsStatus {
  maxPublicApiChanges: number;
  maxSchemaChanges: number;
  publicApiChanges: number;
  schemaChanges: number;
  status: 'pass' | 'exceeded';
}

/**
 * Dependency gate (OpenSpec `add-pr-evidence-gates`). Every field is optional so a factory
 * that never declares the block keeps the previous behaviour: count-only slop budget.
 */
export interface DependencyPolicy {
  /** Exact names or `@scope/*` prefixes allowed to be added; empty means no allowlist. */
  allow: string[];
  /** Exact names or `@scope/*` prefixes that are always blocked. */
  deny: string[];
  /** Added packages published more recently than this are blocked when age is known. */
  maxAgeDays?: number;
  /** Added packages below this OpenSSF Scorecard are blocked when a score is supplied. */
  minScorecard?: number;
  /** Require per-package registry evidence before the gate passes. */
  requireRegistryEvidence: boolean;
}

export const DEFAULT_DEPENDENCY_POLICY: DependencyPolicy = {
  allow: [],
  deny: [],
  requireRegistryEvidence: false,
};

/** The factory's optional `quality` block. */
export interface QualityConfig {
  slopBudget?: SlopBudgetConfig;
  proof?: {
    requireForUi?: boolean;
    kinds?: ProofKind[];
  };
  /** Review-capacity caps (change `add-review-capacity-and-compounding`). */
  reviewCapacity?: ReviewCapacityConfig;
  /** Public-API/schema blast-radius caps (change `add-risk-aware-routing-and-standards`). */
  standards?: QualityStandards;
  /** Added-dependency policy (OpenSpec `add-pr-evidence-gates`). */
  dependencies?: DependencyPolicy;
}

/** Per-file counts derived from a unified diff. */
export interface PatchFileStats {
  path: string;
  additions: number;
  deletions: number;
}

export interface PatchMetrics {
  changedFiles: number;
  additions: number;
  deletions: number;
  diffLines: number;
  newDependencies: number;
  files: PatchFileStats[];
}

export interface SlopOverage {
  metric: keyof SlopBudget;
  actual: number;
  limit: number;
}

export interface SlopEvaluation {
  status: 'pass' | 'exceeded' | 'unknown';
  overages: SlopOverage[];
}

export const PLAN_DEPTHS = ['none', 'light', 'full'] as const;
export type PlanDepth = (typeof PLAN_DEPTHS)[number];

export const EXPECTED_PAIN_LEVELS = ['low', 'medium', 'high'] as const;
export type ExpectedPain = (typeof EXPECTED_PAIN_LEVELS)[number];
