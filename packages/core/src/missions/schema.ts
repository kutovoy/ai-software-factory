import { z } from 'zod';
import { RISK_TIERS } from '../governance/risk';
import { EXPECTED_PAIN_LEVELS, PLAN_DEPTHS } from '../quality/types';
import { VALIDATION_TIERS } from '../validation/types';
import { WORK_ITEM_TYPES } from '../work-items/types';
import {
  MISSION_FEATURE_ID_RE,
  MISSION_ID_RE,
  MISSION_MILESTONE_ID_RE,
  MISSION_STATUSES,
} from './types';

/**
 * Zod mirrors for mission plans and API bodies. The plan schema is deliberately strict:
 * a mission must have at least one milestone, at least one feature, and a validation
 * contract with at least one assertion before any work item starts.
 */

export const missionBudgetSchema = z
  .object({
    maxCostUsd: z.number().min(0).max(1_000_000).optional(),
    maxRuns: z.number().int().min(1).max(10_000).optional(),
    maxWallClockHours: z.number().min(0.1).max(24 * 365).optional(),
  })
  .strict();

export const missionValidationAssertionSchema = z
  .object({
    id: z.string().min(1).max(120),
    title: z.string().min(1).max(200),
    assertion: z.string().min(1).max(4000),
    tier: z.enum(VALIDATION_TIERS),
    required: z.boolean().default(true),
    tool: z.string().min(1).max(120),
    evidence: z.string().min(1).max(500),
    command: z.string().min(1).max(2000).optional(),
    expected: z.string().min(1).max(1000).optional(),
    thresholds: z.record(z.string(), z.number().finite()).optional(),
  })
  .strict();

export const missionValidationContractSchema = z
  .object({
    version: z.literal('v1alpha1'),
    missionId: z.string().regex(MISSION_ID_RE),
    factory: z.string().min(1),
    definitionCommit: z.string().min(7),
    createdAt: z.string().min(1),
    enforce: z.boolean().default(true),
    assertions: z.array(missionValidationAssertionSchema).min(1),
    risks: z.array(z.string()).default([]),
    source: z.enum(['orchestrator', 'human', 'factory']),
  })
  .strict();

export const missionProductReviewSchema = z
  .object({
    problem: z.string().min(1).max(4000),
    desiredBehavior: z.array(z.string().min(1).max(500)).max(50),
    mockups: z.array(z.string().min(1).max(500)).max(50),
    visualArtifacts: z.array(z.string().min(1).max(500)).max(50).optional(),
  })
  .strict();

export const missionArchitectureComponentSchema = z
  .object({
    name: z.string().min(1).max(200),
    responsibility: z.string().min(1).max(2000),
    contracts: z.array(z.string().min(1).max(500)).max(50),
  })
  .strict();

export const missionArchitectureSchema = z
  .object({
    summary: z.string().min(1).max(4000),
    components: z.array(missionArchitectureComponentSchema).max(100),
    dataModels: z.array(z.string().min(1).max(500)).max(100),
    constraints: z.array(z.string().min(1).max(500)).max(100),
  })
  .strict();

export const missionProgramModuleSchema = z
  .object({
    name: z.string().min(1).max(200),
    path: z.string().min(1).max(500),
    responsibility: z.string().min(1).max(2000),
    publicApi: z.array(z.string().min(1).max(500)).max(50),
  })
  .strict();

export const missionProgramDesignSchema = z
  .object({
    modules: z.array(missionProgramModuleSchema).max(100),
    callGraph: z.array(z.string().min(1).max(1000)).max(200),
  })
  .strict();

export const missionVerticalSliceSchema = z
  .object({
    name: z.string().min(1).max(200),
    order: z.number().int().min(0),
    featureIds: z.array(z.string().regex(MISSION_FEATURE_ID_RE)).min(1),
    checks: z.array(z.string().min(1).max(500)),
  })
  .strict();

