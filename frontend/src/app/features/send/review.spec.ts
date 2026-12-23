import { Review } from './review';
import { buildRows, type Row } from './rows';
import { product } from './testing/send-fakes';
import { listItem } from './testing/send-harness';
import { render } from './testing/render';

const searching = buildRows([listItem('1', 'Milk'), listItem('2', 'Flour')]);
const done: Row[] = [{ ...searching[0], state: 'matched', product: product('a') }, { ...searching[1], state: 'none' }];

describe('Review (S5)', () => {
  const open = (inputs: Record<string, unknown> = {}) => render(Review, { label: 'New World', rows: done, ...inputs });

  it('heads the screen and counts the matches', async () => {
    const s = await open();
    expect(s.root.querySelector('h1')!.textContent).toBe('Check your New World list');
    expect(document.activeElement).toBe(s.root.querySelector('h1'));
    expect(s.q('review-summary')!.textContent).toBe('2 items - 1 matched');
  });

  it('fills rows in as they arrive: a matched row can be acted on while others search (NFR1.4)', async () => {
    const s = await open({ rows: [done[0], searching[1]] });
    expect(s.q('review-summary')!.textContent).toBe('Searching your store...');
    expect(s.q('row-swap')).not.toBeNull();
    expect(s.q<HTMLButtonElement>('send-button')!.disabled).toBe(true);
    expect([...s.root.querySelectorAll('[data-row]')].map((e) => e.getAttribute('data-row'))).toEqual(['1', '2']);
  });

  it('shows delayed, offline and a message in a polite region', async () => {
    const s = await open({ delayed: true, online: false, message: 'Nothing was saved.' });
    const region = s.q('review-status')!;
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.textContent).toContain('Results are delayed');
    expect(region.textContent).toContain('No connection. Your confirmed rows are kept.');
    expect(region.textContent).toContain('Nothing was saved.');
    expect(s.q<HTMLButtonElement>('send-button')!.disabled).toBe(true);
  });

  it('offers Try again when it could not check for an earlier list', async () => {
    const s = await open({ cannotCheck: true });
    let sends = 0;
    s.fixture.componentInstance.send.subscribe(() => sends++);
    s.q('review-check-again')!.click();
    s.q('send-button')!.click();
    expect(sends).toBe(2);
  });

  it('passes row actions up with the row id, and shows sending', async () => {
    const s = await open();
    const seen: unknown[] = [];
    s.fixture.componentInstance.action.subscribe((a) => seen.push(a));
    s.q('row-swap')!.click();
    expect(seen).toEqual([{ id: '1', action: 'swap' }]);
    s.fixture.componentRef.setInput('sending', true);
    await s.settle();
    expect(s.q('send-button')!.textContent.trim()).toBe('Sending...');
  });
});
