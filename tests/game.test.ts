import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mutation, type Action, type Mutation } from '../lib/actions';
import { resultsCsv } from '../lib/csv';
import { createStore } from '../lib/db';
import { accounting, highestBid, pagesFor } from '../lib/model';

let store: ReturnType<typeof createStore>;
beforeEach(() => { store = createStore(':memory:'); });
afterEach(() => store.close());

async function request(action: Action): Promise<Mutation> {
  const state = await store.adminState();
  return { sessionId: state.id, lotId: state.lot?.id ?? null, version: state.version, key: randomUUID(), action };
}
const act = async (action: Action) => (await store.apply(mutation.parse(await request(action)))).state;
const start = (names = ['Group I', 'Group II', 'Group III', 'Group IV'], budget = 10_000_000) =>
  act({ type: 'start', names, budget });
const bid = async (index: number, amount: number) =>
  await act({ type: 'bid', groupId: (await store.adminState()).groups[index].id, amount });
async function sell(index = 0, amount?: number) {
  const open = await act({ type: 'open' });
  await bid(index, amount ?? open.lot?.openingBid ?? 1);
  return act({ type: 'close' });
}

describe('Auction state and accounting', () => {
  it('applies the catalog in order and counts market values after each sale', async () => {
    const names = Array.from({ length: 7 }, (_, index) => 'Team ' + (index + 1));
    let state = await start(names, 100_000_000);
    expect(state.lot).toMatchObject({ number: 1, label: 'Liontin Rose Titanic', openingBid: 2_500_000 });
    for (let number = 1; number <= 30; number++) {
      expect(state.lot).toMatchObject({ number, label: expect.stringMatching(/\S/) });
      if (number === 19) {
        expect(state.lot).toMatchObject({ label: 'Peta asli batavia', openingBid: null });
        await expect(act({ type: 'open' })).rejects.toThrow(/opening bid/);
        state = await act({ type: 'opening-bid', amount: 175_000 });
        expect(state.lot?.openingBid).toBe(175_000);
        await expect(act({ type: 'opening-bid', amount: 200_000 })).rejects.toThrow(/already has/);
      }
      state = await sell(number === 1 ? 5 : 6);
      expect(state.page).toBe(number === 1 ? 0 : 1);
      if (number < 30) state = await act({ type: 'next' });
    }
    const interim = await store.publicState();
    expect(interim.phase).toBe('SOLD');
    expect(interim.purchases[0]).toMatchObject({ price: 2_500_000, marketValue: 25_000_000 });
    const finished = await act({ type: 'end' });
    expect(pagesFor(finished, 'SUMMARY')).toBe(1);
    const results = await store.publicState();
    expect(results.purchases).toEqual(interim.purchases);
    expect(results.purchases[0]).toMatchObject({ price: 2_500_000, marketValue: 25_000_000 });
    expect(results.purchases[18]).toMatchObject({ price: 175_000, marketValue: 1_000_000 });
    expect(results.purchases[29]).toMatchObject({ price: 750_000, marketValue: 1_500_000 });
    expect(accounting(results).byGroup.get(results.groups[5].id)?.marketValue).toBe(25_000_000);
  });

  it.each([2, 4, 6, 7, 8, 38])('starts with equal budgets and stable identities for %i groups', async count => {
    expect((await store.adminState()).groups).toHaveLength(4);
    const ready = await start(Array.from({ length: count }, (_, i) => 'Team ' + i));
    expect(ready.phase).toBe('READY');
    expect(ready.groups.map(group => group.balance)).toEqual(Array(count).fill(10_000_000));
    expect(new Set(ready.groups.map(group => group.id)).size).toBe(count);
    expect(ready.lot?.number).toBe(1);
    expect(pagesFor(ready, 'LIVE')).toBe(Math.ceil(count / 6));
    await expect(act({ type: 'setup', budget: 50, names: ['A', 'B'] })).rejects.toThrow();
  });

  it('rejects invalid configuration and unsafe aggregates before mutation', async () => {
    const initial = await store.publicState();
    await expect(start(['Only one'])).rejects.toThrow();
    await expect(start(['A', ' '])).rejects.toThrow();
    await expect(start(['A', 'B'], Number.MAX_SAFE_INTEGER)).rejects.toThrow(/too large/);
    await expect(start(['A', 'B'], 2.5)).rejects.toThrow();
    await expect(start(['A', 'B'], 10_000)).rejects.toThrow(/Lot 01/);
    expect(await store.publicState()).toEqual(initial);
  });

  it('blocks zero and tied bids, invalid values, and ending during an auction', async () => {
    await start();
    await act({ type: 'open' });
    await expect(act({ type: 'close' })).rejects.toThrow(/positive/);
    await expect(act({ type: 'end' })).rejects.toThrow(/Close the current/);
    await expect(bid(0, 2_499_999)).rejects.toThrow(/\$2,500,000/);
    await bid(0, 2_500_000);
    const snapshot = await bid(1, 2_500_000);
    expect(highestBid(snapshot.groups).leaders).toHaveLength(2);
    await expect(act({ type: 'close' })).rejects.toThrow(/tied/);
    for (const value of [-1, 0.5, 10_000_001, Number.MAX_SAFE_INTEGER + 1]) {
      await expect(bid(0, value)).rejects.toThrow();
    }
    expect(await store.adminState()).toEqual(snapshot);
    expect((await bid(1, 0)).groups[0].balance).toBe(10_000_000);
  });

  it('rejects stale confirmations and settles a unique highest bid only once', async () => {
    await start();
    await act({ type: 'open' });
    await bid(0, 2_500_000);
    const stale = await request({ type: 'close' });
    await bid(1, 3_000_000);
    await expect(store.apply(stale)).rejects.toThrow(/changed/);
    const close = await request({ type: 'close' });
    const first = await store.apply(close);
    const again = await store.apply(close);
    expect(again.replayed).toBe(true);
    expect(again.appliedVersion).toBe(first.appliedVersion);
    expect(again.state).toEqual(first.state);
    await expect(store.apply({ ...close, key: randomUUID() })).rejects.toThrow();
    await expect(store.apply({ ...close, action: { type: 'reset' } })).rejects.toThrow(/already been used/);
    expect(first.state.groups.map(group => group.balance)).toEqual([10_000_000, 7_000_000, 10_000_000, 10_000_000]);
    expect(first.state.purchases).toHaveLength(1);
    expect(first.state.event?.type).toBe('sold');
    expect(accounting(first.state)).toMatchObject({ budget: 40_000_000, sales: 3_000_000, remaining: 37_000_000 });
    expect(await store.publicState()).not.toHaveProperty('audit');
  });

  it.each([false, true])('restores exact bids and funds on undo (advanced=%s)', async advance => {
    const ready = await start();
    await act({ type: 'open' });
    await bid(0, 2_700_000);
    await bid(1, 2_600_000);
    const sold = await act({ type: 'close' });
    const saleId = sold.undo!;
    if (advance) {
      const next = await act({ type: 'next' });
      expect(next.lot?.id).not.toBe(ready.lot?.id);
      expect(next.groups.every(group => group.bid === 0)).toBe(true);
    }
    const undo = await request({ type: 'undo', saleId });
    const restored = (await store.apply(undo)).state;
    expect((await store.apply(undo)).replayed).toBe(true);
    expect(restored.phase).toBe('LIVE');
    expect(restored.lot).toEqual(ready.lot);
    expect(restored.groups.map(group => [group.balance, group.bid])).toEqual([
      [10_000_000, 2_700_000], [10_000_000, 2_600_000], [10_000_000, 0], [10_000_000, 0],
    ]);
    expect(restored.purchases).toEqual([]);
    expect(accounting(restored).byGroup.get(restored.groups[0].id)?.marketValue).toBe(0);
    expect(restored.audit[0].reversedAt).toBeTruthy();
    const resold = await act({ type: 'close' });
    expect(resold.purchases[0].id).not.toBe(saleId);
    expect(resold.event?.id).not.toBe(sold.event?.id);
    expect((await act({ type: 'next' })).lot?.number).toBe(2);
  });

  it('locks corrections after the next auction starts or after finishing', async () => {
    await start();
    const sold = await sell();
    await act({ type: 'next' });
    await act({ type: 'open' });
    await expect(act({ type: 'undo', saleId: sold.undo! })).rejects.toThrow();
    await bid(0, 7_500_000);
    const second = await act({ type: 'close' });
    expect(second.groups[0].balance).toBe(0);
    const final = await act({ type: 'end' });
    expect(final.mode).toBe('SUMMARY');
    expect(final.groups.map(group => group.name)).toEqual(['Group I', 'Group II', 'Group III', 'Group IV']);
    expect(accounting(final)).toMatchObject({ budget: 40_000_000, sales: 10_000_000, remaining: 30_000_000, highest: 7_500_000 });
    await expect(act({ type: 'undo', saleId: second.undo! })).rejects.toThrow();
    await expect(act({ type: 'rename', groupId: final.groups[0].id, name: 'New' })).rejects.toThrow();
  });

  it('keeps view changes independent of bidding and supports all history pages', async () => {
    await start(['A', 'B']);
    await act({ type: 'open' });
    await bid(0, 2_500_000);
    const showing = await act({ type: 'presentation', mode: 'HISTORY', page: 99 });
    expect(showing).toMatchObject({ phase: 'LIVE', mode: 'HISTORY', page: 1 });
    expect(showing.groups[0].bid).toBe(2_500_000);
    const summary = await act({ type: 'presentation', mode: 'SUMMARY', page: 99 });
    expect(summary).toMatchObject({ phase: 'LIVE', mode: 'SUMMARY', page: 0, groups: showing.groups });
    expect((await act({ type: 'close' })).mode).toBe('LIVE');
    for (let index = 0; index < 8; index++) {
      await act({ type: 'next' });
      await sell();
    }
    expect(pagesFor(await store.publicState(), 'HISTORY')).toBe(3);
    expect((await store.publicState()).purchases).toHaveLength(9);
  });

  it('corrects names and labels by stable ID and exports safe CSV including empty groups', async () => {
    await start();
    const sold = await sell();
    const groupId = sold.groups[0].id;
    await act({ type: 'rename', groupId, name: '=Team "A"' });
    const corrected = await act({ type: 'label', target: sold.lot!.id, label: 'Special, round' });
    expect(corrected.purchases[0]).toMatchObject({ price: 2_500_000, groupId, lot: { id: sold.lot!.id, label: 'Special, round' } });
    const csv = resultsCsv(corrected);
    expect(csv).toContain('"\'=Team ""A"""');
    expect(csv).toContain('"Lot 01 · Special, round","2500000"');
    expect(csv).toContain('"Group IV","10000000","10000000","0","0","","",""');
    expect(resultsCsv(await act({ type: 'undo', saleId: sold.undo! }))).not.toContain('2500000');
  });

  it('isolates old game data on reset and rejects delayed writes', async () => {
    await start();
    const sold = await sell();
    const old = await request({ type: 'next' });
    const reset = await act({ type: 'reset' });
    expect(reset.version).toBeGreaterThan(sold.version);
    expect(reset.id).not.toBe(sold.id);
    expect(reset).toMatchObject({ phase: 'SETUP', lot: null, purchases: [], audit: [] });
    await expect(store.apply(old)).rejects.toThrow(/changed/);
    expect((await store.transaction(db => db.get('SELECT COUNT(*) AS count FROM sales WHERE session_id=?', sold.id), false))?.count).toBe(1);
  });

  it('preserves purchases across database connections and rejects competing writes', async () => {
    const path = mkdtempSync(join(tmpdir(), 'care-auction-'));
    const filename = join(path, 'auction.sqlite');
    await store.close();
    store = createStore(filename);
    await start();
    await act({ type: 'open' });
    await bid(0, 2_500_000);
    const close = await request({ type: 'close' });
    const competing = createStore(filename);
    try {
      await store.apply(close);
      await expect(competing.apply({ ...close, key: randomUUID() })).rejects.toThrow(/changed/);
      expect((await competing.publicState()).groups[0].balance).toBe(7_500_000);
      expect((await competing.publicState()).purchases).toHaveLength(1);
    } finally {
      await competing.close();
      await store.close();
      store = createStore(':memory:');
      rmSync(path, { recursive: true, force: true });
    }
  });
});
