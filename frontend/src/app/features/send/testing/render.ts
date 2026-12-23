import type { Type } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

/** Plain TypeScript on purpose (no test-runner globals): the app compile includes this folder. */

export interface Screen<T> {
  fixture: ComponentFixture<T>;
  root: HTMLElement;
  /** The first element with this data-testid. */
  q: <E extends HTMLElement = HTMLElement>(testId: string) => E | null;
  text: () => string;
  settle: () => Promise<void>;
}

export async function settleFixture(fixture: ComponentFixture<unknown>): Promise<void> {
  for (let i = 0; i < 4; i++) {
    fixture.detectChanges();
    await fixture.whenStable();
  }
}

export async function render<T>(component: Type<T>, inputs: Record<string, unknown> = {}): Promise<Screen<T>> {
  const fixture = TestBed.createComponent(component);
  for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
  // Attached, so that focus can be observed.
  document.body.appendChild(fixture.nativeElement as HTMLElement);
  await settleFixture(fixture);
  const root = fixture.nativeElement as HTMLElement;
  return {
    fixture,
    root,
    q: <E extends HTMLElement = HTMLElement>(testId: string) => root.querySelector<E>(`[data-testid="${testId}"]`),
    text: () => (root.textContent ?? '').replace(/\s+/g, ' ').trim(),
    settle: () => settleFixture(fixture),
  };
}
