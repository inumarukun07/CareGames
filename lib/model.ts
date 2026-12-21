export const modes = ['LIVE', 'HISTORY', 'SUMMARY'] as const;
export type Mode = typeof modes[number];
export const LIVE_GROUPS_PER_PAGE = 6;
export type Phase = 'SETUP' | 'READY' | 'LIVE' | 'SOLD' | 'FINISHED';
export type Lot = { id: string; number: number; label: string; openingBid?: number | null };
export type Group = { id: string; name: string; balance: number; bid: number };
export type Purchase = { id: string; lot: Lot; groupId: string; price: number; completedAt: string; marketValue?: number };
export type Sale = Purchase & { before: number; after: number; bids: Record<string, number>; reversedAt: string | null };
export type GameEvent = { id: string; type: 'opening' | 'sold' | 'closing' | 'correction'; saleId?: string };
export type Snapshot = {
  id: string; version: number; phase: Phase; budget: number; lot: Lot | null;
  mode: Mode; page: number; event: GameEvent | null; groups: Group[]; purchases: Purchase[];
};
export type AdminSnapshot = Snapshot & {
  audit: Sale[]; lots: Lot[]; undo: string | null;
};
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
export const money = (value: number) => dollars.format(value);
export const lotName = (lot: Lot) => 'Lot ' + String(lot.number).padStart(2, '0') + (lot.label ? ' · ' + lot.label : '');
export const phaseName: Record<Phase, string> = { SETUP: 'Standby', READY: 'Ready', LIVE: 'Live bidding', SOLD: 'Sold', FINISHED: 'Auction complete' };

export function ordinal(number: number) {
  const units = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']] as const;
  if (number > 30) return String(number);
  return units.map(([size, symbol]) => {
    const count = Math.floor(number / size);
    number %= size;
    return symbol.repeat(count);
  }).join('');
}

export function highestBid(groups: Group[]) {
  const amount = groups.reduce((max, group) => Math.max(max, group.bid), 0);
  return { amount, leaders: amount ? groups.filter(group => group.bid === amount) : [] };
}

export function accounting(state: Snapshot) {
  const byGroup = new Map(state.groups.map(group => [group.id, { purchases: [] as Purchase[], spent: 0, marketValue: 0 }]));
  let sales = 0;
  let highest = 0;
  for (const purchase of state.purchases) {
    const group = byGroup.get(purchase.groupId)!;
    group.purchases.push(purchase);
    group.spent += purchase.price;
    group.marketValue += purchase.marketValue ?? 0;
    sales += purchase.price;
    highest = Math.max(highest, purchase.price);
  }
  const budget = state.groups.length * state.budget;
  return { byGroup, budget, sales, highest, remaining: budget - sales };
}

export function pagesFor(state: Snapshot, mode: Mode) {
  if (mode === 'LIVE') return Math.max(1, Math.ceil(state.groups.length / LIVE_GROUPS_PER_PAGE));
  if (mode === 'SUMMARY') return 1;
  const { byGroup } = accounting(state);
  return Math.max(1, state.groups.reduce((count, group) =>
    count + Math.max(1, Math.ceil(byGroup.get(group.id)!.purchases.length / 6)), 0));
}
