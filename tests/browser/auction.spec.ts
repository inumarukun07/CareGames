import { expect, test, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import type { Action } from '../../lib/actions';
import type { AdminSnapshot } from '../../lib/model';

const sizes = [[360, 800], [390, 844], [768, 1024], [1280, 720], [1366, 768], [1920, 1080], [2560, 1440]];

async function capture(page: Page, name: string, noVertical = false) {
  await page.evaluate(() => document.fonts.ready);
  const content = page.locator('.stage-content');
  if (await content.count()) await expect(content).toHaveCSS('opacity', '1');
  const overflow = await page.evaluate(() => ({
    horizontal: document.documentElement.scrollWidth - innerWidth,
    vertical: document.documentElement.scrollHeight - innerHeight,
  }));
  expect(overflow.horizontal, name + ' horizontal overflow').toBeLessThanOrEqual(1);
  if (noVertical) expect(overflow.vertical, name + ' vertical overflow').toBeLessThanOrEqual(1);
  await page.screenshot({ path: 'screenshots/redesign/' + name + '.png', animations: 'allow', fullPage: !noVertical });
}

async function confirm(page: Page, title: string) {
  await page.getByRole('button', { name: title, exact: true }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: title, exact: true }).click();
  await expect(dialog).toHaveCount(0);
}

