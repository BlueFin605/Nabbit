import { ReviewRow, type RowAction } from './review-row';
import { buildRows, type Row } from './rows';
import { product } from './testing/send-fakes';
import { listItem } from './testing/send-harness';
import { render } from './testing/render';

const [base] = buildRows([listItem('1', 'Milk', { quantity: 2, unit: 'l' })]);
const matched: Row = { ...base, state: 'matched', product: product('a', 420, 'Blue Top 2L') };

describe('ReviewRow', () => {
  const open = (row: Row) => render(ReviewRow, { row });
  const buttons = (root: HTMLElement) => [...root.querySelectorAll('button')].map((b) => b.textContent.trim());

  it('shows a progress indicator and no buttons while searching', async () => {
    const s = await open(base);
    expect(s.q('row-searching')!.textContent).toContain('Searching...');
    expect(buttons(s.root)).toEqual([]);
  });

  it('shows product, pack size, price and "Used before", with buttons naming the item', async () => {
    const s = await open({ ...matched, usedBefore: true });
    expect(s.q('row-product')!.textContent).toContain('Blue Top 2L 1kg');
    expect(s.q('row-price')!.textContent).toBe('$4.20');
    expect(s.q('row-used-before')!.textContent).toBe('Used before');
    expect(buttons(s.root)).toEqual(['Swap Milk', 'Skip Milk']);
  });

  it('says "price unknown", never a zero', async () => {
    const s = await open({ ...matched, product: product('a', null) });
    expect(s.q('row-price')!.textContent).toBe('price unknown');
  });

  it('offers Choose, Undo skip or Try again for the other states', async () => {
    const s = await open({ ...base, state: 'none' });
    expect(s.text()).toContain('No product chosen');
    expect(buttons(s.root)).toEqual(['Choose for Milk']);
    s.fixture.componentRef.setInput('row', { ...matched, state: 'skipped' });
    await s.settle();
    expect(buttons(s.root)).toEqual(['Undo skip for Milk']);
    s.fixture.componentRef.setInput('row', { ...base, state: 'failed' });
    await s.settle();
    expect(s.text()).toContain("Couldn't search for this");
    expect(buttons(s.root)).toEqual(['Try again for Milk', 'Choose for Milk']);
    s.fixture.componentRef.setInput('row', { ...base, state: 'failed', timedOut: true });
    await s.settle();
    expect(s.text()).toContain('This is taking too long');
  });

  it('emits each action and moves focus to the Undo button after Skip, and back to Swap', async () => {
    const s = await open(matched);
    const seen: RowAction[] = [];
    s.fixture.componentInstance.action.subscribe((a) => seen.push(a));
    s.q('row-skip')!.click();
    s.fixture.componentRef.setInput('row', { ...matched, state: 'skipped' });
    await s.settle();
    expect(document.activeElement).toBe(s.q('row-undo'));
    s.q('row-undo')!.click();
    s.fixture.componentRef.setInput('row', matched);
    await s.settle();
    expect(document.activeElement).toBe(s.q('row-swap'));
    s.q('row-swap')!.click();
    expect(seen).toEqual(['skip', 'undo', 'swap']);
  });

  it('keeps the same Try again button focused while searching, then moves to Swap', async () => {
    const failed: Row = { ...base, state: 'failed' };
    const s = await open(failed);
    const seen: RowAction[] = [];
    s.fixture.componentInstance.action.subscribe((a) => seen.push(a));
    const retry = s.q('row-retry')!;
    retry.focus();
    retry.click();
    s.fixture.componentRef.setInput('row', { ...base, state: 'searching', retrying: true });
    await s.settle();
    expect(s.q('row-retry')).toBe(retry);
    expect(document.activeElement).toBe(retry);
    expect(retry.getAttribute('aria-disabled')).toBe('true');
    retry.click();
    expect(seen).toEqual(['retry']);
    s.fixture.componentRef.setInput('row', matched);
    await s.settle();
    expect(document.activeElement).toBe(s.q('row-swap'));
  });
});
