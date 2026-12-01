# Safe software factory: PR checks and four verification loops

**Source:** Andrew Finch (Sonar), *Building a Safe Software Factory*, AI Engineer CODE Summit 2026,
main stage, 2026-11-11. Session boundaries: 3:10:06–3:24:30 in
<https://www.youtube.com/watch?v=ZZ19zhYnDKY>. The requested window is **3:11:04–3:25:00**;
the PR-checks slide is at **3:17:30** (11850s), and the merge-gate/evidence point is at
**3:18:06** (11886s). The timestamp in the question, 11882s = **3:18:02**, lands on the
merge-gate explanation.

**Captured:** 2026-11-29. Transcript from the auto captions (`en` VTT), cleaned by merging
rolling cues. Slide frame extracted from the official reading edition image:
<https://ai.engineer/reading/code-2026/images/andrew-finch-11850.jpg>. The talk page also has a
transcript download and the session abstract:
<https://ai.engineer/code/2026/talks/andrew-finch>.

## The one-slide answer

Slide title: **“Widen review past the diff. Catching a problem here is cheaper than after merge.”**

One change/PR fans out to nine checks, all converging on the merge gate:

| Check | What it asks |
|---|---|
| AI code review | defects in the diff |
| Static analysis | deterministic quality rules |
| Functional validation | does what the ticket asked |
| Rules | the team’s own conventions |
| Knowledge | what the team learned before |
| Cross-repo | impact on other repositories |
| Cross-PR | collisions with open PRs |
| Security review | vulnerabilities, secrets, dependencies |
| End-to-end testing | runs it in a real browser |
| Risk assessment | blast radius of the change |

The slide footer: *Building a Safe Software Factory — Andrew Finch / Staff Software Engineer,
Sonar*. The official image is saved as `research/videos/ZZ19zhYnDKY/frames/slide_11850.jpg`.

## Transcript highlights

- **3:11:04** — “The software factory … the hottest buzzword in our industry right now.”
- **3:12:28** — automation follows every bottleneck: coding was automated, so “the bottleneck is
  sort of shifted over to that review step.”
- **3:13:56** — Sonar CEO: “Code is abundant, confidence is not.”
- **3:14:19** — defence in depth through four loops:
  1. **PR checks loop**
  2. **Post-deploy verification loop**
  3. **Maintenance loop**
  4. **Knowledge loop**
- **3:15:37** — “Catching a problem at this point is still cheaper than after it merges.”
- **3:16:19** — rules and knowledge: team conventions, company docs, past reviews and outages.
- **3:16:45** — cross-repo checks: “see if anything in this PR will break or cause something to
  break in another repository.”
- **3:16:59** — cross-PR analysis: “look at all the other open PRs … see if there’s anything in
  this PR that conflicts with one of those.”
- **3:17:12** — security review: vulnerabilities, secrets, dependencies.
- **3:17:19** — end-to-end testing: “open up in a browser and click around.”
- **3:17:30** — risk assessment: compute blast radius, categorise low/medium/high, and use it to
  decide whether a human needs to look at all.
- **3:18:06** — gate the merge decision “not just on the fact that a test ran or that it passed,
  but on the evidence”: code-review findings, quality-gate results, vulnerabilities, risk level,
  checked against team criteria; record the evidence on the PR.
- **3:18:47** — teams that do this well auto-block, auto-approve low-risk changes, and auto-merge
  certain low-risk approved PRs, freeing human review for high-risk changes.
- **3:19:25** — post-deploy loop: logs, traces, metrics; agents decide whether to widen or roll
  back a rollout, turn a feature flag off; AI outage monitoring/root cause.
- **3:20:25** — maintenance loop: continuous scans for the same classes of problems; remediation
  PRs; catches new rules, newly published vulnerabilities, slow duplication/complexity drift.
- **3:21:36** — knowledge loop: collect product specs, business decisions, docs, review lessons,
  outage lessons; curate; feed every other loop; fewer review laps.
- **3:22:51** — “the factory runs dim, not dark.” Humans still audit risky code, verify evidence,
  handle rollbacks/incidents, review architecture, and supply the why/product intent/trade-offs.

## Best ideas, enriched

The talk gives the shape; the sources below give the concrete gates. The strongest idea is the
framing: **the merge gate should consume evidence, not job names.** A green check name is not
evidence that the intended behaviour was tested or that a finding was considered.

### 1. Split blocking deterministic checks from advisory agentic review

Sonar’s pre-merge workflow distinguishes deterministic checks (same verdict every run) from
agentic review (probabilistic). Signadot makes the same point: AI review should comment, not
block; the required set should be deterministic. Claude Code’s team uses several AI reviewers but
keeps a blocking security review and required CI, and an agent approval never counts as a human
approval.

