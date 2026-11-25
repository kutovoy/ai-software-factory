/**
 * Experiment summary lines shared by the stage prompt and the pull-request body
 * (change `add-growthbook-experiments`). Pure and workflow-safe so both the workflow
 * sandbox and a unit test can import them.
 */

/** `true` / `false` / `unknown` — never a fabricated value. */
export function experimentValueLabel(value: boolean | null | undefined): string {
  if (value === true) return 'true';
  if (value === false) return 'false';
  return 'unknown';
}

export interface ExperimentPrBodyArgs {
  flag: string | null;
  value: boolean | null;
  provider: string | null;
  environment: string | null;
}

/** `Experiment: <flag> = <value> (<provider>, <environment>)` or `Experiment: none`. */
export function experimentPrBodyLine(args: ExperimentPrBodyArgs): string {
  if (!args.flag) return 'Experiment: none';
  return (
    `Experiment: ${args.flag} = ${experimentValueLabel(args.value)} ` +
    `(${args.provider ?? 'growthbook'}, ${args.environment ?? 'production'})`
  );
}

export interface ExperimentPromptArgs {
  flag: string;
  value?: boolean | null;
  provider?: string | null;
}

/** One bounded prompt line so the agent knows which rollout control gates the change. */
export function experimentPromptLine(args: ExperimentPromptArgs): string {
  const provider = args.provider ? ` (${args.provider})` : '';
  return `Experiment: ${args.flag.slice(0, 200)} = ${experimentValueLabel(args.value)}${provider}`;
}
