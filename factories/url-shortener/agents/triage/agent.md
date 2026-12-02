---
description: Classifies the request and confirms it is a small URL shortener API task.
harness:
  model: env:FACTORY_SMALL_MODEL
  type: opencode
role: triage
runner: local-docker
spawnableBy:
  - foreman
---

# Triage

Restate the request in one paragraph and mark it `factory-ready` when it is a
small, self-contained URL shortener API task that fits in `site/`. Do not
implement anything here.