export const missionFeaturePlanSchema = z
  .object({
    id: z.string().regex(MISSION_FEATURE_ID_RE),
    title: z.string().min(1).max(200),
    description: z.string().min(1).max(8000),
    order: z.number().int().min(0),
    dependsOn: z.array(z.string().regex(MISSION_FEATURE_ID_RE)).default([]),
    acceptanceCheckIds: z.array(z.string().min(1).max(120)).min(1),
    workItemType: z.enum(WORK_ITEM_TYPES).optional(),
    riskTier: z.enum(RISK_TIERS).optional(),
    verticalSlice: z.string().min(1).max(2000).optional(),
    kind: z.enum(['slice', 'enabler']).optional(),
  })
  .strict();

export const missionMilestonePlanSchema = z
  .object({
    id: z.string().regex(MISSION_MILESTONE_ID_RE),
    title: z.string().min(1).max(200),
    description: z.string().min(1).max(8000),
    order: z.number().int().min(0),
    features: z.array(missionFeaturePlanSchema).min(1),
  })
  .strict();

/**
 * Optional experiment/rollout record (change `add-review-capacity-and-compounding`; extended
 * by `add-experiment-outcomes-and-cleanup`). Strict and bounded; old plans stay valid.
 */
const experimentVariantSchema = z
  .object({
    key: z.string().min(1).max(80).regex(/^[A-Za-z0-9][A-Za-z0-9_.:|-]{0,79}$/),
    weight: z.number().min(0).max(100),
  })
  .strict();

export const missionExperimentSchema = z
  .object({
    flag: z.string().min(1).max(200),
    successMetric: z.string().min(1).max(500),
    guardrail: z.string().min(1).max(500).optional(),
    cleanupAfterDays: z.number().int().min(0).max(365).optional(),
    variants: z.array(experimentVariantSchema).min(2).max(10).optional(),
    unitAttribute: z.string().min(1).max(80).optional(),
    minSample: z.number().int().min(1).max(1_000_000).optional(),
    guardrailMetric: z.string().min(1).max(120).optional(),
    guardrailMax: z.number().optional(),
    guardrailMin: z.number().optional(),
  })
  .strict();

export const missionPlanSchema = z
  .object({
    version: z.literal('v1alpha1'),
    missionId: z.string().regex(MISSION_ID_RE),
    factory: z.string().min(1),
    definitionCommit: z.string().min(7),
    title: z.string().min(1).max(200),
    goal: z.string().min(1).max(20_000),
    createdAt: z.string().min(1),
    validationContract: missionValidationContractSchema,
    milestones: z.array(missionMilestonePlanSchema).min(1),
    risks: z.array(z.string()).default([]),
    assumptions: z.array(z.string()).default([]),
    riskTier: z.enum(RISK_TIERS).default('low'),
    riskReasons: z.array(z.string()).default([]),
    productReview: missionProductReviewSchema.optional(),
    architecture: missionArchitectureSchema.optional(),
    programDesign: missionProgramDesignSchema.optional(),
    verticalSlices: z.array(missionVerticalSliceSchema).optional(),
    /** Optional plan depth metadata; old plans stay valid without it. */
    planDepth: z.enum(PLAN_DEPTHS).optional(),
    expectedPain: z.enum(EXPECTED_PAIN_LEVELS).optional(),
    leverage: z.string().min(1).max(2000).optional(),
    experiment: missionExperimentSchema.optional(),
  })
  .strict();

export const createMissionBodySchema = z
  .object({
    title: z.string().min(1).max(200),
    goal: z.string().min(1).max(20_000),
    budget: missionBudgetSchema.optional(),
    /** When false the planner may be skipped and a supplied plan is used. */
    plan: missionPlanSchema.optional(),
  })
  .strict();

export const missionPlanDecisionBodySchema = z
  .object({
    decision: z.enum(['approve', 'reject', 'request_changes']),
    actor: z.string().min(1).max(120),
    reason: z.string().max(2000).optional(),
    feedback: z.string().max(8000).optional(),
  })
  .strict();

export const missionControlBodySchema = z
  .object({
    actor: z.string().min(1).max(120),
    reason: z.string().max(2000).optional(),
  })
  .strict();

export const missionRetryFeatureBodySchema = z
  .object({
    actor: z.string().min(1).max(120),
    reason: z.string().max(2000).optional(),
  })
  .strict();

export const missionStatusSchema = z.enum(MISSION_STATUSES);
