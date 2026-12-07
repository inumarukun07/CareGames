import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Mutation } from './actions';
import { highestBid, ordinal, pagesFor, type AdminSnapshot, type GameEvent, type Group, type Lot, type Mode, type Phase, type Snapshot } from './model';

export class GameError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
const conflict = (message: string) => new GameError(409, 'CONFLICT', message);
const invalid = (message: string) => new GameError(422, 'INVALID_ACTION', message);
const now = () => new Date().toISOString();
type Session = { id: string; phase: Phase; budget: number; lot_id: string | null; mode: Mode; page: number; event_id: string | null };
type SaleRow = { id: string; lot_id: string; group_id: string; price: number; balance_before: number; balance_after: number; bids: string; completed_at: string; reversed_at: string | null };

export function createStore(filename: string) {
  if (filename !== ':memory:') mkdirSync(dirname(resolve(filename)), { recursive: true });
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA busy_timeout=5000;
    PRAGMA foreign_keys=ON;
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY, phase TEXT NOT NULL DEFAULT 'SETUP', budget INTEGER NOT NULL CHECK(budget>0),
      lot_id TEXT REFERENCES lots(id), mode TEXT NOT NULL DEFAULT 'LIVE', page INTEGER NOT NULL DEFAULT 0,
      event_id TEXT REFERENCES events(id), created_at TEXT NOT NULL, finished_at TEXT, archived_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS active_session ON sessions((1)) WHERE archived_at IS NULL;
    CREATE TABLE IF NOT EXISTS groups (
      id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), position INTEGER NOT NULL,
      name TEXT NOT NULL, initial INTEGER NOT NULL CHECK(initial>0), balance INTEGER NOT NULL CHECK(balance>=0),
      bid INTEGER NOT NULL DEFAULT 0 CHECK(bid>=0), UNIQUE(session_id,position)
    );
    CREATE TABLE IF NOT EXISTS lots (
      id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), number INTEGER NOT NULL,
      label TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, started_at TEXT, discarded_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS lot_number ON lots(session_id,number) WHERE discarded_at IS NULL;
    CREATE TABLE IF NOT EXISTS sales (
      id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), lot_id TEXT NOT NULL REFERENCES lots(id),
      group_id TEXT NOT NULL REFERENCES groups(id), price INTEGER NOT NULL CHECK(price>0),
      balance_before INTEGER NOT NULL CHECK(balance_before>=0), balance_after INTEGER NOT NULL CHECK(balance_after>=0),
      bids TEXT NOT NULL, completed_at TEXT NOT NULL, reversed_at TEXT
    );
    CREATE UNIQUE INDEX IF NOT EXISTS active_sale ON sales(lot_id) WHERE reversed_at IS NULL;
    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), type TEXT NOT NULL,
      payload TEXT NOT NULL, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS receipts (
      session_id TEXT NOT NULL REFERENCES sessions(id), key TEXT NOT NULL, fingerprint TEXT NOT NULL,
      version INTEGER NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(session_id,key)
    );
    CREATE TABLE IF NOT EXISTS revision (id INTEGER PRIMARY KEY CHECK(id=1), value INTEGER NOT NULL);
    INSERT OR IGNORE INTO revision VALUES(1,0);
    CREATE TABLE IF NOT EXISTS auth_sessions (digest TEXT PRIMARY KEY, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS login_attempts (id INTEGER PRIMARY KEY, at INTEGER NOT NULL);
  `);
  const transaction = <T>(fn: () => T, write = true): T => {
    db.exec(write ? 'BEGIN IMMEDIATE' : 'BEGIN');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };

  function setGroups(sessionId: string, names: string[], budget: number) {
    if (!Number.isSafeInteger(budget * names.length)) throw invalid('Combined starting budget is too large.');
    const rows = db.prepare('SELECT id, position FROM groups WHERE session_id=? ORDER BY position').all(sessionId);
    const update = db.prepare('UPDATE groups SET name=?, initial=?, balance=? WHERE id=?');
    const insert = db.prepare('INSERT INTO groups(id,session_id,position,name,initial,balance) VALUES(?,?,?,?,?,?)');
    names.forEach((name, position) => {
      const row = rows[position];
      if (row) update.run(name, budget, budget, row.id);
      else insert.run(randomUUID(), sessionId, position, name, budget, budget);
    });
    db.prepare('DELETE FROM groups WHERE session_id=? AND position>=?').run(sessionId, names.length);
    db.prepare('UPDATE sessions SET budget=? WHERE id=?').run(budget, sessionId);
  }

  function newSession(names: string[], budget: number) {
    const id = randomUUID();
    db.prepare('INSERT INTO sessions(id,budget,created_at) VALUES(?,?,?)').run(id, budget, now());
    setGroups(id, names, budget);
  }

  transaction(() => {
    if (!db.prepare('SELECT id FROM sessions WHERE archived_at IS NULL').get()) {
      newSession(Array.from({ length: 4 }, (_, index) => 'Group ' + ordinal(index + 1)), 10000);
    }
  });

  function snapshot(admin: true): AdminSnapshot;
  function snapshot(admin: false): Snapshot;
  function snapshot(admin: boolean): AdminSnapshot | Snapshot {
    const session = db.prepare('SELECT * FROM sessions WHERE archived_at IS NULL').get() as unknown as Session;
    const { value: version } = db.prepare('SELECT value FROM revision WHERE id=1').get() as { value: number };
    const groups = db.prepare('SELECT id,name,balance,bid FROM groups WHERE session_id=? ORDER BY position').all(session.id) as unknown as Group[];
    const lots = db.prepare('SELECT id,number,label FROM lots WHERE session_id=? AND discarded_at IS NULL ORDER BY number').all(session.id) as unknown as Lot[];
    const lotById = new Map(lots.map(lot => [lot.id, lot]));
    const rows = db.prepare(`SELECT sales.* FROM sales JOIN lots ON lots.id=sales.lot_id
      WHERE sales.session_id=? ${admin ? '' : 'AND sales.reversed_at IS NULL'}
      ORDER BY lots.number, sales.rowid`).all(session.id) as unknown as SaleRow[];
    const purchases = rows.filter(row => !row.reversed_at).map(row => ({
      id: row.id, lot: lotById.get(row.lot_id)!, groupId: row.group_id, price: row.price, completedAt: row.completed_at,
    }));
    const eventRow = session.event_id && db.prepare('SELECT id, type, payload FROM events WHERE id=?').get(session.event_id);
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
    return transaction(() => {
      const state = snapshot(true);
      const fingerprint = JSON.stringify(request);
      const receipt = db.prepare('SELECT fingerprint,version FROM receipts WHERE session_id=? AND key=?').get(request.sessionId, request.key);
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
      const setPhase = (value: Phase) => db.prepare('UPDATE sessions SET phase=? WHERE id=?').run(value, id);
      const presentation = (mode: Mode, page = 0) => db.prepare('UPDATE sessions SET mode=?,page=? WHERE id=?').run(mode, page, id);
      const recordEvent = (type: GameEvent['type'] | 'label', payload: object, publish = true) => {
        const eventId = randomUUID();
        db.prepare('INSERT INTO events VALUES(?,?,?,?,?)').run(eventId, id, type, JSON.stringify(payload), now());
        if (publish) db.prepare('UPDATE sessions SET event_id=? WHERE id=?').run(eventId, id);
      };
      const prepareLot = (number: number) => {
        if (!Number.isSafeInteger(number)) throw invalid('Lot number is outside the supported numeric range.');
        const nextId = randomUUID();
        db.prepare('INSERT INTO lots(id,session_id,number,created_at) VALUES(?,?,?,?)').run(nextId, id, number, now());
        db.prepare('UPDATE groups SET bid=0 WHERE session_id=?').run(id);
        db.prepare("UPDATE sessions SET lot_id=?,phase='READY' WHERE id=?").run(nextId, id);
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
          setGroups(id, action.names, action.budget);
          if (action.type === 'start') {
            prepareLot(1);
            presentation('LIVE');
            recordEvent('opening', {});
          }
          break;
        case 'open':
          requirePhase('READY');
          db.prepare('UPDATE lots SET started_at=? WHERE id=?').run(now(), lot!.id);
          setPhase('LIVE');
          break;
        case 'bid': {
          requirePhase('LIVE');
          const group = getGroup(action.groupId);
          if (action.amount > group.balance) throw invalid('Bid cannot exceed the group’s remaining balance.');
          db.prepare('UPDATE groups SET bid=? WHERE id=?').run(action.amount, group.id);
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
          db.prepare('INSERT INTO sales VALUES(?,?,?,?,?,?,?,?,?,NULL)').run(saleId, id, lot!.id, winner.id, amount, winner.balance, after, JSON.stringify(bids), now());
          db.prepare('UPDATE groups SET balance=? WHERE id=?').run(after, winner.id);
          setPhase('SOLD');
          presentation('LIVE', Math.floor(state.groups.indexOf(winner) / 4));
          recordEvent('sold', { saleId, lotId: lot!.id, groupId: winner.id, name: winner.name, amount, before: winner.balance, after });
          break;
        }
        case 'next':
          requirePhase('SOLD');
          prepareLot(lot!.number + 1);
          break;
        case 'undo': {
          requirePhase('READY', 'SOLD');
          if (action.saleId !== state.undo) throw conflict('This sale is no longer eligible for undo.');
          const sale = state.audit.find(sale => sale.id === action.saleId)!;
          db.prepare('UPDATE sales SET reversed_at=? WHERE id=?').run(now(), sale.id);
          db.prepare('UPDATE groups SET balance=balance+? WHERE id=?').run(sale.price, sale.groupId);
          if (phase === 'READY') db.prepare('UPDATE lots SET discarded_at=? WHERE id=?').run(now(), lot!.id);
          const restoreBid = db.prepare('UPDATE groups SET bid=? WHERE id=?');
          for (const group of state.groups) restoreBid.run(sale.bids[group.id] ?? 0, group.id);
          db.prepare("UPDATE sessions SET lot_id=?,phase='LIVE' WHERE id=?").run(sale.lot.id, id);
          presentation('LIVE');
          recordEvent('correction', { saleId: sale.id });
          break;
        }
        case 'end':
          requirePhase('READY', 'SOLD');
          db.prepare("UPDATE sessions SET phase='FINISHED',finished_at=? WHERE id=?").run(now(), id);
          presentation('SUMMARY');
          recordEvent('closing', {});
          break;
        case 'reset':
          db.prepare('UPDATE sessions SET archived_at=? WHERE id=?').run(now(), id);
          newSession(state.groups.map(group => group.name), state.budget);
          break;
        case 'rename':
          requirePhase('READY', 'LIVE', 'SOLD');
          db.prepare('UPDATE groups SET name=? WHERE id=?').run(action.name, getGroup(action.groupId).id);
          break;
        case 'label': {
          const target = state.lots.find(lot => lot.id === action.target);
          if (!target) throw invalid('Lot was not found in this session.');
          db.prepare('UPDATE lots SET label=? WHERE id=?').run(action.label, target.id);
          recordEvent('label', { lotId: target.id, before: target.label, after: action.label }, false);
          break;
        }
        case 'presentation':
          if (action.mode === 'SUMMARY') requirePhase('FINISHED');
          presentation(action.mode, Math.min(action.page, pagesFor(state, action.mode) - 1));
          break;
      }
      const next = snapshot(true);
      const page = Math.min(next.page, pagesFor(next, next.mode) - 1);
      if (page !== next.page) db.prepare('UPDATE sessions SET page=? WHERE id=?').run(page, next.id);
      db.prepare('UPDATE revision SET value=value+1 WHERE id=1').run();
      db.prepare('INSERT INTO receipts VALUES(?,?,?,?,?)').run(id, request.key, fingerprint, state.version + 1, now());
      return { state: snapshot(true), appliedVersion: state.version + 1, replayed: false };
    });
  }

  return { db, transaction, publicState: () => transaction(() => snapshot(false), false),
    adminState: () => transaction(() => snapshot(true), false), apply };
}

const singleton = globalThis as typeof globalThis & { careAuctionStore?: ReturnType<typeof createStore> };
export function store() {
  return singleton.careAuctionStore ??= createStore(process.env.DATABASE_PATH || 'data/care-auction.sqlite');
}
