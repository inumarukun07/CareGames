import { randomUUID } from 'node:crypto';
import { postgresDatabase, sqliteDatabase, tursoDatabase, type Database, type Queries } from './database';
import type { Mutation } from './actions';
import { auctionProducts } from './auction-products';
import { highestBid, LIVE_GROUPS_PER_PAGE, money, ordinal, pagesFor, type AdminSnapshot, type GameEvent, type Group, type Lot, type Mode, type Phase, type Snapshot } from './model';

export class GameError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
const conflict = (message: string) => new GameError(409, 'CONFLICT', message);
const invalid = (message: string) => new GameError(422, 'INVALID_ACTION', message);
const now = () => new Date().toISOString();
type Session = { id: string; phase: Phase; budget: number; lot_id: string | null; mode: Mode; page: number; event_id: string | null };
type SaleRow = { id: string; lot_id: string; group_id: string; price: number; balance_before: number; balance_after: number; bids: string; completed_at: string; reversed_at: string | null };

export function createStore(filename: string) {
  return makeStore(sqliteDatabase(filename));
}

export function createPostgresStore(url: string, tls = true) {
  return makeStore(postgresDatabase(url, tls));
}

export function createTursoStore(url: string, authToken: string) {
  return makeStore(tursoDatabase(url, authToken));
}

