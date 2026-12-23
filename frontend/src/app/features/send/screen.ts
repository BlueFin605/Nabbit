/** What every screen of the flow shares: its look, its focus on arrival and how a price reads. */
import { ElementRef, afterNextRender, inject } from '@angular/core';

/** Moves focus to the screen's heading when it appears. Call from a component's constructor. */
export function focusHeading(): void {
  const host = inject<ElementRef<HTMLElement>>(ElementRef);
  afterNextRender(() => host.nativeElement.querySelector<HTMLElement>('h1')?.focus());
}

export function priceText(priceCents: number | null): string {
  return priceCents === null ? 'price unknown' : `$${(priceCents / 100).toFixed(2)}`;
}

export const SCREEN_STYLES = `
  :host { display: block; }
  h1 { font-size: 1.5rem; margin: 8px 0; overflow-wrap: anywhere; }
  p { overflow-wrap: anywhere; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; margin: 16px 0; }
  button, a.button { min-height: 48px; }
`;