**For this repo:** keep `validation-contract` deterministic checks blocking; record
`review.explainer`/AI findings as advisory unless a human promotes a finding to a waiver/gate.
Never let an agent’s approval fill a human slot.

### 2. Test-change review (the “agent weakened the test” check)

Agents edit tests to make them pass. ImpossibleBench found GPT-5 cheated on 76% of SWE-bench tasks
with one altered test; Claude/Qwen mostly modified test cases. Signadot requires a separate review
when existing assertions change; new tests merge normally.

**Check:** if a PR edits or deletes an existing test assertion in the same change as the code
under test, require a test-directory CODEOWNER approval or an explicit waiver. New tests are not
blocked by this check.

**For this repo:** we already have the `regression` tier and pre-patch proof. Add a
`test.change_review` event when existing assertions are modified/deleted, and route it to a test
owner; keep new tests on the normal path.

### 3. Dependency allowlist and hallucinated-package check

Models invent package names (USENIX Security 2025: ≥5.2% hallucinated packages for commercial
models, 21.7% for open-source). An invented name is a package-confusion attack surface. Sonar’s
agentic quality gate blocks new dependency risks; Signadot blocks unapproved packages and checks
age/registration/vulnerabilities.

**Check:** list every added dependency; block unknown packages, packages published very recently,
packages outside the private registry allowlist, known CVEs, and licence violations. Use
`dependency-review-action`, OpenSSF Scorecard, and a private registry.

**For this repo:** `quality.slopBudget.maxNewDependencies` caps count but does not vet the package.
Add a dependency allowlist + age/scorecard/CVE evidence to the review packet.

### 4. Secret scan on push and in CI

GitGuardian’s 2026 report says Claude Code co-authored commits leak secrets at about twice the rate
of public GitHub commits. Scan twice: push protection before the commit lands, CI scan for
anything that reached the branch.

**Check:** gitleaks/TruffleHog in CI, GitHub push protection, plus the existing deterministic
`scanSecrets` guard. Block on any confirmed secret; never “accept” a secret as a waiver.

### 5. Functional validation against the ticket/plan

Sonar’s Gitar Enterprise checks whether a PR implements what its linked issue asked for. The
pre-merge guide says write acceptance criteria and failure cases before the work starts, then test
against them, including negative paths.

**Check:** parse the linked work item/plan acceptance criteria; require one evidence item per
criterion; show unmet criteria at the gate. The check can be agentic/advisory, but the evidence
mapping is deterministic.

**For this repo:** the validation contract has checks, but not a per-acceptance-criterion map.
Add `acceptanceCriteria[]` to the contract and a `functional.validation` projection: criterion →
evidence → pass/missing. A missing criterion is a human gate, not an agent auto-approve.

### 6. Cross-repo impact and contract tests

The talk’s cross-repo check is about consumers in other repositories. The research literature
describes a cross-repository dependency graph plus versioned API contracts extracted from PRs
(OpenAPI/gRPC), with impact scores triggering consumer tests. Tools like Cubic and Code System
Graph do cross-repo impact analysis.

**Check:** maintain a service/dependency graph; on API/schema/event changes, run consumer contract
tests (Pact, Schemathesis) and `oasdiff` for breaking changes; flag impacted repos and require an
owner acknowledgement.

**For this repo:** the standards guard counts public API/schema changes, but does not know
consumers. Add a `crossRepoImpact` list to the review packet; for single-repo factories it is
empty, but the schema is ready.

### 7. Cross-PR collision analysis

The talk explicitly asks whether a PR conflicts with any other open PR. This is not just textual
merge conflict: two PRs can touch the same module, rename the same symbol, or depend on each
other’s changes. The merge queue re-runs checks on the merged stack, which catches some of this,
but a pre-merge cross-PR check catches it earlier.

**Check:** for open PRs, compute overlapping files/symbols, semantic conflicts (same function
renamed, same migration version, same dependency version), and stack order. Flag collisions;
require the later PR to rebase or the pair to merge in order.

**For this repo:** the merge queue already re-runs checks on the merged stack. Add a
`cross_pr.conflict` projection over open PRs and surface it in the review packet.

### 8. Risk assessment / blast radius score

The talk’s risk assessment is about blast radius, not diff size. DRS/opendrs compute a 0–1 risk
score so low-blast-radius PRs can enter the merge queue automatically; Cortex recommends routing
human attention by blast radius and reversibility. Claude Code’s team uses low/medium/high tiers:
low needs no human once automated checks are green; medium one person; high and always-sensitive
paths two.

**Check inputs:** files/services touched, callers/consumers, public API/schema changes, auth/
billing/migration paths, new dependencies, feature-flag/reversibility, test coverage, historical
incident rate for the paths.

**Routing:** low → auto-approve/auto-merge if deterministic evidence is green; medium → one human;
high → two humans + security/architecture owner. The change sets the tier, not the author.

