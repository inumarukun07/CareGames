'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronLeft, ChevronRight, Maximize } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { accounting, highestBid, LIVE_GROUPS_PER_PAGE, lotName, money, pagesFor, type GameEvent, type Lot, type Mode, type Purchase, type Snapshot } from '../lib/model';
import { useSnapshot } from '../lib/sync';
import { AuctionSound } from './auction-sound';
import { Money, Wordmark } from './ui';

const lotLabel = (lot: Lot) => 'Lot ' + String(lot.number).padStart(2, '0');
const productName = (lot: Lot) => lot.label || lotLabel(lot);

function Ledger({ purchases, revealMarket = false, showProductName = false }: {
  purchases: Purchase[]; revealMarket?: boolean; showProductName?: boolean;
}) {
  const label = (lot: Lot) => showProductName ? productName(lot) : lotLabel(lot);
  return purchases.length ? <table className="ledger"><thead><tr><th scope="col">Lot</th><th scope="col">Winning bid</th>
    {revealMarket && <th scope="col">Market value</th>}</tr></thead>
    <tbody>{purchases.map(sale => <tr key={sale.id}><td>{label(sale.lot)}</td><td>{money(sale.price)}</td>
      {revealMarket && <td>{sale.marketValue === undefined ? '—' : money(sale.marketValue)}</td>}</tr>)}</tbody>
  </table> : <p className="muted empty">No purchases yet</p>;
}

function Live({ state, page, heldSale, entrance }: { state: Snapshot; page: number; heldSale?: Purchase; entrance: boolean }) {
  const { amount, leaders } = highestBid(state.groups);
  const latest = state.purchases.at(-1);
  const sale = (state.phase === 'SOLD' || state.phase === 'FINISHED') && latest?.lot.id === state.lot?.id ? latest : undefined;
  const { byGroup, sales } = accounting(state);
  const groups = state.groups.slice(page * LIVE_GROUPS_PER_PAGE, (page + 1) * LIVE_GROUPS_PER_PAGE);
  const catalogLot = state.lot?.openingBid !== undefined;
  const awaiting = state.phase === 'SETUP' || state.phase === 'READY' && !catalogLot;
  const opening = catalogLot && !sale && amount === 0;
  const tied = leaders.length > 1;
  const leader = leaders.length === 1 ? leaders[0] : undefined;
  const winner = sale && state.groups.find(group => group.id === sale.groupId);
  return <>
    <section className="bid-hero" aria-label="Auction status">
      <h1 className={catalogLot && !sale && state.phase !== 'FINISHED' ? 'lot-title' : undefined}>
        {awaiting ? 'Auction Ready' : state.phase === 'FINISHED' ? 'Auction Complete' : sale ? 'Sold' : state.lot && lotLabel(state.lot)}</h1>
      <p>{awaiting ? 'Bidding will begin when the host is ready.' : sale && winner ? 'Sold to ' + winner.name
        : state.phase === 'LIVE' ? 'Live Bidding' : state.phase === 'READY' ? 'Bidding will begin when the host is ready.' : ''}</p>
    </section>
    <section className="bid-strip" aria-label="Auction bid">
      <h2 className="eyebrow">{sale ? 'Winning bid' : tied ? 'Tied bid' : opening ? 'Opening bid' : 'Current highest bid'}</h2>
      <p className="hero-money">{opening && state.lot?.openingBid === null ? '—'
        : <Money value={sale?.price ?? (opening ? state.lot?.openingBid ?? 0 : amount)} pulse />}</p>
    </section>
    <div className="group-context" role="status">
      {!sale && (tied ? 'Tied: ' + leaders.map(group => group.name).join(', ') : leader ? leader.name + ' is leading' : '')}
    </div>
    <div className={'group-grid' + (entrance ? ' group-entrance' : '')} style={{ '--columns': groups.length } as React.CSSProperties}>
      {groups.map(group => {
        const stats = byGroup.get(group.id)!;
        const status = sale ? (sale.groupId === group.id ? 'Winner' : '') : leaders.includes(group) ? (tied ? 'Tied' : 'Leading') : '';
        const purchases = stats.purchases.filter(purchase => purchase.id !== heldSale?.id);
        const hold = heldSale?.groupId === group.id ? heldSale.price : 0;
        return <section key={group.id} className={'group-panel' + (status ? ' highlighted' : '')}>
          <div className="panel-heading"><h2>{group.name}</h2>{status && <span className="panel-status">{status}</span>}</div>
          <dl className="panel-figures">
            <div><dt>Remaining balance</dt><dd className="balance"><Money value={group.balance + hold} duration={0.65} /></dd></div>
            <div><dt>{sale ? 'Final bid' : 'Current bid'}</dt><dd className="group-bid"><Money value={group.bid} /></dd></div>
          </dl>
          {purchases.length > 0 && <ul className="recent" aria-label="Recent purchases">{purchases.slice(-3).reverse().map(purchase =>
            <li key={purchase.id}><span title={lotLabel(purchase.lot)}>{lotLabel(purchase.lot)}</span><span>{money(purchase.price)}</span></li>)}</ul>}
          <p className="panel-totals">{purchases.length} {purchases.length === 1 ? 'lot' : 'lots'}
            <span aria-hidden="true"> · </span>Spent {money(stats.spent - hold)}</p>
        </section>;
      })}
    </div>
    {sales > (heldSale?.price ?? 0) && <p className="stage-totals">Total sales {money(sales - (heldSale?.price ?? 0))}
      <span aria-hidden="true"> · </span>{state.purchases.length - Number(Boolean(heldSale))} lots sold</p>}
  </>;
}

