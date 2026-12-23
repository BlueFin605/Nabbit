import { Component, input } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EntrySlot, LIST_ENTRY_SLOT } from './entry-slot';

@Component({ selector: 'app-test-button', template: `<button type="button" class="filled">{{ listId() }}|{{ itemCount() }}|{{ uncheckedCount() }}</button>` })
class TestButton {
  readonly listId = input('');
  readonly itemCount = input(-1);
  readonly uncheckedCount = input(-1);
}

@Component({
  imports: [EntrySlot],
  template: `<app-entry-slot listId="L9" [itemCount]="count" [uncheckedCount]="unchecked" />`,
})
class Host {
  count = 5;
  unchecked = 2;
}

describe('EntrySlot', () => {
  it('shows nothing when nothing fills it', () => {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-testid="entry-slot"]')).toBeNull();
    expect((fixture.nativeElement as HTMLElement).querySelector('button')).toBeNull();
  });

  it('gives the filler the list id, the item count and the unchecked count', () => {
    TestBed.configureTestingModule({ providers: [{ provide: LIST_ENTRY_SLOT, useValue: TestButton }] });
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('.filled')?.textContent).toBe('L9|5|2');
  });

  it('passes an item count of 0 for an empty list so the filler can disable itself', () => {
    TestBed.configureTestingModule({ providers: [{ provide: LIST_ENTRY_SLOT, useValue: TestButton }] });
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.count = 0;
    fixture.componentInstance.unchecked = 0;
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('.filled')?.textContent).toBe('L9|0|0');
  });
});
