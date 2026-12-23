import { TestBed } from '@angular/core/testing';
import { MAT_BOTTOM_SHEET_DATA, MatBottomSheetRef } from '@angular/material/bottom-sheet';
import { SwapSheet, type SwapSheetData } from './swap-sheet';
import { product } from './testing/send-fakes';
import { render } from './testing/render';

describe('SwapSheet (S6)', () => {
  let dismiss: jest.Mock;
  let search: jest.Mock;

  async function open(data: Partial<SwapSheetData> = {}) {
    dismiss = jest.fn();
    search = jest.fn(() => Promise.resolve({ products: [product('n', 300, 'New one')] }));
    const full: SwapSheetData = { title: 'Swap: Milk 2 L', word: '', alternatives: [product('a'), product('b', null)], search, ...data };
    TestBed.configureTestingModule({
      providers: [
        { provide: MAT_BOTTOM_SHEET_DATA, useValue: full },
        { provide: MatBottomSheetRef, useValue: { dismiss } },
      ],
    });
    return render(SwapSheet);
  }

  const options = (root: HTMLElement) => root.querySelectorAll<HTMLInputElement>('[data-testid="swap-option"]');
  const searchFor = async (s: Awaited<ReturnType<typeof open>>, word: string) => {
    s.q<HTMLInputElement>('swap-word')!.value = word;
    s.q('swap-search')!.click();
    await s.settle();
  };

  it('lists the alternatives with pack size and price', async () => {
    const s = await open();
    expect(s.root.querySelector('h2')!.textContent).toBe('Swap: Milk 2 L');
    expect(options(s.root)).toHaveLength(2);
    expect(s.text()).toContain('Product a 1kg$4.20');
    expect(s.text()).toContain('price unknown');
  });

  it('Use this is disabled until one is picked, then closes with it', async () => {
    const s = await open();
    expect(s.q<HTMLButtonElement>('swap-use')!.disabled).toBe(true);
    options(s.root)[1].click();
    await s.settle();
    s.q('swap-use')!.click();
    expect(dismiss).toHaveBeenCalledWith(product('b', null));
  });

  it('Cancel closes with nothing', async () => {
    const s = await open();
    s.q('swap-cancel')!.click();
    expect(dismiss).toHaveBeenCalledWith();
  });

  it('starts with the given word and searches a new one', async () => {
    const s = await open({ word: 'Salt', alternatives: [] });
    expect(s.q<HTMLInputElement>('swap-word')!.value).toBe('Salt');
    await searchFor(s, ' sea salt ');
    expect(search).toHaveBeenCalledWith('sea salt');
    expect(s.text()).toContain('New one');
  });

  it('does not search a blank word, and limits it to 100 characters', async () => {
    const s = await open();
    await searchFor(s, '   ');
    expect(search).not.toHaveBeenCalled();
    expect(s.q<HTMLInputElement>('swap-word')!.maxLength).toBe(100);
  });

  it('says when nothing was found, and focuses the box', async () => {
    const s = await open();
    search.mockResolvedValue({ products: [] });
    await searchFor(s, 'zzz');
    expect(s.q('swap-status')!.textContent).toContain('Nothing found. Try another word.');
    expect(document.activeElement).toBe(s.q('swap-word'));
  });

  it('shows the message of a search that failed', async () => {
    const s = await open();
    search.mockResolvedValue({ message: "Couldn't search. Try again." });
    await searchFor(s, 'oat');
    expect(s.q('swap-status')!.textContent).toContain("Couldn't search. Try again.");
  });
});