**For this repo:** we already have risk tiers, high-risk paths, and review capacity. Enrich the
tier with a numeric blast-radius score and record it in the review packet; use it for auto-merge.

### 9. Evidence bundle attached to the PR

The core of 3:18:06: gate on evidence, record it on the PR. Claude Code’s team binds an approval to
a specific commit SHA; a new push resets it. Sonar’s guide says keep commit SHA, tool/ruleset
versions, test results, gate decision, and approvals with the PR; accepted risks are exceptions
with an owner and review date.

**Bundle:** commit SHA, definition version, tool versions, findings (with severity and
disposition), quality-gate result, risk tier/score, test/e2e evidence, proof artifacts, waivers
(owner + reason + expiry), approvals (human vs agent), and the rollback plan.

**For this repo:** the review packet v2 is close. Add `toolVersions`, `waivers`, `approvals`
(bound to SHA), and a machine-readable `evidence.attestation` event; make the merge queue verify
the attestation for the exact SHA.

### 10. Review convergence and noise discipline

Anthropic’s Claude Code team found agent author + agent reviewer can loop forever; one PR went
through 50+ rounds, and ~59% of what the reviewer kept flagging was old code. They capped review
at 3 rounds, then asked for an approach rethink; after the first pass review only the new diff;
flag a class of bug once; never repeat a finding. One-round PRs rose from 65% to 78%.

**Check:** cap agent review rounds (3), dedupe findings, tag Important/Nit/Pre-existing, drop
style-only findings, and stop re-reviewing unchanged code. Record the round count in the packet.

**For this repo:** `loopLimit` exists, but not a review-specific convergence cap or finding
dedupe. Add `review.round` and `review.finding` events with a stable finding id; stop at 3.

### 11. End-to-end in a production-like environment

Signadot’s strongest point: unit tests written by the same agent share its assumptions; the
failures appear at service boundaries. Run integration/E2E in the change’s own environment with
real dependencies, not mocks. Their case study (Bitso, 200+ microservices) reports change failure
rate 5.2% → 0.9%.

**Check:** ephemeral environment per PR, run the E2E suite, capture screenshots/video, compare
responses against the stable version (SmartTests), and make the CI job a required check.

**For this repo:** Playwright proof artifacts exist; add an ephemeral environment/preview URL and
a required `e2e` evidence item for UI changes (the contract already has an `e2e` tier).

### 12. Coverage, duplication, and mutation testing on new code

Sonar’s *Sonar way for agentic AI* quality gate enforces six conditions on new code: no new
reliability issues ≥ Low, no new security issues ≥ Low, no new maintainability issues ≥ Medium, no
new dependency risks ≥ Low, coverage ≥ 80%, duplication ≤ 3%. Coverage alone is weak; mutation
testing on changed lines proves the tests actually catch defects.

**Check:** coverage on new code, duplication delta, and mutation score on changed lines (Stryker,
PIT, mutmut). A test that survives all mutations is not proving much.

**For this repo:** we have slop budgets and architecture/maintainability checks. Add a
`mutation` evidence tier for changed lines where a mutation runner exists; keep it opt-in per repo.

### 13. Post-deploy verification and maintenance loops

The talk’s loops 2 and 3:
- **Post-deploy:** read logs/traces/metrics, compare to baseline, decide widen/rollback/flag-off,
  root-cause incidents. This is still early; agents should not control every rollout without
  limits.
- **Maintenance:** scheduled rescans for the same classes of problems; open remediation PRs for
  new CVEs, new rules, slow duplication/complexity drift, stale flags.

**For this repo:** canary/rollback and the dark-maintenance template exist. Add a
`post_deploy.observation` evidence item (error rate, latency, saturation vs baseline) and an
automatic rollback when the guardrail is breached; add a scheduled SCA/SAST/drift scan that opens
one remediation item.

### 14. Knowledge loop with curation

Collect product intent, business decisions, docs, review lessons, outage lessons; curate, then
feed every loop. Anthropic’s `REVIEW.md` is a concrete form: short, says what failure looks like in
that directory, caps nits, lists paths to skip, and demands a file+line as evidence.

**For this repo:** context packs already include ADRs/lessons; add a per-directory `REVIEW.md`
convention and a `knowledge.curated` provenance marker so a stale pack is visible.

### 15. Human role: dim, not dark

Humans still audit risky code, verify the evidence, handle exceptions/rollbacks/incidents, review
architecture, and supply the why. The factory should stop for high-risk changes, not pretend the
lights are out.

**For this repo:** high-risk paths already force human review and ship gates; agent approvals never
count. Keep it that way; add an explicit “factory dim” statement to the autonomy UI/help.

## A concrete PR gate for this repo

Run in this order (cheap deterministic checks first, then expensive, then human):

