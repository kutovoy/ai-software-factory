import { describe, expect, test } from 'bun:test';
import type { IntegrationRecord } from '@factory/core';
import {
  boardIntegrationBodySchema,
  boardView,
  signBoardPayload,
  verifyBoardSignature,
} from '../src/board';
import { loadApiConfig } from '../src/config';

/**
 * Board integration API unit tests (change `add-vercel-board-integration`). Pure: no
 * Postgres, no Temporal, no network.
 */

const config = loadApiConfig({
  DATABASE_URL: 'postgres://factory:factory@localhost:5433/factory',
  FACTORY_ROOT: 'factories',
  WEBHOOK_PUBLIC_URL: 'https://factory.example.com',
});

const SECRET = 'board-webhook-unit-test';

function integration(overrides: Partial<IntegrationRecord> = {}): IntegrationRecord {
  return {
    id: 'board:example',
    factory: 'example',
    provider: 'board',
    secretRef: 'BOARD_OIDC_TOKEN',
    webhookSecretRef: 'BOARD_WEBHOOK_SECRET',
    repos: [],
    config: {
      boardUrl: 'https://board.example.com/api/board',
      channel: 'factory',
      labels: ['factory-ready'],
      autoCreate: true,
      projectUpdates: true,
      gateReplies: true,
      taskLeases: true,
      leaseTtlMs: 1_800_000,
      maxEventsPerMinute: 60,
      enabled: true,
    },
    dryRun: false,
    enabled: true,
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

describe('board signature', () => {
  test('a valid signature verifies and a mismatch fails', () => {
    const raw = '{"type":"message.posted"}';
    expect(verifyBoardSignature(raw, signBoardPayload(raw, SECRET), SECRET)).toBe(true);
    expect(verifyBoardSignature(raw, signBoardPayload(raw, 'other'), SECRET)).toBe(false);
  });

  test('missing, malformed and mutated bodies are rejected', () => {
    const raw = '{"type":"message.posted"}';
    expect(verifyBoardSignature(raw, null, SECRET)).toBe(false);
    expect(verifyBoardSignature(raw, '', SECRET)).toBe(false);
    expect(verifyBoardSignature(raw, 'sha1=deadbeef', SECRET)).toBe(false);
    expect(verifyBoardSignature(raw, `sha256=${'0'.repeat(64)}`, SECRET)).toBe(false);
    expect(verifyBoardSignature(`${raw} `, signBoardPayload(raw, SECRET), SECRET)).toBe(false);
    expect(verifyBoardSignature(raw, signBoardPayload(raw, SECRET), '')).toBe(false);
  });
});

describe('board view', () => {
  test('an unconfigured integration reports the events URL with the factory id', () => {
    const view = boardView(config, 'example', 'fac_01JABCDEFGHJKMNPQRSTVWXYZ0', null);
    expect(view.configured).toBe(false);
    expect(view.enabled).toBe(false);
    expect(view.eventsUrl).toBe(
      'https://factory.example.com/api/v1/factories/fac_01JABCDEFGHJKMNPQRSTVWXYZ0/integrations/board/events',
    );
    expect(view.secretRef).toBeNull();
  });

  test('a configured integration projects its config and secret presence', () => {
    process.env.BOARD_OIDC_TOKEN = 'token-value';
    process.env.BOARD_WEBHOOK_SECRET = 'secret-value';
    const view = boardView(config, 'example', 'fac_01JABCDEFGHJKMNPQRSTVWXYZ0', integration());
    expect(view.configured).toBe(true);
    expect(view.boardUrl).toBe('https://board.example.com/api/board');
    expect(view.channel).toBe('factory');
    expect(view.secretConfigured).toBe(true);
    expect(view.webhookSecretConfigured).toBe(true);
    expect(view.labels).toEqual(['factory-ready']);
    expect(view.taskLeases).toBe(true);
    delete process.env.BOARD_OIDC_TOKEN;
    delete process.env.BOARD_WEBHOOK_SECRET;
  });
});

describe('board integration body', () => {
  test('accepts a complete body and rejects an unknown key', () => {
    const body = boardIntegrationBodySchema.parse({
      boardUrl: 'https://board.example.com/api/board',
      channel: 'factory',
      secretRef: 'BOARD_OIDC_TOKEN',
      webhookSecretRef: 'BOARD_WEBHOOK_SECRET',
      labels: ['factory-ready'],
      enabled: true,
    });
    expect(body.boardUrl).toBe('https://board.example.com/api/board');
    expect(() =>
      boardIntegrationBodySchema.parse({
        boardUrl: 'https://board.example.com/api/board',
        channel: 'factory',
        secretRef: 'BOARD_OIDC_TOKEN',
        unknown: true,
      }),
    ).toThrow();
  });

  test('requires a URL and a channel', () => {
    expect(() =>
      boardIntegrationBodySchema.parse({ boardUrl: 'not-a-url', channel: 'factory', secretRef: 'X' }),
    ).toThrow();
    expect(() =>
      boardIntegrationBodySchema.parse({ boardUrl: 'https://b/api/board', channel: '', secretRef: 'X' }),
    ).toThrow();
  });
});