function makeStore(database: Database) {
  async function setGroups(db: Queries, sessionId: string, names: string[], budget: number) {
    if (!Number.isSafeInteger(budget * names.length)) throw invalid('Combined starting budget is too large.');
    const rows = await db.all('SELECT id, position FROM groups WHERE session_id=? ORDER BY position', sessionId);
    for (const [position, name] of names.entries()) {
      const row = rows[position];
      if (row) await db.run('UPDATE groups SET name=?, initial=?, balance=? WHERE id=?', name, budget, budget, row.id);
      else await db.run('INSERT INTO groups(id,session_id,position,name,initial,balance) VALUES(?,?,?,?,?,?)',
        randomUUID(), sessionId, position, name, budget, budget);
    }
    await db.run('DELETE FROM groups WHERE session_id=? AND position>=?', sessionId, names.length);
    await db.run('UPDATE sessions SET budget=? WHERE id=?', budget, sessionId);
  }

  async function newSession(db: Queries, names: string[], budget: number) {
    const id = randomUUID();
    await db.run('INSERT INTO sessions(id,budget,created_at) VALUES(?,?,?)', id, budget, now());
    await setGroups(db, id, names, budget);
  }

  let initialization: Promise<void> | undefined;
  function transaction<T>(fn: (db: Queries) => Promise<T>, write = true) {
    initialization ??= database.transaction(async db => {
      if (!(await db.get('SELECT id FROM sessions WHERE archived_at IS NULL'))) {
        await newSession(db, Array.from({ length: 4 }, (_, index) => 'Group ' + ordinal(index + 1)), 10_000_000);
      }
    }).catch(error => {
      initialization = undefined;
      throw error;
    });
    return initialization.then(() => database.transaction(fn, write));
  }

  function snapshot(db: Queries, admin: true): Promise<AdminSnapshot>;
  function snapshot(db: Queries, admin: false): Promise<Snapshot>;
  async function snapshot(db: Queries, admin: boolean): Promise<AdminSnapshot | Snapshot> {
    const session = await db.get('SELECT * FROM sessions WHERE archived_at IS NULL') as unknown as Session;
    const { value: version } = await db.get('SELECT value FROM revision WHERE id=1') as { value: number };
    const groups = await db.all('SELECT id,name,balance,bid FROM groups WHERE session_id=? ORDER BY position', session.id) as unknown as Group[];
    const lotRows = await db.all(`SELECT lots.id, number, label, opening_bid, market_value
      FROM lots LEFT JOIN lot_products ON lot_products.lot_id=lots.id
      WHERE session_id=? AND discarded_at IS NULL ORDER BY number`, session.id) as unknown as
      (Pick<Lot, 'id' | 'number' | 'label'> & { opening_bid: number | null; market_value: number | null })[];
    const lots: Lot[] = lotRows.map(({ id, number, label, opening_bid, market_value }) =>
      market_value === null ? { id, number, label } : { id, number, label, openingBid: opening_bid });
    const marketByLot = new Map(lotRows.map(row => [row.id, row.market_value]));
    const lotById = new Map(lots.map(lot => [lot.id, lot]));
    const rows = await db.all(`SELECT sales.* FROM sales JOIN lots ON lots.id=sales.lot_id
      WHERE sales.session_id=? ${admin ? '' : 'AND sales.reversed_at IS NULL'}
      ORDER BY lots.number, sales.completed_at, sales.id`, session.id) as unknown as SaleRow[];
    const purchases = rows.filter(row => !row.reversed_at).map(row => {
      const marketValue = session.phase === 'FINISHED' ? marketByLot.get(row.lot_id) : undefined;
      return {
        id: row.id, lot: lotById.get(row.lot_id)!, groupId: row.group_id, price: row.price, completedAt: row.completed_at,
        ...(marketValue != null && { marketValue }),
      };
    });
    const eventRow = session.event_id && await db.get('SELECT id, type, payload FROM events WHERE id=?', session.event_id);
    const event = eventRow ? { id: eventRow.id, type: eventRow.type, saleId: JSON.parse(String(eventRow.payload)).saleId } as GameEvent : null;
    const state: Snapshot = { id: session.id, phase: session.phase, budget: session.budget, mode: session.mode, page: session.page,
      lot: lotById.get(session.lot_id ?? '') ?? null, groups, purchases, version, event };
    if (!admin) return state;
    const latest = purchases.at(-1);
    const undo = latest && (session.phase === 'SOLD' || (session.phase === 'READY' && state.lot?.number === latest.lot.number + 1)) ? latest.id : null;
    return { ...state, lots, undo, audit: rows.map(row => ({
      id: row.id, lot: lotById.get(row.lot_id)!, groupId: row.group_id, price: row.price, completedAt: row.completed_at,
      before: row.balance_before, after: row.balance_after, bids: JSON.parse(row.bids), reversedAt: row.reversed_at,
    })) };
  }

  function apply(request: Mutation) {
    return transaction(async db => {
      const state = await snapshot(db, true);
      const fingerprint = JSON.stringify(request);
      const receipt = await db.get('SELECT fingerprint,version FROM receipts WHERE session_id=? AND key=?', request.sessionId, request.key);
      if (receipt) {
        if (receipt.fingerprint !== fingerprint) throw conflict('This action key has already been used.');
        return { state, appliedVersion: Number(receipt.version), replayed: true };
      }
      if (state.id !== request.sessionId || (state.lot?.id ?? null) !== request.lotId || state.version !== request.version) {
        throw conflict('The auction changed. Review the latest state and submit again.');
      }
      const { id, phase, lot } = state;
      const action = request.action;
      const requirePhase = (...allowed: Phase[]) => {
        if (!allowed.includes(phase)) throw conflict(phase === 'LIVE' && action.type === 'end'
          ? 'Close the current auction before ending the game.' : 'This action is unavailable in the current phase.');
      };
      const setPhase = (value: Phase) => db.run('UPDATE sessions SET phase=? WHERE id=?', value, id);
      const presentation = (mode: Mode, page = 0) => db.run('UPDATE sessions SET mode=?,page=? WHERE id=?', mode, page, id);
      const recordEvent = async (type: GameEvent['type'] | 'label', payload: object, publish = true) => {
        const eventId = randomUUID();
        await db.run('INSERT INTO events VALUES(?,?,?,?,?)', eventId, id, type, JSON.stringify(payload), now());
        if (publish) await db.run('UPDATE sessions SET event_id=? WHERE id=?', eventId, id);
      };
      const prepareLot = async (number: number) => {
        if (!Number.isSafeInteger(number)) throw invalid('Lot number is outside the supported numeric range.');
        const nextId = randomUUID();
        const product = auctionProducts[number - 1];
        await db.run('INSERT INTO lots(id,session_id,number,label,created_at) VALUES(?,?,?,?,?)',
          nextId, id, number, product?.label ?? '', now());
        if (product) await db.run('INSERT INTO lot_products(lot_id,opening_bid,market_value) VALUES(?,?,?)',
          nextId, product.openingBid, product.marketValue);
        await db.run('UPDATE groups SET bid=0 WHERE session_id=?', id);
        await db.run("UPDATE sessions SET lot_id=?,phase='READY' WHERE id=?", nextId, id);
      };
      const getGroup = (groupId: string) => {
        const group = state.groups.find(group => group.id === groupId);
        if (!group) throw invalid('Group was not found in this session.');
        return group;
      };
      switch (action.type) {
        case 'setup':
        case 'start':
          requirePhase('SETUP');
          if (action.type === 'start' && action.budget < (auctionProducts[0].openingBid ?? 0)) {
            throw invalid('Each group needs at least ' + money(auctionProducts[0].openingBid!) + ' to bid on Lot 01.');
          }
          await setGroups(db, id, action.names, action.budget);
          if (action.type === 'start') {
            await prepareLot(1);
            await presentation('LIVE');
            await recordEvent('opening', {});
          }
          break;
        case 'open':
          requirePhase('READY');
          if (lot?.openingBid === null) throw invalid('Set the opening bid before opening this lot.');
          await db.run('UPDATE lots SET started_at=? WHERE id=?', now(), lot!.id);
          await setPhase('LIVE');
          break;
        case 'opening-bid':
          requirePhase('READY');
          if (lot?.openingBid !== null) throw invalid('This lot already has an opening bid.');
          await db.run('UPDATE lot_products SET opening_bid=? WHERE lot_id=?', action.amount, lot.id);
          break;
        case 'bid': {
          requirePhase('LIVE');
          const group = getGroup(action.groupId);
          if (action.amount > group.balance) throw invalid('Bid cannot exceed the group’s remaining balance.');
          if (action.amount > 0 && action.amount < (lot?.openingBid ?? 0)) {
            throw invalid('Bid must be at least ' + money(lot!.openingBid!) + '.');
          }
          await db.run('UPDATE groups SET bid=? WHERE id=?', action.amount, group.id);
          break;
        }
        case 'close': {
          requirePhase('LIVE');
          const { amount, leaders } = highestBid(state.groups);
          if (leaders.length !== 1) throw invalid(amount ? 'Resolve the tied highest bid before closing.' : 'Enter a positive bid before closing.');
          const winner = leaders[0];
          if (amount > winner.balance) throw invalid('The winning bid exceeds the remaining balance.');
          const saleId = randomUUID();
          const after = winner.balance - amount;
          const bids = Object.fromEntries(state.groups.map(group => [group.id, group.bid]));
          await db.run('INSERT INTO sales VALUES(?,?,?,?,?,?,?,?,?,NULL)', saleId, id, lot!.id, winner.id, amount, winner.balance, after, JSON.stringify(bids), now());
          await db.run('UPDATE groups SET balance=? WHERE id=?', after, winner.id);
          await setPhase('SOLD');
          await presentation('LIVE', Math.floor(state.groups.indexOf(winner) / LIVE_GROUPS_PER_PAGE));
          await recordEvent('sold', { saleId, lotId: lot!.id, groupId: winner.id, name: winner.name, amount, before: winner.balance, after });
          break;
        }
        case 'next':
          requirePhase('SOLD');
          await prepareLot(lot!.number + 1);
          break;
        case 'undo': {
          requirePhase('READY', 'SOLD');
          if (action.saleId !== state.undo) throw conflict('This sale is no longer eligible for undo.');
          const sale = state.audit.find(sale => sale.id === action.saleId)!;
          await db.run('UPDATE sales SET reversed_at=? WHERE id=?', now(), sale.id);
          await db.run('UPDATE groups SET balance=balance+? WHERE id=?', sale.price, sale.groupId);
          if (phase === 'READY') await db.run('UPDATE lots SET discarded_at=? WHERE id=?', now(), lot!.id);
          for (const group of state.groups) await db.run('UPDATE groups SET bid=? WHERE id=?', sale.bids[group.id] ?? 0, group.id);
          await db.run("UPDATE sessions SET lot_id=?,phase='LIVE' WHERE id=?", sale.lot.id, id);
          await presentation('LIVE');
          await recordEvent('correction', { saleId: sale.id });
          break;
        }
        case 'end':
          requirePhase('READY', 'SOLD');
          await db.run("UPDATE sessions SET phase='FINISHED',finished_at=? WHERE id=?", now(), id);
          await presentation('SUMMARY');
          await recordEvent('closing', {});
          break;
        case 'reset':
          await db.run('UPDATE sessions SET archived_at=? WHERE id=?', now(), id);
          await newSession(db, state.groups.map(group => group.name), state.budget);
          break;
        case 'rename':
          requirePhase('READY', 'LIVE', 'SOLD');
          await db.run('UPDATE groups SET name=? WHERE id=?', action.name, getGroup(action.groupId).id);
          break;
        case 'label': {
          const target = state.lots.find(lot => lot.id === action.target);
          if (!target) throw invalid('Lot was not found in this session.');
          await db.run('UPDATE lots SET label=? WHERE id=?', action.label, target.id);
          await recordEvent('label', { lotId: target.id, before: target.label, after: action.label }, false);
          break;
        }
        case 'presentation':
          if (action.mode === 'SUMMARY') requirePhase('FINISHED');
          await presentation(action.mode, Math.min(action.page, pagesFor(state, action.mode) - 1));
          break;
      }
      const next = await snapshot(db, true);
      const page = Math.min(next.page, pagesFor(next, next.mode) - 1);
      if (page !== next.page) await db.run('UPDATE sessions SET page=? WHERE id=?', page, next.id);
      await db.run('UPDATE revision SET value=value+1 WHERE id=1');
      await db.run('INSERT INTO receipts VALUES(?,?,?,?,?)', id, request.key, fingerprint, state.version + 1, now());
      return { state: await snapshot(db, true), appliedVersion: state.version + 1, replayed: false };
    });
  }

  return { close: database.close, transaction, publicState: () => transaction(db => snapshot(db, false), false),
    adminState: () => transaction(db => snapshot(db, true), false), apply };
}

const singleton = globalThis as typeof globalThis & { careAuctionStore?: ReturnType<typeof createStore> };
export function store() {
  const tursoUrl = process.env.TURSO_DATABASE_URL;
  const tursoToken = process.env.TURSO_AUTH_TOKEN;
  const url = process.env.DATABASE_URL;
  if (Boolean(tursoUrl) !== Boolean(tursoToken)) {
    throw new GameError(503, 'DATABASE_CONFIG', 'Both TURSO_DATABASE_URL and TURSO_AUTH_TOKEN are required.');
  }
  if (process.env.VERCEL === '1' && !tursoUrl) {
    throw new GameError(503, 'DATABASE_CONFIG', 'The server needs TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.');
  }
  return singleton.careAuctionStore ??= process.env.VERCEL === '1' || tursoUrl
    ? createTursoStore(tursoUrl!, tursoToken!)
    : url ? createPostgresStore(url) : createStore(process.env.DATABASE_PATH || 'data/care-auction.sqlite');
}
