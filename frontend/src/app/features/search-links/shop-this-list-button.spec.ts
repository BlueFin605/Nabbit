import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { EntrySlot, LIST_ENTRY_SLOT } from '../lists/entry-slot';
import { ShopThisListButton } from './shop-this-list-button';

@Component({
  imports: [EntrySlot],
  template: `<app-entry-slot listId="L9" [itemCount]="count" [uncheckedCount]="count" />`,
})
class Host {
  count = 3;
}

async function setup(count: number) {
  TestBed.configureTestingModule({
    providers: [provideRouter([]), { provide: LIST_ENTRY_SLOT, useValue: ShopThisListButton }],
  });
  const fixture = TestBed.createComponent(Host);
  fixture.componentInstance.count = count;
  const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  await fixture.whenStable();
  const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[data-testid="shop-this-list"]')!;
  return { button, navigate };
}

describe('ShopThisListButton (in the list screen slot)', () => {
  it('is a button labelled "Shop this list"', async () => {
    const { button } = await setup(3);
    expect(button.textContent?.trim()).toBe('Shop this list');
    expect(button.type).toBe('button');
    expect(button.disabled).toBe(false);
  });

  it('opens the screen for this list with no supermarket chosen (AC6.2.1)', async () => {
    const { button, navigate } = await setup(3);
    button.click();
    expect(navigate).toHaveBeenCalledWith(['/lists', 'L9', 'shop']);
    expect(navigate.mock.calls[0]).toHaveLength(1);
  });

  it('is disabled for a list with no items and goes nowhere', async () => {
    const { button, navigate } = await setup(0);
    expect(button.disabled).toBe(true);
    button.click();
    expect(navigate).not.toHaveBeenCalled();
  });
});
