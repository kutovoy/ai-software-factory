-- Vercel Board integration (change `add-vercel-board-integration`).
--
-- The Board is the human/agent collaboration surface and an intake source. The factory
-- remains the source of truth for definitions and evidence:
--   * a Board message in a configured channel creates a work item (deduped by message id);
--   * the work item's thread carries stage/gate/PR/merge/experiment projections;
--   * a verified human reply decides a pending gate (the reply must carry the gate token);
--   * a Board task maps to a lease so two agents never claim the same work.
--
-- Credentials stay by reference: `integrations.secret_ref` names the OIDC bearer token and
-- `integrations.webhook_secret_ref` names the shared HMAC key. Values are resolved at run
-- time and never stored (ADR-023).

alter table integrations drop constraint if exists integrations_provider_check;
alter table integrations add constraint integrations_provider_check
  check (provider in ('github', 'gitlab', 'webhook', 'board'));

alter table work_items drop constraint if exists work_items_source_check;
alter table work_items add constraint work_items_source_check
  check (source in ('forge', 'slack', 'cron', 'manual', 'sentry', 'posthog', 'linear', 'jira', 'api', 'mission', 'board'));

create table if not exists board_threads (
  id                      text primary key,
  factory                 text not null,
  work_item_id            text not null,
  board_url               text not null,
  channel                 text not null,
  root_message_id         text not null,
  task_id                 text,
  -- A lease is an advisory claim held by one actor; expiry makes it recoverable.
  lease_actor             text,
  lease_expires_at        timestamptz,
  -- The newest work_item_events.id already projected into the thread. The projector is
  -- at-least-once: a duplicate post is harmless, a lost update is not.
  last_projected_event_id bigint not null default 0,
  status                  text not null default 'open'
                          check (status in ('open', 'closed', 'lost')),
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  unique (factory, board_url, root_message_id),
  unique (work_item_id)
);

create index if not exists board_threads_factory_idx
  on board_threads (factory, updated_at desc);
create index if not exists board_threads_projection_idx
  on board_threads (factory, last_projected_event_id);
