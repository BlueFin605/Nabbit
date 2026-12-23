import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TagFilter } from './tag-filter';

@Component({
  imports: [TagFilter],
  template: `<app-tag-filter [tags]="tags()" [selected]="selected()" (selectedChange)="selected.set($event)" />`,
})
class Host {
  readonly tags = signal(['Baking', 'party']);
  readonly selected = signal<string | null>(null);
}

describe('TagFilter', () => {
  const setup = () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const chips = () => Array.from(el.querySelectorAll<HTMLButtonElement>('[data-testid="tag-chip"]'));
    return { fixture, el, chips, host: fixture.componentInstance };
  };

  it('shows one chip per tag in a labelled group', () => {
    const { el, chips } = setup();
    expect(el.querySelector('[role="group"]')?.getAttribute('aria-label')).toBe('Filter by tag');
    expect(chips().map((c) => c.textContent?.trim())).toEqual(['Baking', 'party']);
    expect(chips().every((c) => c.getAttribute('aria-pressed') === 'false')).toBe(true);
  });

  it('chooses a chip with aria-pressed and a tick as well as colour, and clears it on a second press', () => {
    const { fixture, chips, host } = setup();
    chips()[0].click();
    fixture.detectChanges();
    expect(host.selected()).toBe('Baking');
    expect(chips()[0].getAttribute('aria-pressed')).toBe('true');
    expect(chips()[0].textContent).toContain('✓');
    expect(chips()[1].textContent).not.toContain('✓');
    chips()[0].click();
    fixture.detectChanges();
    expect(host.selected()).toBeNull();
    expect(chips()[0].getAttribute('aria-pressed')).toBe('false');
  });

  it('moves the choice to another chip', () => {
    const { fixture, chips, host } = setup();
    chips()[0].click();
    fixture.detectChanges();
    chips()[1].click();
    fixture.detectChanges();
    expect(host.selected()).toBe('party');
  });

  it('shows nothing when no tag is in use', () => {
    const { fixture, el, host } = setup();
    host.tags.set([]);
    fixture.detectChanges();
    expect(el.querySelector('[role="group"]')).toBeNull();
  });
});