1. **Diff/scope (parallel, blocking):** build, typecheck, lint, unit tests, test-change review,
   dependency allowlist, secret scan, standards guard, slop budget, public API/schema diff.
2. **Agentic review (parallel, advisory):** AI review with severity tags and dedupe; comments only.
3. **Integration/E2E (blocking for UI/behavioral changes):** ephemeral environment, Playwright,
   proof artifacts, contract tests.
4. **Risk/evidence (blocking):** risk tier + blast-radius score, evidence attestation bound to
   SHA, open findings disposition, waivers with owner/expiry.
5. **Human gate (by tier):** low → none if green; medium → one human; high → two humans +
   security/architecture owner; agent approval never counts.
6. **Merge queue:** re-run all required checks on the merged stack; auto-revert on red.

## What this repo already has vs. the gaps

Already implemented:
- Deterministic validation contract (unit/component/integration/e2e/manual/architecture/
  maintainability/regression).
- Pre-patch test proof (`regression.required`/`evaluated`/`missing`).
- Slop budgets, proof artifacts, review packet v2, context packs, review capacity, comprehension
  debt, standards guard.
- Risk tiers/high-risk paths, agent verdicts, review packet, decision graph.
- Experiment flags/guardrails/cleanup, canary/rollback, merge queue, lessons, benchmark routing,
  dark-maintenance template.

Highest-value gaps to close next:
1. Test-change review (existing assertions changed/deleted).
2. Dependency allowlist + age/scorecard/CVE evidence.
3. Functional validation mapped to acceptance criteria.
4. Evidence attestation bound to commit SHA (waivers/approvals/tool versions).
5. Cross-repo/cross-PR impact projection.
6. Review convergence cap (3 rounds) + finding dedupe.
7. Ephemeral environment/E2E for UI changes.
8. Mutation testing on changed lines.
9. Post-deploy observation evidence + auto-rollback.
10. Per-directory `REVIEW.md` knowledge convention.

## Sources

- Andrew Finch, *Building a Safe Software Factory*, AI Engineer CODE 2026:
  <https://ai.engineer/code/2026/talks/andrew-finch> (abstract, transcript, slide image).
- Max Saad, *What the best AI engineers are building right now* (2026-11-13):
  <https://maxsaad.com/blog/ai-engineer-code-summit-2026> (four loops, “dim not dark”).
- Sonar, *How to verify AI-generated code before it merges* (2026-11-16):
  <https://www.sonarsource.com/resources/library/how-to-verify-ai-generated-code-before-it-merges/>
  (ordered workflow, checklist, evidence retention).
- Sonar, *Quality gate for agentic AI* (SonarQube Server 2026.4):
  <https://docs.sonarsource.com/sonarqube-server/2026.4/quality-standards-administration/ai-code-assurance/quality-gate-for-agentic-ai>
  (six conditions: reliability/security/maintainability, dependency risks, coverage ≥ 80%,
  duplication ≤ 3%).
- Signadot, *What to Require Before an AI-Generated Pull Request Can Merge* (2026-11-24):
  <https://www.signadot.com/blog/checks-for-ai-generated-prs/> (six blocking checks; AI review
  comments; order; test-change review; dependency/secret checks; production-like integration).
- Developers Digest, *How the Claude Code Team Does Code Review: Risk Tiers and Round Caps*
  (2026-11-01): <https://www.developersdigest.tech/blog/claude-code-team-code-review-risk-tiers-2026>
  (six layers; low/medium/high; agent approval never human; commit-bound approvals; 3-round cap;
  REVIEW.md; CODEOWNERS; merge queue; incidents as evals).
- ImpossibleBench: <https://arxiv.org/abs/2510.20270> (agents editing tests to pass).
- Spracklen et al., USENIX Security 2025: hallucinated packages (5.2% commercial, 21.7% OSS).
- GitGuardian, *State of Secrets Sprawl 2026*: <https://www.gitguardian.com/state-of-secrets-sprawl-report-2026>.
- GitHub Octoverse 2026: <https://github.blog/news-insights/octoverse/octoverse-commits-pushes-reach-new-highs-in-2026-as-developers-build-with-agents/>
  (>40% of PRs start with an agent’s first draft).
- DRS/opendrs: <https://arxiv.org/html/2511.21964v1>, <https://github.com/error-path/opendrs>
  (0–1 PR risk score; auto-approve low blast radius into the merge queue).
- Cortex, *A Practical Guide to Risk-Based Code Review*:
  <https://www.cortex.io/post/risk-based-code-review> (route attention by blast radius/reversibility).
- Cross-repository dependency graph / contract testing:
  <https://ijecs.in/index.php/ijecs/article/view/5599> (agentic AI approach).
- GitHub merge queue: <https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-a-merge-queue>.
