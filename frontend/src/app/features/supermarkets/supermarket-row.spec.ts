import { TestBed, type ComponentFixture } from '@angular/core/testing';
import type { ConnectionView } from './connection-service';
import { SupermarketRow } from './supermarket-row';

const view = (over: Partial<ConnectionView> = {}): ConnectionView => ({
  supermarket: 'new-world',
  available: true,
  state: 'not-set-up',
  storeName: null,
  clearPending: false,
  ...over,
});

describe('SupermarketRow', () => {
  let fixture: ComponentFixture<SupermarketRow>;
  const q = (id: string) => (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);
  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';

  async function setup(v: ConnectionView, busy = false) {
    fixture = TestBed.createComponent(SupermarketRow);
    fixture.componentRef.setInput('view', v);
    fixture.componentRef.setInput('busy', busy);
    fixture.detectChanges();
    await fixture.whenStable();
  }

  it('Not set up: says so and offers only Set up', async () => {
    await setup(view());
    expect(q('row-state')!.textContent).toBe('Not set up');
    expect(q('row-setup')).not.toBeNull();
    expect(q('row-disconnect')).toBeNull();
    expect(q('row-change-store')).toBeNull();
  });

  it('Ready: says "Signed in - store" and offers Change store and Disconnect', async () => {
    await setup(view({ state: 'ready', storeName: 'Lincoln' }));
    expect(q('row-state')!.textContent).toBe('Signed in - Lincoln');
    expect(q('row-change-store')).not.toBeNull();
    expect(q('row-disconnect')).not.toBeNull();
    expect(q('row-setup')).toBeNull();
  });

  it('Sign-in expired: says so in words and offers Sign in and Disconnect', async () => {
    await setup(view({ state: 'expired', storeName: 'Lincoln' }));
    expect(q('row-state')!.textContent).toBe('Sign-in expired - Lincoln');
    expect(q('row-sign-in')).not.toBeNull();
    expect(q('row-disconnect')).not.toBeNull();
  });

  it('a failed clear shows the line and Clear choices beside Set up', async () => {
    await setup(view({ clearPending: true }));
    expect(q('row-pending')!.textContent).toBe('Your remembered choices could not be cleared.');
    expect(q('row-clear-choices')).not.toBeNull();
    expect(q('row-setup')).not.toBeNull();
  });

  it('an adapter that is off shows "Not available right now" and no buttons', async () => {
    await setup(view({ available: false }));
    expect(text()).toContain('Not available right now');
    expect((fixture.nativeElement as HTMLElement).querySelectorAll('button').length).toBe(0);
  });

  it('busy: shows a working label and disables every button', async () => {
    await setup(view({ state: 'ready', storeName: 'X', clearPending: true }), true);
    expect(q('row-busy')!.textContent).toBe('Working...');
    for (const b of Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button'))) expect(b.disabled).toBe(true);
  });

  it('buttons name the supermarket for screen readers and emit their event', async () => {
    await setup(view({ supermarket: 'paknsave', state: 'ready', storeName: 'X', clearPending: true }));
    const events: string[] = [];
    fixture.componentInstance.changeStore.subscribe(() => events.push('change'));
    fixture.componentInstance.disconnect.subscribe(() => events.push('disconnect'));
    fixture.componentInstance.clearChoices.subscribe(() => events.push('clear'));
    expect(q('row-change-store')!.getAttribute('aria-label')).toBe("Change store for Pak'nSave");
    q('row-change-store')!.click();
    q('row-disconnect')!.click();
    q('row-clear-choices')!.click();
    expect(events).toEqual(['change', 'disconnect', 'clear']);
  });

  it('Set up and Sign in emit their events', async () => {
    await setup(view());
    const events: string[] = [];
    fixture.componentInstance.setUp.subscribe(() => events.push('setup'));
    q('row-setup')!.click();
    expect(events).toEqual(['setup']);
    TestBed.resetTestingModule();
    await setup(view({ state: 'expired', storeName: 'X' }));
    fixture.componentInstance.signIn.subscribe(() => events.push('signin'));
    q('row-sign-in')!.click();
    expect(events).toEqual(['setup', 'signin']);
  });
});
