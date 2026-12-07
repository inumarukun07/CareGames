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
afterEach(() => store.db.close());

function request(action: Action): Mutation {
  const state = store.adminState();
  return { sessionId: state.id, lotId: state.lot?.id ?? null, version: state.version, key: randomUUID(), action };
}
const act = (action: Action) => store.apply(mutation.parse(request(action))).state;
const start = (names = ['Group I', 'Group II', 'Group III', 'Group IV'], budget = 10000) =>
  act({ type: 'start', names, budget });
const bid = (index: number, amount: number) =>
  act({ type: 'bid', groupId: store.adminState().groups[index].id, amount });
function sell(index = 0, amount = 2500) {
  act({ type: 'open' });
  bid(index, amount);
  return act({ type: 'close' });
}

describe('Auction state and accounting', () => {
  it.each([2, 4, 8, 38])('starts with equal budgets and stable identities for %i groups', count => {
    expect(store.adminState().groups).toHaveLength(4);
    const ready = start(Array.from({ length: count }, (_, i) => 'Team ' + i));
    expect(ready.phase).toBe('READY');
    expect(ready.groups.map(group => group.balance)).toEqual(Array(count).fill(10000));
    expect(new Set(ready.groups.map(group => group.id)).size).toBe(count);
    expect(ready.lot?.number).toBe(1);
    expect(pagesFor(ready, 'LIVE')).toBe(Math.ceil(count / 4));
    expect(() => act({ type: 'setup', budget: 50, names: ['A', 'B'] })).toThrow();
  });

  it('rejects invalid configuration and unsafe aggregates before mutation', () => {
    const initial = store.publicState();
    expect(() => start(['Only one'])).toThrow();
    expect(() => start(['A', ' '])).toThrow();
    expect(() => start(['A', 'B'], Number.MAX_SAFE_INTEGER)).toThrow(/too large/);
    expect(() => start(['A', 'B'], 2.5)).toThrow();
    expect(store.publicState()).toEqual(initial);
  });

  it('blocks zero and tied bids, invalid values, and ending during an auction', () => {
    start();
    act({ type: 'open' });
    expect(() => act({ type: 'close' })).toThrow(/positive/);
    expect(() => act({ type: 'end' })).toThrow(/Close the current/);
    bid(0, 200);
    const snapshot = bid(1, 200);
    expect(highestBid(snapshot.groups).leaders).toHaveLength(2);
    expect(() => act({ type: 'close' })).toThrow(/tied/);
    for (const value of [-1, 0.5, 10001, Number.MAX_SAFE_INTEGER + 1]) {
      expect(() => bid(0, value)).toThrow();
    }
    expect(store.adminState()).toEqual(snapshot);
    expect(bid(1, 0).groups[0].balance).toBe(10000);
  });

  it('rejects stale confirmations and settles a unique highest bid only once', () => {
    start();
    act({ type: 'open' });
    bid(0, 1200);
    const stale = request({ type: 'close' });
    bid(1, 2500);
    expect(() => store.apply(stale)).toThrow(/changed/);
    const close = request({ type: 'close' });
    const first = store.apply(close);
    const again = store.apply(close);
    expect(again.replayed).toBe(true);
    expect(again.appliedVersion).toBe(first.appliedVersion);
    expect(again.state).toEqual(first.state);
    expect(() => store.apply({ ...close, key: randomUUID() })).toThrow();
    expect(() => store.apply({ ...close, action: { type: 'reset' } })).toThrow(/already been used/);
    expect(first.state.groups.map(group => group.balance)).toEqual([10000, 7500, 10000, 10000]);
    expect(first.state.purchases).toHaveLength(1);
    expect(first.state.event?.type).toBe('sold');
    expect(accounting(first.state)).toMatchObject({ budget: 40000, sales: 2500, remaining: 37500 });
    expect(store.publicState()).not.toHaveProperty('audit');
  });

  it.each([false, true])('restores exact bids and funds on undo (advanced=%s)', advance => {
    const ready = start();
    act({ type: 'open' });
    bid(0, 1700);
    bid(1, 1100);
    const sold = act({ type: 'close' });
    const saleId = sold.undo!;
    if (advance) {
      const next = act({ type: 'next' });
      expect(next.lot?.id).not.toBe(ready.lot?.id);
      expect(next.groups.every(group => group.bid === 0)).toBe(true);
    }
    const undo = request({ type: 'undo', saleId });
    const restored = store.apply(undo).state;
    expect(store.apply(undo).replayed).toBe(true);
    expect(restored.phase).toBe('LIVE');
    expect(restored.lot).toEqual(ready.lot);
    expect(restored.groups.map(group => [group.balance, group.bid])).toEqual([[10000, 1700], [10000, 1100], [10000, 0], [10000, 0]]);
    expect(restored.purchases).toEqual([]);
    expect(restored.audit[0].reversedAt).toBeTruthy();
    const resold = act({ type: 'close' });
    expect(resold.purchases[0].id).not.toBe(saleId);
    expect(resold.event?.id).not.toBe(sold.event?.id);
    expect(act({ type: 'next' }).lot?.number).toBe(2);
  });

  it('locks corrections after the next auction starts or after finishing', () => {
    start();
    const sold = sell();
    act({ type: 'next' });
    act({ type: 'open' });
    expect(() => act({ type: 'undo', saleId: sold.undo! })).toThrow();
    bid(0, 7500);
    const second = act({ type: 'close' });
    expect(second.groups[0].balance).toBe(0);
    const final = act({ type: 'end' });
    expect(final.mode).toBe('SUMMARY');
    expect(final.groups.map(group => group.name)).toEqual(['Group I', 'Group II', 'Group III', 'Group IV']);
    expect(accounting(final)).toMatchObject({ budget: 40000, sales: 10000, remaining: 30000, highest: 7500 });
    expect(() => act({ type: 'undo', saleId: second.undo! })).toThrow();
    expect(() => act({ type: 'rename', groupId: final.groups[0].id, name: 'New' })).toThrow();
  });

  it('keeps view changes independent of bidding and supports all history pages', () => {
    start(['A', 'B']);
    act({ type: 'open' });
    bid(0, 10);
    const showing = act({ type: 'presentation', mode: 'HISTORY', page: 99 });
    expect(showing).toMatchObject({ phase: 'LIVE', mode: 'HISTORY', page: 1 });
    expect(showing.groups[0].bid).toBe(10);
    expect(() => act({ type: 'presentation', mode: 'SUMMARY', page: 0 })).toThrow();
    expect(act({ type: 'close' }).mode).toBe('LIVE');
    for (let index = 0; index < 8; index++) {
      act({ type: 'next' });
      sell(0, 10);
    }
    expect(pagesFor(store.publicState(), 'HISTORY')).toBe(3);
    expect(store.publicState().purchases).toHaveLength(9);
  });

  it('corrects names and labels by stable ID and exports safe CSV including empty groups', () => {
    start();
    const sold = sell();
    const groupId = sold.groups[0].id;
    act({ type: 'rename', groupId, name: '=Team "A"' });
    const corrected = act({ type: 'label', target: sold.lot!.id, label: 'Special, round' });
    expect(corrected.purchases[0]).toMatchObject({ price: 2500, groupId, lot: { id: sold.lot!.id, label: 'Special, round' } });
    const csv = resultsCsv(corrected);
    expect(csv).toContain('"\'=Team ""A"""');
    expect(csv).toContain('"Lot 01 · Special, round","2500"');
    expect(csv).toContain('"Group IV","10000","10000","0","0","","",""');
    expect(resultsCsv(act({ type: 'undo', saleId: sold.undo! }))).not.toContain('2500');
  });

  it('isolates old game data on reset and rejects delayed writes', () => {
    start();
    const sold = sell();
    const old = request({ type: 'next' });
    const reset = act({ type: 'reset' });
    expect(reset.version).toBeGreaterThan(sold.version);
    expect(reset.id).not.toBe(sold.id);
    expect(reset).toMatchObject({ phase: 'SETUP', lot: null, purchases: [], audit: [] });
    expect(() => store.apply(old)).toThrow(/changed/);
    expect(store.db.prepare('SELECT COUNT(*) AS count FROM sales WHERE session_id=?').get(sold.id)?.count).toBe(1);
  });

  it('preserves purchases across database connections and rejects competing writes', () => {
    const path = mkdtempSync(join(tmpdir(), 'care-auction-'));
    const filename = join(path, 'auction.sqlite');
    store.db.close();
    store = createStore(filename);
    start();
    act({ type: 'open' });
    bid(0, 250);
    const close = request({ type: 'close' });
    const competing = createStore(filename);
    try {
      store.apply(close);
      expect(() => competing.apply({ ...close, key: randomUUID() })).toThrow(/changed/);
      expect(competing.publicState().groups[0].balance).toBe(9750);
      expect(competing.publicState().purchases).toHaveLength(1);
    } finally {
      competing.db.close();
      store.db.close();
      store = createStore(':memory:');
      rmSync(path, { recursive: true, force: true });
    }
  });
});
