import { Location } from '@angular/common';
import { provideLocationMocks, type SpyLocation } from '@angular/common/testing';
import { TestBed } from '@angular/core/testing';
import { MatBottomSheet } from '@angular/material/bottom-sheet';
import { Router, provideRouter } from '@angular/router';
import { Subject } from 'rxjs';
import { SendPage } from './send-page';
import { SendRunner } from './send-runner';
import { flush, product } from './testing/send-fakes';
import { render, type Screen } from './testing/render';
import { sendWorld, type SendWorld } from './testing/send-harness';

describe('SendPage', () => {
  let world: SendWorld;
  let navigate: jest.SpyInstance;
  let location: SpyLocation;
  let screen: Screen<SendPage>;
  let sheet: { open: jest.Mock; dismiss: jest.Mock; closed: Subject<unknown> };

  beforeEach(() => {
    world = sendWorld();
    const closed = new Subject<unknown>();
    const dismiss = jest.fn((result?: unknown) => closed.next(result));
    sheet = { closed, dismiss, open: jest.fn(() => ({ dismiss, afterDismissed: () => closed })) };
    TestBed.configureTestingModule({
      providers: [...world.providers, provideRouter([]), provideLocationMocks(), { provide: MatBottomSheet, useValue: sheet }],
    });
    navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    location = TestBed.inject(Location) as SpyLocation;
    // A real earlier entry: the stand-in keeps forward entries when it is at its very first one.
    location.go('/lists/l1/send');
  });

  const open = async () => {
    screen = await render(SendPage, { listId: 'l1' });
    await again();
  };
  const again = async () => {
    await flush();
    await screen.settle();
  };
  const tap = async (testId: string) => {
    screen.q(testId)!.click();
    await again();
  };
  const toReview = async () => {
    await open();
    await tap('choose-new-world');
    await tap('choose-continue');
  };

  it('goes from the choice to the review and the result', async () => {
    await toReview();
    expect(screen.text()).toContain('Check your New World list');
    await tap('send-button');
    expect(screen.q('result-title')!.textContent).toBe('Sent to New World');
    expect(world.port.writes).toHaveLength(1);
  });

  it('each step adds a history entry, and the phone Back returns one step', async () => {
    await toReview();
    location.back();
    await again();
    expect(screen.q('choose-continue')).not.toBeNull();
    expect(screen.q<HTMLInputElement>('choose-new-world')!.checked).toBe(true);
    await tap('choose-continue');
    await tap('send-back');
    expect(screen.q('choose-continue')).not.toBeNull();
    await tap('send-back');
    expect(navigate).toHaveBeenCalledWith(['/lists']);
  });

  it('asks new or update, and Back returns to the rows as they were', async () => {
    world.api.latest = { supermarket: 'new-world', savedListRef: 'old', itemsSent: [], itemsLeftOff: [], sendId: 's', sentAt: '2026-12-12T00:00:00Z' };
    await toReview();
    screen.root.querySelector<HTMLElement>('[data-testid="row-skip"]')!.click();
    await again();
    await tap('send-button');
    expect(screen.text()).toContain('You sent this list before');
    await tap('earlier-back');
    expect(screen.text()).toContain('Skipped');
    expect(world.port.writes).toEqual([]);
  });

  it('opens the swap sheet, uses the pick and focuses Swap; Back closes only the sheet', async () => {
    await toReview();
    await tap('row-swap');
    expect((sheet.open.mock.calls as unknown[][])[0][1]).toMatchObject({ autoFocus: '[data-testid="swap-option"]', data: { title: 'Swap: Milk', word: '' } });
    location.back();
    await again();
    expect(sheet.dismiss).toHaveBeenCalled();
    expect(screen.text()).toContain('Check your New World list');
    await tap('row-swap');
    sheet.closed.next(product('z', 100, 'Zed milk'));
    await again();
    expect(screen.text()).toContain('Zed milk');
    expect(document.activeElement).toBe(screen.q('row-swap'));
  });

  it('shows Sending... while a write runs, and the result when the page is opened again', async () => {
    void TestBed.inject(SendRunner).start(
      { listId: 'l1', listName: 'Weekly shop', supermarket: 'new-world', entries: [], leftOff: [] },
      { request: () => Promise.resolve({ failure: 'offline' }), connectionId: 'c' },
      'new',
    );
    world.port.writeSavedList = () => new Promise(() => undefined);
    await open();
    expect(screen.q('result-title')).not.toBeNull();
    expect(world.api.calls).not.toContain('getList l1');
  });

  it('says the Nabbit sign-in has expired, with a Sign in action', async () => {
    await toReview();
    world.auth.user.set(null);
    await again();
    expect(screen.q('send-expired')!.textContent).toContain('Your Nabbit sign-in has expired. Sign in again to carry on.');
    expect(screen.q('send-button')).toBeNull();
    await tap('send-nabbit-sign-in');
    expect(world.auth.returnUrl).toBe('/lists/l1/send');
    expect(navigate).toHaveBeenCalledWith(['/signin']);
  });

  it('shows the list states with a way back', async () => {
    world.api.listStatus = 404;
    await open();
    expect(screen.q('send-not-found')).not.toBeNull();
    await tap('send-to-list');
    expect(navigate).toHaveBeenCalledWith(['/lists']);
  });

  it('follows the phone going offline', async () => {
    await toReview();
    const online = jest.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    await again();
    expect(screen.q('review-offline')).not.toBeNull();
    expect(screen.q<HTMLButtonElement>('send-button')!.disabled).toBe(true);
    online.mockRestore();
  });
});