test('runs the auction across an admin phone and an independent projector', async ({ browser, baseURL }) => {
  const phoneContext = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  const projectorContext = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  const phone = await phoneContext.newPage();
  const projector = await projectorContext.newPage();
  const pageErrors: string[] = [];
  for (const page of [phone, projector]) page.on('pageerror', error => pageErrors.push(error.message));
  const url = new URL(baseURL!);
  const read = async (): Promise<AdminSnapshot> => (await phoneContext.request.get(url + 'api/admin/state')).json();
  const snapshotRequest = (state: AdminSnapshot, action: Action) => ({
    sessionId: state.id, lotId: state.lot?.id ?? null, version: state.version, key: randomUUID(), action,
  });
  const send = (data: ReturnType<typeof snapshotRequest>, origin = url.origin) =>
    phoneContext.request.post(url + 'api/admin/action', { headers: { Origin: origin }, data });
  const api = async (action: Action) => {
    const response = await send(snapshotRequest(await read(), action));
    expect(response.ok(), await response.text()).toBe(true);
    return (await response.json()).state as AdminSnapshot;
  };

  await Promise.all([phone.goto(url + 'admin'), projector.goto(url.href)]);
  await expect(projector.getByRole('heading', { name: 'Auction Ready' })).toBeVisible();
  await expect(projector.locator('.hero-money')).toHaveText('$0');
  for (const [width, height] of sizes.slice(3)) {
    await projector.setViewportSize({ width, height });
    await capture(projector, 'auction-ready-' + width + 'x' + height, true);
  }
  await projector.setViewportSize({ width: 1920, height: 1080 });
  await projector.getByRole('button', { name: 'Enter fullscreen' }).click();
  await expect(projector.getByRole('button', { name: 'Enter fullscreen' })).toHaveCount(0);
  await projector.evaluate(() => document.exitFullscreen());
  await expect(projector.getByRole('button', { name: 'Enter fullscreen' })).toBeVisible();
  await expect(phone.getByRole('heading', { name: 'Admin sign in' })).toBeVisible();
  const unauthorized = await projectorContext.request.post(url + 'api/admin/action', { headers: { Origin: url.origin }, data: {} });
  expect(unauthorized.status()).toBe(401);
  await phone.getByLabel('Administrator PIN').fill('9999');
  await phone.getByRole('button', { name: 'Sign in' }).click();
  await expect(phone.locator('main').getByRole('alert')).toHaveText('Incorrect PIN.');
  await phone.getByLabel('Administrator PIN').fill('638291');
  await phone.getByRole('button', { name: 'Sign in' }).click();
  await expect(phone.getByRole('heading', { name: 'Set up the auction' })).toBeVisible();
  await expect(phone.getByText('Connected', { exact: true })).toBeVisible();
  const forbidden = await send(snapshotRequest(await read(), { type: 'reset' }), 'https://another.example');
  expect(forbidden.status()).toBe(403);
  for (const [width, height] of sizes.slice(0, 2)) {
    await phone.setViewportSize({ width, height });
    await capture(phone, 'setup-' + width + 'x' + height);
  }
  await phone.getByRole('button', { name: 'Add group' }).click();
  await expect(phone.getByLabel('Group 5 name')).toBeVisible();
  await phone.getByRole('button', { name: 'Remove group 5' }).click();
  await phone.getByRole('button', { name: 'Save setup' }).click();
  await expect(phone.getByText('Setup saved.')).toBeVisible();
  await confirm(phone, 'Start game');
  await expect(projector.getByTestId('ceremony')).toContainText('AUCTION');
  await expect(projector.getByTestId('ceremony')).toHaveCount(0);
  await expect(projector.getByRole('heading', { name: 'Opening bid' })).toBeVisible();
  await expect(projector.locator('.hero-money')).toHaveText('$2,500,000');
  await phone.getByRole('button', { name: 'Start auction' }).click();
  await expect(projector.getByText('Live bidding', { exact: false })).toBeVisible();
  await expect(projector.getByRole('heading', { name: 'Liontin Rose Titanic', exact: true })).toBeVisible();
  for (const [width, height] of sizes) {
    await projector.setViewportSize({ width, height });
    await capture(projector, 'live-' + width + 'x' + height, width >= 1280);
  }
  await projector.setViewportSize({ width: 1920, height: 1080 });
  const groupI = phone.locator('.bid-row').filter({ has: phone.getByRole('heading', { name: 'Group I', exact: true }) });
  const groupII = phone.locator('.bid-row').filter({ has: phone.getByRole('heading', { name: 'Group II', exact: true }) });
  await groupI.getByRole('button', { name: '+$10,000', exact: true }).click();
  await expect(groupI.getByLabel('Bid for Group I')).toHaveValue('2510000');
  await expect(groupI.getByText('Unsaved bid')).toBeVisible();
  await groupI.getByLabel('Bid for Group I').fill('2500000');
  await groupI.getByRole('button', { name: 'Update' }).click();
  await expect(projector.getByText('Group I is leading')).toBeVisible();
  await expect(projector.locator('.hero-money')).toHaveText('$2,500,000');
  await capture(projector, 'leading-1920x1080', true);
  await groupII.getByLabel('Bid for Group II').fill('2500000');
  await groupII.getByRole('button', { name: 'Update' }).click();
  await expect(projector.getByRole('heading', { name: 'Tied bid' })).toBeVisible();
  await expect(projector.getByRole('status').filter({ hasText: 'Tied: Group I, Group II' })).toBeVisible();
  await expect(projector.locator('.group-bid')).toHaveText(['$2,500,000', '$2,500,000', '$0', '$0']);
  await capture(projector, 'tied-1920x1080', true);
  await expect(phone.getByRole('button', { name: 'Close auction' })).toBeDisabled();
  await groupII.getByRole('button', { name: 'Clear bid' }).click();
  await expect(projector.getByText('Group I is leading')).toBeVisible();
  await groupII.getByLabel('Bid for Group II').fill('20000000');
  await expect(groupII.getByText('Bid exceeds the remaining balance.')).toBeVisible();
  await groupII.getByLabel('Bid for Group II').fill('3000000');
  for (const [width, height] of sizes.slice(0, 2)) {
    await phone.setViewportSize({ width, height });
    await capture(phone, 'admin-bidding-' + width + 'x' + height);
  }
  await groupII.getByRole('button', { name: 'Update' }).click();
  await expect(projector.getByText('Group II is leading')).toBeVisible();
  await phone.getByRole('button', { name: 'Display', exact: true }).click();
  await phone.getByRole('button', { name: 'Summary', exact: true }).click();
  await expect(projector.getByRole('heading', { name: 'Auction summary' })).toBeVisible();
  await expect(projector.getByRole('rowheader')).toHaveCount(4);
  await expect(projector.getByRole('columnheader', { name: 'Total market value' })).toBeVisible();
  await expect(projector.getByRole('cell', { name: '$25,000,000', exact: true })).toHaveCount(0);
  await phone.getByRole('button', { name: 'History', exact: true }).click();
  await expect(projector.getByRole('heading', { name: 'Purchase history' })).toBeVisible();
  await confirm(phone, 'Close auction');
  await expect(projector.getByTestId('ceremony')).toContainText('SOLD');
  await expect(projector.getByTestId('ceremony').getByText('Liontin Rose Titanic', { exact: true })).toBeVisible();
  await projector.waitForTimeout(1800);
  await capture(projector, 'sold-1920x1080', true);
  const hydrated = await projectorContext.newPage();
  await hydrated.goto(url.href);
  await expect(hydrated.getByRole('heading', { name: 'Winning bid' })).toBeVisible();
  await expect(hydrated.getByTestId('ceremony')).toHaveCount(0);
  await hydrated.close();
  await expect(projector.getByTestId('ceremony')).toHaveCount(0);
  const winner = projector.locator('.group-panel').filter({ has: projector.getByRole('heading', { name: 'Group II', exact: true }) });
  await expect(winner.locator('.balance')).toHaveText('$7,000,000');
  await capture(projector, 'settled-1920x1080', true);
  await phone.getByRole('button', { name: 'Display', exact: true }).click();
  await phone.getByRole('button', { name: 'Summary', exact: true }).click();
  await expect(projector.getByRole('heading', { name: 'Auction summary' })).toBeVisible();
  const interim = projector.getByRole('table', { name: 'Group results ranked by total market value' });
  const interimLeader = interim.getByRole('row', { name: /^Group II / });
  await expect(interim.getByRole('rowheader').first()).toHaveText('Group II');
  await expect(interimLeader.getByRole('cell', { name: '$3,000,000', exact: true })).toBeVisible();
  await expect(interimLeader.getByRole('cell', { name: '$25,000,000', exact: true })).toBeVisible();
  await expect(projector.getByText('Leading so far · Group II', { exact: true })).toBeVisible();
  await phone.getByRole('button', { name: 'History', exact: true }).click();
  await expect(projector.getByRole('heading', { name: 'Purchase history' })).toBeVisible();
  await phone.getByRole('button', { name: 'Next page' }).click();
  await expect(projector.getByText('Liontin Rose Titanic', { exact: true })).toBeVisible();
  await expect(projector.getByRole('columnheader', { name: 'Market value', exact: true })).toHaveCount(0);
  const records = await projectorContext.newPage();
  await records.setViewportSize({ width: 1280, height: 720 });
  await records.goto(url + 'history');
  await records.getByRole('button', { name: 'Next page' }).click();
  await expect(records.getByText('$3,000,000', { exact: true })).toHaveCount(3);
  await capture(records, 'history-1280x720', true);
  await records.close();

  await phone.getByRole('button', { name: 'Records', exact: true }).click();
  const download = phone.waitForEvent('download');
  await phone.getByRole('link', { name: 'Export CSV' }).click();
  expect((await download).suggestedFilename()).toMatch(/^care-auction-results-.*\.csv$/);
  await phone.getByRole('button', { name: 'Next lot' }).click();
  await expect(phone.getByRole('button', { name: 'Start auction' })).toBeVisible();
  await confirm(phone, 'Undo last auction');
  await expect(projector.getByText('Group II is leading')).toBeVisible();
  expect((await read()).groups[1].balance).toBe(10_000_000);
  const stale = snapshotRequest(await read(), { type: 'close' });
  await api({ type: 'bid', groupId: (await read()).groups[1].id, amount: 3_100_000 });
  expect((await send(stale)).status()).toBe(409);

  await projector.route('**/api/state', route => route.abort());
  await expect(projector.getByText('Reconnecting…')).toBeVisible();
  await phone.getByRole('button', { name: 'Auction', exact: true }).click();
  await groupII.getByLabel('Bid for Group II').fill('3200000');
  await phone.route('**/api/admin/state', route => route.abort());
  await expect(phone.getByText('Reconnecting…')).toBeVisible();
  await expect(groupII.getByRole('button', { name: 'Update' })).toBeDisabled();
  await phone.unroute('**/api/admin/state');
  await expect(groupII.getByRole('button', { name: 'Update' })).toBeEnabled();
  await expect(groupII.getByLabel('Bid for Group II')).toHaveValue('3200000');
  expect((await read()).groups[1].bid).toBe(3_100_000);
  const phase = await read();
  const first = snapshotRequest(phase, { type: 'close' });
  const second = snapshotRequest(phase, { type: 'close' });
  const settles = await Promise.all([send(first), send(second)]);
  expect(settles.map(result => result.status()).sort()).toEqual([200, 409]);
  const replay = await send(settles[0].ok() ? first : second);
  expect((await replay.json()).replayed).toBe(true);
  await projector.unroute('**/api/state');
  await expect(projector.getByRole('heading', { name: 'Winning bid' })).toBeVisible();
  await expect(projector.getByTestId('ceremony')).toHaveCount(0);
  await expect(winner.locator('.balance')).toHaveText('$6,900,000');
  expect((await read()).purchases).toHaveLength(1);

  await phone.getByRole('button', { name: 'Settings', exact: true }).click();
  await confirm(phone, 'End game');
  await expect(projector.getByTestId('ceremony')).toContainText('Auction complete');
  await expect(projector.getByTestId('ceremony')).toHaveCount(0);
  await expect(projector.getByRole('heading', { name: 'Auction complete' })).toBeVisible();
  await capture(projector, 'summary-1920x1080', true);
  await projector.goto(url + 'summary');
  await expect(projector.getByRole('heading', { name: 'Auction complete' })).toBeVisible();
  await expect(projector.getByRole('rowheader', { name: 'Group II', exact: true })).toBeVisible();
  await expect(projector.getByRole('rowheader')).toHaveCount(4);
  await expect(projector.getByRole('navigation', { name: 'Presentation pagination' })).toHaveCount(0);
  await expect(projector.getByText('Winner · Group II')).toBeVisible();
  await expect(projector.getByRole('cell', { name: '$25,000,000', exact: true })).toBeVisible();
  await projector.goto(url + 'history');
  await projector.getByRole('button', { name: 'Next page' }).click();
  await expect(projector.getByRole('columnheader')).toHaveText(['Lot', 'Winning bid', 'Market value']);
  await expect(projector.getByRole('cell', { name: '$25,000,000', exact: true })).toBeVisible();
  await expect(projector.getByText('Total market value', { exact: true })).toBeVisible();
  await phone.getByRole('button', { name: 'Display', exact: true }).click();
  await expect(phone.getByRole('button', { name: 'Summary', exact: true })).toBeEnabled();

  await projector.goto(url.href);
  for (const count of [2, 3, 6, 8, 19]) {
    await api({ type: 'reset' });
    await api({ type: 'start', budget: 23450000, names: Array.from({ length: count }, (_, i) =>
      i === 0 ? 'The Royal Champagne Auction Society' : 'Group ' + (i + 1)) });
    await expect(projector.locator('.group-panel')).toHaveCount(Math.min(count, 6));
    await expect(projector.locator('.group-panel').first().locator('.balance')).toHaveText('$23,450,000');
    await expect(projector.getByRole('heading', { name: 'The Royal Champagne Auction Society' })).toBeVisible();
    const pageCount = Math.ceil(count / 6);
    if (count > 6) await expect(projector.getByText('Page 1 / ' + pageCount)).toBeVisible();
    else await expect(projector.getByRole('navigation', { name: 'Presentation pagination' })).toHaveCount(0);
    await expect(projector.getByTestId('ceremony')).toHaveCount(0);
    await expect(projector.locator('.group-panel').last()).toHaveCSS('opacity', '1');
    await capture(projector, 'groups-' + count + '-1920x1080', true);
    if (count === 6) {
      await expect(projector.getByRole('heading', { name: 'Liontin Rose Titanic', exact: true })).toBeVisible();
      await projector.setViewportSize({ width: 1280, height: 720 });
      for (const panel of await projector.locator('.group-panel').all()) await expect(panel).toBeInViewport({ ratio: 1 });
      await projector.setViewportSize({ width: 1920, height: 1080 });
    }
    if (count > 6) {
      await api({ type: 'presentation', mode: 'LIVE', page: pageCount - 1 });
      await expect(projector.getByText('Page ' + pageCount + ' / ' + pageCount)).toBeVisible();
      await expect(projector.getByRole('heading', { name: 'Group ' + count, exact: true })).toBeVisible();
    }
  }
  await phone.getByRole('button', { name: 'Sign out' }).click();
  await expect(phone.getByRole('heading', { name: 'Admin sign in' })).toBeVisible();
  expect(pageErrors).toEqual([]);
  await Promise.all([phoneContext.close(), projectorContext.close()]);
});
