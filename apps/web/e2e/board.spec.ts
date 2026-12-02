import { createHmac } from 'node:crypto';
import { expect, test } from '@playwright/test';
import {
  cleanupWorkItems,
  factoryApi,
  factoryId,
  factoryPage,
  trackWorkItem,
} from './helpers';

const FACTORY = 'example';
const BOARD_SECRET = process.env.BOARD_WEBHOOK_SECRET ?? 'board-webhook-dev-secret';

/**
 * Vercel Board integration (change `add-vercel-board-integration`).
 *
 * The compose stack has no real board, so the settings flow and the signed watcher ingress
 * are exercised offline. The worker projection is disabled in these tests (`projectUpdates`
 * off) so nothing tries to reach a fake board URL.
 */

test.describe('Vercel Board integration', () => {
  test.afterEach(async ({ request }) => {
    const id = await factoryId(request, FACTORY);
    await request
      .post(`/api/v1/factories/${encodeURIComponent(id)}/integrations/board`, {
        data: {
          boardUrl: 'https://board.example.com/api/board',
          channel: 'factory',
          secretRef: 'BOARD_OIDC_TOKEN',
          webhookSecretRef: 'BOARD_WEBHOOK_SECRET',
          labels: ['factory-ready'],
          autoCreate: true,
          projectUpdates: false,
          gateReplies: true,
          taskLeases: false,
          enabled: false,
        },
      })
      .catch(() => undefined);
    await cleanupWorkItems(request);
  });

  test('settings shows the Board connection form and watcher URL', async ({ page, request }) => {
    await page.goto(await factoryPage(page.request, FACTORY, 'settings'));
    const card = page.getByTestId('settings-board-integration');
    await expect(card).toBeVisible();
    await expect(page.getByTestId('board-integration-form')).toBeVisible();
    await expect(page.getByTestId('board-events-url')).toContainText(
      '/api/v1/factories/',
    );
    await expect(page.getByTestId('board-events-url')).toContainText('/integrations/board/events');
    // A thread may already exist from an earlier run; the card must show either the empty
    // state or the threads table, never neither.
    const empty = page.getByTestId('settings-board-threads-empty');
    const table = page.getByTestId('settings-board-threads-table');
    await expect(empty.or(table)).toBeVisible();
  });

  test('settings saves a disabled Board connection by secret reference', async ({ page, request }) => {
    await page.goto(await factoryPage(page.request, FACTORY, 'settings'));
    await expect(page.getByTestId('board-integration-form')).toBeVisible();

    await page.getByTestId('board-url-input').fill('https://board.example.com/api/board');
    await page.getByTestId('board-channel-input').fill('factory');
    await page.getByTestId('board-secret-ref-input').fill('BOARD_OIDC_TOKEN');
    await page.getByTestId('board-webhook-secret-ref-input').fill('BOARD_WEBHOOK_SECRET');
    await page.getByTestId('board-labels-input').fill('factory-ready');
    if (await page.getByTestId('board-enabled-input').isChecked()) {
      await page.getByTestId('board-enabled-input').uncheck();
    }
    await page.getByTestId('board-save').click();
    await expect(page.getByTestId('board-form-notice')).toContainText('saved');

    await page.reload();
    await expect(page.getByTestId('settings-board-status')).toContainText('disabled');
    await expect(page.getByTestId('settings-board-url')).toContainText(
      'https://board.example.com/api/board',
    );
    await expect(page.getByTestId('settings-board-channel')).toContainText('factory');
    await expect(page.getByTestId('settings-board-secret-ref')).toContainText('BOARD_OIDC_TOKEN');
    await expect(page.getByTestId('settings-board-labels')).toContainText('factory-ready');

    // The projection never carries a token value.
    const response = await request.get(await factoryApi(request, FACTORY, 'integrations/board'));
    expect(response.ok()).toBeTruthy();
    const body = (await response.json()) as { secretRef: string; enabled: boolean };
    expect(body.secretRef).toBe('BOARD_OIDC_TOKEN');
    expect(body.enabled).toBe(false);
  });

  test('a signed watcher event creates exactly one work item', async ({ request }) => {
    const id = await factoryId(request, FACTORY);

    // Enable intake but keep projection off: no real board is reachable in compose.
    const configured = await request.post(
      `/api/v1/factories/${encodeURIComponent(id)}/integrations/board`,
      {
        data: {
          boardUrl: 'https://board.example.com/api/board',
          channel: 'factory',
          secretRef: 'BOARD_OIDC_TOKEN',
          webhookSecretRef: 'BOARD_WEBHOOK_SECRET',
          labels: ['factory-ready'],
          autoCreate: true,
          projectUpdates: false,
          gateReplies: true,
          taskLeases: false,
          enabled: true,
        },
      },
    );
    expect(configured.ok()).toBeTruthy();

    // A unique message id/cursor per run: the delivery log is durable, so a fixed fixture
    // would be deduped on the second run.
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const event = {
      cursor: `e2e-${unique}`,
      type: 'message.posted',
      payload: {
        channel: 'factory',
        text: 'Fix the retry loop',
        re: null,
        labels: { 'factory-ready': 'true' },
      },
      message: {
        id: `e2e-board-message-${unique}`,
        re: null,
        text: 'Fix the retry loop',
        channel: 'factory',
        labels: { 'factory-ready': 'true' },
        by: 'vercel:user:u_ada',
      },
      actor: { id: 'vercel:user:u_ada', kind: 'person' },
    };
    const body = JSON.stringify(event);
    const signature = `sha256=${createHmac('sha256', BOARD_SECRET).update(body).digest('hex')}`;

    const response = await request.post(
      `/api/v1/factories/${encodeURIComponent(id)}/integrations/board/events`,
      {
        data: body,
        headers: {
          'content-type': 'application/json',
          'x-factory-signature': signature,
        },
      },
    );
    expect(response.status()).toBe(202);
    const result = (await response.json()) as { status: string; workItemId?: string };
    expect(result.status).toBe('accepted');
    expect(result.workItemId).toMatch(/^wi_/);
    trackWorkItem(id, result.workItemId);

    // A redelivery is acknowledged and ignored, not a second item.
    const duplicate = await request.post(
      `/api/v1/factories/${encodeURIComponent(id)}/integrations/board/events`,
      {
        data: body,
        headers: {
          'content-type': 'application/json',
          'x-factory-signature': signature,
        },
      },
    );
    expect(duplicate.status()).toBe(200);
    expect((await duplicate.json()).reason).toBe('duplicate_delivery');

    // An unsigned delivery is refused before any work is created.
    const unsigned = await request.post(
      `/api/v1/factories/${encodeURIComponent(id)}/integrations/board/events`,
      { data: body, headers: { 'content-type': 'application/json' } },
    );
    expect(unsigned.status()).toBe(401);
  });
});
