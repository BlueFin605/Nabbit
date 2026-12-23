import { TestBed } from '@angular/core/testing';
import type { SupermarketId } from '../../core/api/api.types';
import { SUPERMARKET_CHOICES } from './search-links';
import { SupermarketPicker } from './supermarket-picker';

async function setup(selected: SupermarketId | null) {
  const fixture = TestBed.createComponent(SupermarketPicker);
  fixture.componentRef.setInput('choices', SUPERMARKET_CHOICES);
  fixture.componentRef.setInput('selected', selected);
  const chosen: SupermarketId[] = [];
  fixture.componentInstance.chosen.subscribe((id) => chosen.push(id));
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  return { el, chosen, buttons: [...el.querySelectorAll('button')] };
}

describe('SupermarketPicker', () => {
  it('is a group with a visible label holding the two choices in order', async () => {
    const { el, buttons } = await setup(null);
    const group = el.querySelector('[role="group"]')!;
    const label = el.querySelector(`#${group.getAttribute('aria-labelledby')}`);
    expect(label?.textContent).toBe('Choose a supermarket');
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['New World', "Pak'nSave"]);
  });

  it('chooses nothing for the person: neither is pressed or marked', async () => {
    const { el, buttons } = await setup(null);
    expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'false']);
    expect(el.textContent).not.toContain('chosen');
  });

  it('says which one is chosen by state and in words, not by colour alone (NFR7.3)', async () => {
    const { buttons } = await setup('paknsave');
    expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
    expect(buttons[1].textContent).toContain('chosen');
    expect(buttons[0].textContent).not.toContain('chosen');
  });

  it('keeps both enabled and reports the one tapped (D6)', async () => {
    const { buttons, chosen } = await setup('paknsave');
    expect(buttons.every((b) => !b.disabled)).toBe(true);
    buttons[0].click();
    buttons[1].click();
    expect(chosen).toEqual(['new-world', 'paknsave']);
  });

  it('uses real buttons in reading order, so the keyboard reaches both', async () => {
    const { buttons } = await setup(null);
    expect(buttons.map((b) => [b.type, b.getAttribute('tabindex')])).toEqual([
      ['button', null],
      ['button', null],
    ]);
    expect(buttons.map((b) => b.dataset['testid'])).toEqual(['supermarket-new-world', 'supermarket-paknsave']);
  });
});
