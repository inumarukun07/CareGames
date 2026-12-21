'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowRight, ChevronLeft, ChevronRight, Download, History, LogOut, Monitor, Plus, Settings, Trash2, Undo2 } from 'lucide-react';
import type { Action, Mutation } from '../lib/actions';
import { highestBid, lotName, modes, money, ordinal, pagesFor, phaseName, type AdminSnapshot, type Group } from '../lib/model';
import { useSnapshot } from '../lib/sync';
import { Wordmark } from './ui';

type Submit = (action: Action, preview?: AdminSnapshot) => Promise<string | null>;
type Confirm = { title: string; detail: string; action: Action; danger?: boolean };
const formatAction = { LIVE: 'Live', HISTORY: 'History', SUMMARY: 'Summary' };
const readAmount = (text: string) => /^\d+$/.test(text) && Number.isSafeInteger(Number(text)) ? Number(text) : null;

function uuid() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

function Setup({ state, blocked, submit, confirm }: { state: AdminSnapshot; blocked: boolean; submit: Submit; confirm: (item: Confirm) => void }) {
  const [names, setNames] = useState(state.groups.map(group => group.name));
  const [budget, setBudget] = useState(String(state.budget));
  const [notice, setNotice] = useState('');
  const amount = readAmount(budget);
  const total = (amount ?? 0) * names.length;
  const valid = amount !== null && amount > 0 && Number.isSafeInteger(total) && names.every(name => name.trim());
  const update = (index: number, value: string) => setNames(current => current.map((name, i) => i === index ? value : name));
  const safeBudget = amount ?? 0;
  const errors = !valid ? 'Enter a positive whole-dollar budget and a name for each group.' : '';
  function addGroup() {
    let number = names.length + 1;
    while (names.includes('Group ' + ordinal(number))) number++;
    setNames([...names, 'Group ' + ordinal(number)]);
    setNotice('');
  }
  return <form className="admin-section setup" onSubmit={event => {
    event.preventDefault();
    if (valid) confirm({ title: 'Start game', detail: names.length + ' groups will each receive ' + money(safeBudget) + '.',
      action: { type: 'start', budget: safeBudget, names } });
  }}>
    <p className="eyebrow">Event setup</p><h1>Set up the auction</h1>
    <p className="muted intro-copy">Set an equal budget and name the groups before opening the first lot.</p>
    <div className="budget-field">
      <label className="field"><span>Starting balance per group</span><span className="money-input"><b>$</b>
        <input inputMode="numeric" pattern="[0-9]+" value={budget} onChange={event => { setBudget(event.target.value); setNotice(''); }} required /></span></label>
      <div className="budget-preview"><span>Total starting budget</span><strong>{Number.isSafeInteger(total) ? money(total) : '—'}</strong></div>
    </div>
    <div className="section-heading"><h2>Groups</h2><span className="muted">{names.length} participating</span></div>
    <div className="setup-groups">{names.map((name, index) =>
      <div className="setup-row" key={index}><span className="setup-number" aria-hidden="true">{ordinal(index + 1)}</span>
        <label className="field"><span className="sr-only">Group {index + 1} name</span><input value={name} required maxLength={80} onChange={event => { update(index, event.target.value); setNotice(''); }} /></label>
        <button type="button" className="icon-button" aria-label={'Remove group ' + (index + 1)} disabled={blocked || names.length <= 2}
          onClick={() => { setNames(names.filter((_, i) => i !== index)); setNotice(''); }}><Trash2 size={17} /></button></div>)}</div>
    <div className="inline-actions">
      <button type="button" onClick={addGroup} disabled={blocked}><Plus size={17} /> Add group</button>
      <button type="button" disabled={blocked || !valid} onClick={async () => {
        const error = await submit({ type: 'setup', budget: safeBudget, names });
        setNotice(error ?? 'Setup saved.');
      }}>Save setup</button>
    </div>
    <p className={errors ? 'error feedback' : 'success feedback'} role="status">{errors || notice}</p>
    <div className="sticky-action"><button type="submit" className="primary" disabled={blocked || !valid}>Start game <ArrowRight size={19} /></button></div>
  </form>;
}

