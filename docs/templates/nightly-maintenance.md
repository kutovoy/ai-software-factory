---
agent: foreman
displayName: Nightly anti-pattern maintenance
enabled: false
triggers:
  - provider: schedule
    schedule: 0 3 * * *
---

Opt-in safe dark maintenance (change `add-compounding-and-dark-maintenance`).

Pick exactly one small lint or anti-pattern issue in this repository and fix it. Stay within
the low-risk `quality.slopBudget` (no new dependencies, no public API or schema changes, no
auth/billing/migration paths). Open one pull request; do not merge it. If the change would
exceed the budget or touch a high-risk path, stop and open a human gate instead. The merge
queue runs the checks and reverts on red.