function History({ state, page }: { state: Snapshot; page: number }) {
  const totals = accounting(state);
  const revealMarket = state.phase === 'FINISHED';
  let start = 0;
  let selected: Snapshot['groups'][number] | undefined;
  for (const group of state.groups) {
    const count = Math.max(1, Math.ceil(totals.byGroup.get(group.id)!.purchases.length / 6));
    if (page < start + count) {
      selected = group;
      break;
    }
    start += count;
  }
  const stats = selected && totals.byGroup.get(selected.id)!;
  return <>
    <div className="record-intro"><h1>Purchase history</h1></div>
    <dl className="record-metrics">
      <div><dt>Lots sold</dt><dd>{state.purchases.length}</dd></div><div><dt>Total sales</dt><dd>{money(totals.sales)}</dd></div>
    </dl>
    {selected && stats && <section className="record-group">
      <h2>{selected.name}</h2>
      <dl className="record-metrics compact">
        <div><dt>Starting balance</dt><dd>{money(state.budget)}</dd></div>
        <div><dt>Remaining balance</dt><dd>{money(selected.balance)}</dd></div>
        <div><dt>Total spent</dt><dd>{money(stats.spent)}</dd></div>
        <div><dt>Lots acquired</dt><dd>{stats.purchases.length}</dd></div>
        {revealMarket && <div><dt>Total market value</dt><dd>{money(stats.marketValue)}</dd></div>}
      </dl>
      <Ledger purchases={stats.purchases.slice((page - start) * 6, (page - start + 1) * 6)} revealMarket={revealMarket} />
    </section>}
  </>;
}

function Summary({ state }: { state: Snapshot }) {
  const finished = state.phase === 'FINISHED';
  const { byGroup, sales } = accounting(state);
  const results = state.groups.map(group => ({ group, ...byGroup.get(group.id)! }))
    .sort((a, b) => b.marketValue - a.marketValue);
  const topValue = results[0]?.marketValue ?? 0;
  const leaders = topValue > 0 ? results.filter(result => result.marketValue === topValue) : [];
  return <>
    <div className="record-intro">
      <h1>{finished ? 'Auction complete' : 'Auction summary'}</h1>
      {leaders.length > 0 && <p className="summary-winner">
        {finished ? (leaders.length === 1 ? 'Winner' : 'Joint winners') : 'Leading so far'} · {leaders.map(({ group }) => group.name).join(', ')}
      </p>}
    </div>
    <dl className="record-metrics">
      <div><dt>Lots sold</dt><dd>{state.purchases.length}</dd></div><div><dt>Total sales</dt><dd>{money(sales)}</dd></div>
    </dl>
    <table className="ledger summary-results">
      <caption className="sr-only">Group results ranked by total market value</caption>
      <thead><tr><th scope="col">Group</th><th scope="col">Lots won</th><th scope="col">Total spent</th>
        <th scope="col">Remaining balance</th><th scope="col">Total market value</th></tr></thead>
      <tbody>{results.map(result => <tr key={result.group.id}>
        <th scope="row">{result.group.name}</th><td>{result.purchases.length}</td><td>{money(result.spent)}</td>
        <td>{money(result.group.balance)}</td><td className="summary-market-value">{money(result.marketValue)}</td>
      </tr>)}</tbody>
    </table>
    {state.purchases.length > 0 && <details open className="record-group summary-purchases">
      <summary>Purchased lots and market values</summary>
      {state.purchases.some(purchase => purchase.marketValue === undefined) &&
        <p className="muted">Purchases without a recorded market value do not count toward the ranking.</p>}
      {results.filter(result => result.purchases.length > 0).map(({ group, purchases }) => <section key={group.id}>
        <h2>{group.name}</h2><Ledger purchases={purchases} revealMarket showProductName />
      </section>)}
    </details>}
  </>;
}