function BidRow({ group, active, blocked, submit, leading, openingBid }: {
  group: Group; active: boolean; blocked: boolean; submit: Submit; leading: string; openingBid: number;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const entry = draft ?? String(group.bid);
  const amount = readAmount(entry);
  const problem = amount === null ? 'Enter a whole-dollar bid.'
    : amount > group.balance ? 'Bid exceeds the remaining balance.'
    : amount > 0 && amount < openingBid ? 'Minimum bid ' + money(openingBid) + '.' : '';
  const dirty = draft !== null && amount !== group.bid;
  async function save(value: number) {
    setSaving(true);
    const error = await submit({ type: 'bid', groupId: group.id, amount: value });
    setStatus(error ?? 'Bid saved.');
    if (!error) setDraft(null);
    setSaving(false);
  }
  function change(value: string) { setDraft(value); setStatus(''); }

  return <section className={'bid-row' + (leading ? ' highlighted' : '')}>
    <div className="bid-row-title"><h3>{group.name}</h3>{leading && <span className="panel-status">{leading}</span>}</div>
    <dl className="admin-figures"><div><dt>Remaining balance</dt><dd>{money(group.balance)}</dd></div>
      <div><dt>{active ? 'Saved bid' : 'Current bid'}</dt><dd>{money(group.bid)}</dd></div></dl>
    {active && <form onSubmit={event => { event.preventDefault(); if (!problem && amount !== null) void save(amount); }}>
      <div className="bid-inputs"><label className="field"><span>Bid for {group.name}</span><span className="money-input"><b>$</b>
        <input inputMode="numeric" value={entry} onChange={event => change(event.target.value)} aria-invalid={Boolean(problem)} /></span></label>
        <button type="submit" className="primary" disabled={blocked || !dirty || Boolean(problem)}>Update</button>
        <button type="button" disabled={blocked || (group.bid === 0 && !dirty)} onClick={() => void save(0)}>Clear bid</button>
      </div>
      <div className="quick-bids">
        {openingBid > 0 && !group.bid && <button type="button" disabled={blocked || openingBid > group.balance}
          onClick={() => change(String(openingBid))}>Open at {money(openingBid)}</button>}
        {(openingBid > 0 ? [10_000, 50_000, 100_000] : [100, 500, 1000]).map(step => {
          const next = Math.max(amount ?? 0, openingBid) + step;
          return <button key={step} type="button" disabled={blocked || amount === null || next > group.balance}
            onClick={() => change(String(next))}>+{money(step)}</button>;
        })}
      </div>
      <p className={'feedback ' + (problem ? 'error' : 'muted')} role="status">{saving ? 'Saving bid…' : problem || status || (dirty ? 'Unsaved bid' : '')}</p>
    </form>}
  </section>;
}

function ConfirmDialog({ item, busy, close, accept }: { item: Confirm; busy: boolean; close: () => void; accept: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} aria-labelledby="confirm-title" onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
    <h2 id="confirm-title">{item.title}</h2><p>{item.detail}</p>
    <div className="inline-actions"><button type="button" autoFocus onClick={close} disabled={busy}>Cancel</button>
      <button type="button" className={item.danger ? 'danger' : 'primary'} onClick={accept} disabled={busy}>{item.title}</button></div>
  </dialog>;
}

function EditName({ group, blocked, submit }: { group: Group; blocked: boolean; submit: Submit }) {
  const [draft, setDraft] = useState<string | null>(null);
  return <form className="edit-row" onSubmit={async event => {
    event.preventDefault();
    if (draft !== null && (await submit({ type: 'rename', groupId: group.id, name: draft })) === null) setDraft(null);
  }}>
    <label className="field"><span>Name for {group.name}</span><input required maxLength={80} value={draft ?? group.name} onChange={event => setDraft(event.target.value)} /></label>
    <button type="submit" disabled={blocked || !draft?.trim() || draft.trim() === group.name}>Rename</button>
  </form>;
}

function LotEdit({ state, blocked, submit }: { state: AdminSnapshot; blocked: boolean; submit: Submit }) {
  const [target, setTarget] = useState('');
  const [draft, setDraft] = useState<string | null>(null);
  const lot = state.lots.find(lot => lot.id === target) ?? state.lot;
  if (!lot) return null;
  return <form className="lot-edit" onSubmit={async event => {
    event.preventDefault();
    if (draft !== null && (await submit({ type: 'label', target: lot.id, label: draft })) === null) setDraft(null);
  }}>
    <label className="field"><span>Lot to edit</span><select value={lot.id} onChange={event => { setTarget(event.target.value); setDraft(null); }}>
      {state.lots.map(option => <option key={option.id} value={option.id}>{lotName(option)}</option>)}
    </select></label>
    <label className="field"><span>Optional lot label</span><input value={draft ?? lot.label} maxLength={64} onChange={event => setDraft(event.target.value)} /></label>
    <button type="submit" disabled={blocked || draft === null || draft.trim() === lot.label}>Save label</button>
  </form>;
}

type Tab = 'auction' | 'display' | 'records' | 'settings';
function Operations({ state, connected, busy, submit, confirm }: {
  state: AdminSnapshot; connected: boolean; busy: boolean; submit: Submit; confirm: (item: Confirm) => void;
}) {
  const [tab, setTab] = useState<Tab>('auction');
  const [openingDraft, setOpeningDraft] = useState('');
  const blocked = busy || !connected;
  const { amount, leaders } = highestBid(state.groups);
  const sale = state.phase === 'SOLD' ? state.purchases.at(-1) : undefined;
  const tabs = [{ id: 'auction', label: 'Auction', Icon: ArrowRight }, { id: 'display', label: 'Display', Icon: Monitor },
    { id: 'records', label: 'Records', Icon: History }, { id: 'settings', label: 'Settings', Icon: Settings }] as const;
  const undo = state.audit.find(record => record.id === state.undo);
  const pageCount = pagesFor(state, state.mode);
  const page = Math.min(state.page, pageCount - 1);
  const endable = state.phase === 'READY' || state.phase === 'SOLD';
  const openingBid = state.lot?.openingBid;
  const openingAmount = readAmount(openingDraft) ?? 0;
  return <>
    <div className="admin-live-head">
      <div className="lot-line">{state.lot ? lotName(state.lot) : 'Auction room'} <i /> {phaseName[state.phase]}</div>
      <div className="admin-current"><h1>{sale ? 'Winning bid' : state.phase === 'FINISHED' ? 'Auction complete' : leaders.length > 1 ? 'Tied bid' : 'Highest bid'}</h1>
        {state.phase !== 'FINISHED' && <strong>{money(sale?.price ?? amount)}</strong>}</div>
      {state.phase !== 'FINISHED' && <p className="muted">{sale
        ? 'Sold to ' + state.groups.find(group => group.id === sale.groupId)?.name : leaders.length ? leaders.map(group => group.name).join(', ') : 'Waiting for bids'}</p>}
      <nav aria-label="Admin sections" className="admin-tabs">{tabs.map(({ id, label, Icon }) =>
        <button type="button" key={id} aria-pressed={tab === id} onClick={() => setTab(id)}><Icon size={16} />{label}</button>)}</nav>
    </div>
    <div className="admin-section">
      {state.phase === 'READY' && openingBid === null && <form className="edit-row" onSubmit={async event => {
        event.preventDefault();
        if (openingAmount > 0 && (await submit({ type: 'opening-bid', amount: openingAmount })) === null) setOpeningDraft('');
      }}>
        <label className="field"><span>Opening bid for {state.lot!.label} (USD)</span>
          <input inputMode="numeric" value={openingDraft} onChange={event => setOpeningDraft(event.target.value)} required /></label>
        <button type="submit" disabled={blocked || !openingAmount}>Save opening bid</button>
      </form>}
      {tab === 'auction' && <>
        {typeof openingBid === 'number' && state.phase === 'READY' && <p className="muted">Opening bid {money(openingBid)}</p>}
        <h2>Group balances</h2>
        {state.groups.map(group => <BidRow key={(state.lot?.id ?? '') + group.id} group={group} active={state.phase === 'LIVE'} blocked={blocked}
          submit={submit} openingBid={openingBid ?? 0}
          leading={sale ? (sale.groupId === group.id ? 'Sold to' : '') : state.phase === 'LIVE' && leaders.includes(group) ? (leaders.length > 1 ? 'Tied' : 'Leading') : ''} />)}
      </>}
      {tab === 'display' && <section><h2>Projector display</h2><p className="muted">Select the view shown on the laptop.</p>
        <div className="inline-actions display-options">{modes.map(mode => <button type="button" key={mode} aria-pressed={state.mode === mode}
          disabled={blocked || mode === 'SUMMARY' && state.phase !== 'FINISHED'}
          onClick={() => void submit({ type: 'presentation', mode, page: mode === state.mode ? page : 0 })}>{formatAction[mode]}</button>)}</div>
        {state.phase !== 'FINISHED' && <p className="muted">To show the summary, choose End game in Settings when no lot is open.</p>}
        <nav className="page-controls" aria-label="Remote presentation pagination">
          <button type="button" aria-label="Previous page" disabled={blocked || page === 0}
            onClick={() => void submit({ type: 'presentation', mode: state.mode, page: page - 1 })}><ChevronLeft size={18} /></button>
          <span>Page {page + 1} / {pageCount}</span>
          <button type="button" aria-label="Next page" disabled={blocked || page + 1 >= pageCount}
            onClick={() => void submit({ type: 'presentation', mode: state.mode, page: page + 1 })}><ChevronRight size={18} /></button>
        </nav>
      </section>}
      {tab === 'records' && <section><div className="section-heading"><h2>Transactions</h2>
        {connected && <Link className="button" href="/api/admin/export" download prefetch={false}><Download size={16} /> Export CSV</Link>}</div>
        {undo && <button type="button" disabled={blocked} className="danger" onClick={() =>
          confirm({ title: 'Undo last auction', detail: lotName(undo.lot) + ' will reopen and ' + money(undo.price) + ' will be returned to ' + state.groups.find(group => group.id === undo.groupId)?.name + '.',
            action: { type: 'undo', saleId: undo.id }, danger: true })}><Undo2 size={17} /> Undo last auction</button>}
        {!state.audit.length && <p className="muted empty">No completed transactions yet.</p>}
        {state.audit.slice().reverse().map(record => <details className="audit-row" key={record.id}>
          <summary><span>{lotName(record.lot)}<small>{state.groups.find(group => group.id === record.groupId)?.name} · {record.reversedAt ? 'Reversed' : 'Completed'}</small></span><strong>{money(record.price)}</strong></summary>
          <dl className="audit-details">
            <div><dt>Balance before</dt><dd>{money(record.before)}</dd></div><div><dt>Balance after</dt><dd>{money(record.after)}</dd></div>
            <div><dt>Completed</dt><dd>{new Date(record.completedAt).toLocaleString()}</dd></div>
            {record.reversedAt && <div><dt>Reversed</dt><dd>{new Date(record.reversedAt).toLocaleString()}</dd></div>}
          </dl>
        </details>)}
      </section>}
      {tab === 'settings' && <section><h2>Game settings</h2>
        {state.phase !== 'FINISHED' && <div className="edit-list">{state.groups.map(group => <EditName key={group.id} group={group} blocked={blocked} submit={submit} />)}</div>}
        <LotEdit state={state} blocked={blocked} submit={submit} />
        <div className="game-actions">
          {state.phase !== 'FINISHED' && <button type="button" disabled={blocked || !endable} onClick={() => confirm({
            title: 'End game', detail: 'Finalize the results for ' + state.purchases.length + ' sold lots and show the summary on the projector.', action: { type: 'end' },
          })}>End game</button>}
          {state.phase === 'LIVE' && <p className="muted">Close the current auction before ending the game.</p>}
          <button type="button" className="danger" disabled={blocked} onClick={() => confirm({
            title: state.phase === 'FINISHED' ? 'New game' : 'Reset game', detail: (state.lot ? lotName(state.lot) + ' · ' : '') + state.groups.length
              + ' groups. The current session will be archived.' + (state.phase === 'LIVE' ? ' All bids on the open lot will be cleared from the display.' : ''),
            action: { type: 'reset' }, danger: true,
          })}>{state.phase === 'FINISHED' ? 'New game' : 'Reset game'}</button>
        </div>
      </section>}
    </div>
    {state.phase !== 'FINISHED' && <div className="sticky-action">
      {state.phase === 'LIVE' && leaders.length !== 1 && <p className="muted">{leaders.length ? 'Resolve the tied highest bid to close.' : 'Enter a positive bid to close.'}</p>}
      <button type="button" className="primary" disabled={blocked || openingBid === null || state.phase === 'LIVE' && leaders.length !== 1}
        onClick={() => {
          if (state.phase === 'READY') void submit({ type: 'open' });
          else if (state.phase === 'SOLD') void submit({ type: 'next' });
          else confirm({ title: 'Close auction', detail: lotName(state.lot!) + ' will be sold to ' + leaders[0].name + ' for ' + money(amount) + '.',
            action: { type: 'close' } });
        }}>{state.phase === 'READY' ? 'Start auction' : state.phase === 'SOLD' ? 'Next lot' : 'Close auction'} <ArrowRight size={19} /></button>
    </div>}
  </>;
}

export function Admin() {
  const { state, connected, unauthorized, accept, invalidate } = useSnapshot<AdminSnapshot>('/api/admin/state');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState<{ item: Confirm; preview: AdminSnapshot } | null>(null);
  const pending = useRef(false);

  async function send(operation: string, body: unknown) {
    if (pending.current) return { message: 'An action is already in progress.' };
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/admin/' + operation, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body), signal: AbortSignal.timeout(5000) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message);
      return result;
    } catch (cause) {
      if (cause instanceof TypeError || cause instanceof DOMException) {
        invalidate();
        const message = 'Connection interrupted. Check the server state before trying again.';
        setError(message);
        return { message };
      }
      const message = cause instanceof Error ? cause.message : 'Unable to complete this request.';
      setError(message);
      return { message };
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const submit: Submit = async (action, preview = state ?? undefined) => {
    if (!preview || !connected) return 'Wait for the auction to reconnect.';
    const body: Mutation = { action, sessionId: preview.id, lotId: preview.lot?.id ?? null, version: preview.version, key: uuid() };
    const result = await send('action', body);
    if (result.state) accept(result.state);
    return result.message ?? null;
  };

  async function signIn(event: FormEvent) {
    event.preventDefault();
    const result = await send('login', { pin });
    if (result.id) { accept(result); setPin(''); }
  }

  if (!state) return <main id="main" className="login">
    <Wordmark large />
    {unauthorized ? <form className="login-form" onSubmit={signIn}>
      <h1>Admin sign in</h1><label className="field"><span>Administrator PIN</span>
        <input type="password" autoComplete="current-password" autoCapitalize="none" value={pin}
          onChange={event => setPin(event.target.value)} required minLength={4} maxLength={64} /></label>
      {error && <p role="alert" className="error">{error}</p>}
      <button type="submit" disabled={busy} className="primary">{busy ? 'Signing in…' : 'Sign in'} <ArrowRight size={18} /></button>
    </form> : <p className="muted">Connecting to the auction server…</p>}
  </main>;

  return <main id="main" className="admin">
    <header className="admin-header"><Wordmark /><div className="admin-header-meta"><span className="signal" data-connected={connected} />
      <span>{connected ? 'Connected' : 'Reconnecting…'}</span>
      <button type="button" className="icon-button" aria-label="Sign out" disabled={busy} onClick={() => void send('logout', {})}><LogOut size={17} /></button></div></header>
    {error && <div className="admin-alert error" role="alert">{error} <button type="button" onClick={() => setError('')} aria-label="Dismiss error">×</button></div>}
    {state.phase === 'SETUP'
      ? <Setup key={state.id} state={state} blocked={busy || !connected} submit={submit} confirm={item => setConfirmation({ item, preview: state })} />
      : <Operations key={state.id} state={state} connected={connected} busy={busy} submit={submit} confirm={item => setConfirmation({ item, preview: state })} />}
    {confirmation && <ConfirmDialog item={confirmation.item} busy={busy} close={() => setConfirmation(null)}
      accept={async () => {
        const failed = await submit(confirmation.item.action, confirmation.preview);
        if (failed) setError(failed);
        setConfirmation(null);
      }} />}
  </main>;
}
