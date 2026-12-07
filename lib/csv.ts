import { accounting, lotName, type Snapshot } from './model';

function cell(value: string | number, userText = false) {
  const text = String(value);
  const safe = userText && /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/u.test(text) ? "'" + text : text;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function resultsCsv(state: Snapshot) {
  const { byGroup } = accounting(state);
  const rows = ['Group,Starting balance,Remaining balance,Total spent,Lots acquired,Lot,Winning price,Completed at'];
  for (const group of state.groups) {
    const stats = byGroup.get(group.id)!;
    const prefix = [cell(group.name, true), ...[state.budget, group.balance, stats.spent, stats.purchases.length].map(value => cell(value))];
    if (stats.purchases.length === 0) rows.push([...prefix, '""', '""', '""'].join(','));
    for (const sale of stats.purchases) {
      rows.push([...prefix, cell(lotName(sale.lot), true), cell(sale.price), cell(sale.completedAt)].join(','));
    }
  }
  return '\uFEFF' + rows.join('\r\n') + '\r\n';
}