function Ceremony({ event, sale, state, reduced }: { event: GameEvent; sale?: Purchase; state: Snapshot; reduced: boolean }) {
  const sold = event.type === 'sold' && sale;
  const reveal = (delay: number) => ({ initial: { opacity: 0, y: reduced ? 0 : 10 }, animate: { opacity: 1, y: 0 },
    transition: { delay: reduced ? 0 : delay, duration: reduced ? 0.12 : 0.5 } });
  return <motion.div className="ceremony" data-testid="ceremony" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
    transition={{ duration: reduced ? 0.12 : 0.35 }} role="status" aria-live="polite">
    {sold && <motion.div {...reveal(0.05)} className="eyebrow">{productName(sale.lot)}</motion.div>}
    <motion.div className="ceremony-title" {...reveal(0.25)}>{sold ? 'SOLD' : event.type === 'closing' ? 'Auction complete' : <Wordmark large />}</motion.div>
    <motion.div className="hero-rule" aria-hidden="true" initial={{ scaleX: reduced ? 1 : 0 }} animate={{ scaleX: 1 }} transition={{ duration: reduced ? 0 : 0.8 }} />
    {sold && <><motion.div className="ceremony-winner" {...reveal(0.7)}>{state.groups.find(group => group.id === sale.groupId)?.name}</motion.div>
      <motion.div className="ceremony-price" {...reveal(1.05)}>{money(sale.price)}</motion.div></>}
  </motion.div>;
}

export function Presentation({ direct }: { direct?: Mode }) {
  const { state, connected, event } = useSnapshot<Snapshot>('/api/state', !direct);
  const [localPage, setLocalPage] = useState(0);
  const [dismissed, setDismissed] = useState('');
  const [fullscreen, setFullscreen] = useState(false);
  const reduced = Boolean(useReducedMotion());
  const mode = direct ?? state?.mode ?? 'LIVE';
  const active = !direct && state && event && event.id !== dismissed && state.event?.id === event.id
    && ((event.type === 'sold' && state.phase === 'SOLD' && mode === 'LIVE')
      || (event.type === 'opening' && ['READY', 'LIVE'].includes(state.phase) && mode === 'LIVE')
      || (event.type === 'closing' && state.phase === 'FINISHED' && mode === 'SUMMARY')) ? event : null;
  const sale = active?.saleId ? state?.purchases.find(purchase => purchase.id === active.saleId) : undefined;
  const heldSale = reduced ? undefined : sale;

  useEffect(() => {
    if (!active) return;
    const duration = reduced ? 650 : active.type === 'sold' ? 4600 : active.type === 'opening' ? 2400 : 1500;
    const timer = setTimeout(() => setDismissed(active.id), duration);
    return () => clearTimeout(timer);
  }, [active, reduced]);

  useEffect(() => {
    const changed = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  }, []);

  const count = state ? pagesFor(state, mode) : 1;
  const page = Math.min(direct ? localPage : state?.page ?? 0, count - 1);
  const paginate = count > 1;
  async function toggleFullscreen() {
    try {
      await document.documentElement.requestFullscreen();
    } catch { /* Fullscreen can be blocked by the browser. */ }
  }

  return <main id="main" className={'stage stage-' + mode.toLowerCase()}>
    <header className="stage-header">
      <div className="stage-side" role="status">{!connected && (state ? 'Reconnecting…' : '')}</div>
      <motion.div initial={{ opacity: 0, y: reduced ? 0 : 5 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }}><Wordmark /></motion.div>
      <div className="stage-utilities">{direct && <Link href="/">Live display</Link>}
        <AuctionSound state={state} connected={connected} mode={mode} page={page} heldSale={heldSale} />
        {!fullscreen && <button type="button" className="icon-button fullscreen" onClick={toggleFullscreen} aria-label="Enter fullscreen">
          <Maximize size={16} />
        </button>}</div>
    </header>
    {state ? <motion.div className="stage-content" key={mode + '-' + state.id} initial={{ opacity: 0, y: reduced ? 0 : 6 }} animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduced ? 0.12 : 0.26 }}>
      {mode === 'LIVE' ? <Live state={state} page={page} heldSale={heldSale}
        entrance={!reduced && event?.type === 'opening' && dismissed === event.id} /> : mode === 'SUMMARY' ? <Summary state={state} /> : <History state={state} page={page} />}
    </motion.div> : <div className="record-intro"><h1>Connecting to the auction</h1><p className="muted">The display will update when the server is available.</p></div>}
    {paginate && <footer className="stage-footer"><nav aria-label="Presentation pagination">
        {direct && <button type="button" aria-label="Previous page" disabled={page === 0} onClick={() => setLocalPage(page - 1)}><ChevronLeft size={18} /></button>}
        <span>Page {page + 1} / {count}</span>
        {direct && <button type="button" aria-label="Next page" disabled={page + 1 >= count} onClick={() => setLocalPage(page + 1)}><ChevronRight size={18} /></button>}
      </nav></footer>}
    <AnimatePresence>{active && state && <Ceremony key={active.id} event={active} sale={sale} state={state} reduced={reduced} />}</AnimatePresence>
  </main>;
}
