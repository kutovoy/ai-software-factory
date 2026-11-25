import { expect, test } from '@playwright/test';
import { factoryPage } from './helpers';

/**
 * The Definition page is the deliberate improvement over the reference product: a
 * read-only projection of the git-backed definition with version metadata, resolved
 * gates and a semantic diff. The Gates page is the other promoted page — a fully
 * autonomous factory must be flagged with its benchmark-gate requirement.
 */
test('definition page states it is read-only and renders version, gates, tree and diff', async ({
  page,
}) => {
  await page.goto(await factoryPage(page.request, 'example', 'definition'));

  const banner = page.getByTestId('definition-readonly-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText(/edited in git/i);
  await expect(banner).toContainText(/read-only/i);

  // Version: commit, tag, content hash, dirty flag.
  const versionCard = page.getByTestId('definition-version');
  await expect(versionCard).toBeVisible();
  await expect(page.getByTestId('definition-version-commit')).toHaveText(/^[0-9a-f]{40}$/);
  await expect(page.getByTestId('definition-version-hash')).toHaveText(/^[0-9a-f]{64}$/);
  await expect(page.getByTestId('definition-version-tag')).toContainText(/factory-v\d+|untagged/);
  await expect(page.getByTestId('definition-version-dirty')).toContainText(/clean|dirty/);

  // Resolved gates: every stage has a gate and a resolution source.
  const gateRows = page.getByTestId('definition-gate-row');
  await expect(gateRows).toHaveCount(6);
  for (const row of await gateRows.all()) {
    await expect(row.getByTestId('definition-gate-value')).toContainText(/human|agent|policy:/);
    await expect(row.getByTestId('definition-gate-source')).toHaveText(/automation|factory|global/);
  }

  // Resource tree, grouped by kind.
  await expect(page.getByTestId('definition-resource-tree')).toBeVisible();
  const groups = page.getByTestId('definition-resource-group');
  expect(await groups.count()).toBeGreaterThan(1);
  const foreman = page.locator('[data-testid="definition-resource-row"][data-name="foreman"]');
  await expect(foreman).toBeVisible();
  await expect(foreman).toContainText('agents/foreman/agent.md');

  // Diff: from/to selector plus an honest state (no fabricated entries).
  const diff = page.getByTestId('definition-diff');
  await expect(diff).toBeVisible();
  await expect(page.getByTestId('definition-diff-from')).toBeVisible();
  await expect(page.getByTestId('definition-diff-to')).toBeVisible();
  await expect(page.getByTestId('definition-diff-range')).toContainText(/→/);
  await expect(
    page
      .getByTestId('definition-diff-single-version')
      .or(page.getByTestId('definition-diff-empty'))
      .or(page.getByTestId('definition-diff-changes'))
      .or(page.getByTestId('definition-diff-error')),
  ).toBeVisible();
});

test('definition diff can be driven by the from/to selector', async ({ page }) => {
  await page.goto(await factoryPage(page.request, 'example', 'definition'));
  await expect(page.getByTestId('definition-diff')).toBeVisible();

  const fromSelect = page.getByTestId('definition-diff-from');
  const toSelect = page.getByTestId('definition-diff-to');
  const commit = await fromSelect.locator('option').nth(1).getAttribute('value');
  expect(commit).toMatch(/^[0-9a-f]{40}$/);

  await fromSelect.selectOption(commit!);
  await toSelect.selectOption(commit!);
  await page.getByTestId('definition-diff-submit').click();

  await expect(page).toHaveURL(/from=[0-9a-f]{40}/);
  await expect(page).toHaveURL(/to=[0-9a-f]{40}/);
  await expect(page.getByTestId('definition-diff-range')).toBeVisible();
  // Comparing a version with itself is a semantic no-op, never an invented change.
  await expect(page.getByTestId('definition-diff-empty')).toBeVisible();
  await expect(page.getByTestId('definition-diff-changes')).toHaveCount(0);
  await expect(page.getByTestId('definition-diff-reset')).toBeVisible();
});

test('gates page flags a fully autonomous factory with the benchmark gate requirement', async ({
  page,
}) => {
  await page.goto(await factoryPage(page.request, 'example-lights-off', 'gates'));

  await expect(page.getByTestId('gates-readonly-banner')).toBeVisible();
  await expect(page.getByTestId('gates-table')).toBeVisible();

  const rows = page.getByTestId('gates-row');
  await expect(rows).toHaveCount(6);
  for (const row of await rows.all()) {
    await expect(row.getByTestId('gates-row-gate')).toContainText('agent');
    await expect(row.getByTestId('gates-row-source')).toHaveText(/automation|factory|global/);
  }

  await expect(page.getByTestId('gates-autonomy-warning')).toBeVisible();
  await expect(page.getByTestId('gates-autonomy-warning')).toContainText(/benchmark/i);
  await expect(page.getByTestId('gates-merge-policy')).toHaveText('auto_on_green');
  await expect(page.getByTestId('gates-autonomy-badge')).toContainText('lights off');

  // Automation overrides are shown separately and never silently replace the table.
  await expect(page.getByTestId('gates-automation-overrides')).toBeVisible();
});

test('gates page keeps a lights-on factory explicit about human touchpoints', async ({ page }) => {
  await page.goto(await factoryPage(page.request, 'example', 'gates'));

  await expect(page.getByTestId('gates-table')).toBeVisible();
  await expect(page.getByTestId('gates-autonomy-warning')).toHaveCount(0);
  const note = page.getByTestId('gates-autonomy-note');
  await expect(note).toBeVisible();
  await expect(note).toContainText(/of 6 stages wait for a human/);
  await expect(page.getByTestId('gates-autonomy-badge')).toContainText('lights on');

  // A human-gated factory does not require an attestation: the copy must say why, and
  // must never claim an attestation matches the version when the suite row says none.
  const status = page.getByTestId('gates-attestation-status');
  await expect(status).toContainText('human gates remain');
  await expect(status).not.toContainText('a passing, calibrated attestation matches this version');

  // Review capacity + comprehension (change `add-review-capacity-and-compounding`): the
  // cards must render from `GET /autonomy`. An honest empty or saturated state is acceptable
  // here; fabricated numbers are not, so assert on the badge's explicit data attribute.
  await expect(page.getByTestId('gates-review-capacity')).toBeVisible();
  const saturation = page.getByTestId('gates-review-capacity-badge');
  await expect(saturation).toBeVisible();
  await expect(saturation).toHaveAttribute('data-saturated', /^(true|false)$/);
  await expect(page.getByTestId('gates-review-capacity-open-gates')).toBeVisible();
  await expect(page.getByTestId('gates-review-capacity-unread-lines')).toBeVisible();
  await expect(page.getByTestId('gates-review-capacity-oldest-gate')).toBeVisible();

  await expect(page.getByTestId('gates-comprehension')).toBeVisible();
  await expect(page.getByTestId('gates-comprehension-unread-lines')).toBeVisible();
  await expect(page.getByTestId('gates-comprehension-items-without-review')).toBeVisible();
  await expect(page.getByTestId('gates-comprehension-modules-without-touch')).toBeVisible();
  await expect(page.getByTestId('gates-comprehension-coverage')).toContainText('%');
});

/**
 * `web-console` spec: "External toolkit menu". Forgejo and GrowthBook are grouped in the
 * left rail instead of a single forge link. GrowthBook cannot be served under a subpath, so
 * its entry opens the published front-end in a new tab rather than a proxied console route.
 */
test('the External toolkit group links to Forgejo and GrowthBook', async ({ page }) => {
  await page.goto(await factoryPage(page.request, 'example', 'definition'));

  const toolkit = page.getByTestId('nav-toolkit');
  await expect(toolkit).toBeVisible();
  await expect(toolkit).toHaveText('External toolkit');

  const forgejo = page.getByTestId('nav-forgejo');
  await expect(forgejo).toBeVisible();
  await expect(forgejo).toHaveAttribute('href', '/extras/forgejo/');
  await expect(forgejo).toHaveAttribute('target', '_blank');

  const growthbook = page.getByTestId('nav-growthbook');
  await expect(growthbook).toBeVisible();
  await expect(growthbook).toHaveAttribute('href', 'http://localhost:3100');
  await expect(growthbook).toHaveAttribute('target', '_blank');
});
