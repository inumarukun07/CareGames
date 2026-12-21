import { expect, test } from '@playwright/test';
import type { Snapshot } from '../../lib/model';

type AudioTraceWindow = Window & { soundTest?: { notes: number[]; context?: AudioContext } };

test('plays auction cues once and stops audio when muted', async ({ page }) => {
  const lot = { id: 'rose', number: 1, label: 'Liontin Rose Titanic', openingBid: 2_500_000 };
  let state: Snapshot = {
    id: 'sound-test', version: 1, phase: 'READY', budget: 10_000_000, mode: 'LIVE', page: 0, event: null, lot,
    groups: [{ id: 'diamond', name: 'Diamond', balance: 10_000_000, bid: 0 }], purchases: [],
  };
  const change = (update: Partial<Snapshot>) => { state = { ...state, ...update, version: state.version + 1 }; };
  await page.addInitScript(() => {
    const audioTest = window as AudioTraceWindow;
    const trace = { notes: [] as number[], context: undefined as AudioContext | undefined };
    audioTest.soundTest = trace;
    const createOscillator = AudioContext.prototype.createOscillator;
    AudioContext.prototype.createOscillator = function () {
      trace.context = this;
      const oscillator = createOscillator.call(this);
      const start = oscillator.start.bind(oscillator);
      oscillator.start = (time?: number) => {
        trace.notes.push(oscillator.frequency.value);
        start(time);
      };
      return oscillator;
    };
  });
  const readNotes = () => page.evaluate(() => (window as AudioTraceWindow).soundTest?.notes);
  const heard: number[] = [];
  async function expectCue(notes: number[]) {
    heard.push(...notes);
    await expect.poll(readNotes).toEqual(heard);
  }

  await page.route('**/api/state', route => route.fulfill({ json: state }));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: lot.label })).toBeVisible();
  const toggle = page.getByRole('button', { name: 'Sound effects' });
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  expect(await readNotes()).toEqual([]);

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expectCue([659, 880]);

  change({ phase: 'LIVE' });
  await expectCue([330, 494]);
  change({ groups: [{ ...state.groups[0], bid: 2_500_000 }] });
  await expectCue([784, 1047]);

  const sale = { id: 'sale', lot, groupId: 'diamond', price: 2_500_000, completedAt: '2026-12-21', marketValue: 25_000_000 };
  change({ phase: 'SOLD', event: { id: 'sold', type: 'sold', saleId: sale.id }, purchases: [sale],
    groups: [{ ...state.groups[0], balance: 7_500_000 }] });
  await expect(page.getByTestId('ceremony')).toContainText('SOLD');
  await expectCue([147, 82, 523, 659, 784]);
  await expect.poll(readNotes, { timeout: 8000 }).toEqual([...heard, 1175, 1568, 2093]);
  heard.push(1175, 1568, 2093);
  await expect(page.locator('.balance')).toHaveText('$7,500,000');

  change({ phase: 'READY', lot: { id: 'bandana', number: 2, label: 'Bandana Jungkook' } });
  await expectCue([330, 494]);
  change({ phase: 'FINISHED', mode: 'SUMMARY', event: { id: 'closing', type: 'closing' } });
  await expectCue([392, 523, 659, 784, 1047]);

  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => page.evaluate(() => (window as AudioTraceWindow).soundTest?.context?.state)).toBe('closed');
  change({ mode: 'HISTORY' });
  await expect(page.getByRole('heading', { name: 'Purchase history' })).toBeVisible();
  expect(await readNotes()).toEqual(heard);
});
