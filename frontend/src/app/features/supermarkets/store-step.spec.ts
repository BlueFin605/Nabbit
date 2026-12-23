import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { StoreStep } from './store-step';

const stores = [
  { storeId: 's1', storeName: 'New World Metro' },
  { storeId: 's2', storeName: 'New World Lincoln' },
  { storeId: 's3', storeName: 'Another Place' },
];

describe('StoreStep', () => {
  let fixture: ComponentFixture<StoreStep>;
  const root = () => fixture.nativeElement as HTMLElement;
  const q = (id: string) => root().querySelector<HTMLElement>(`[data-testid="${id}"]`);
  const options = () => Array.from(root().querySelectorAll<HTMLInputElement>('[data-testid="store-option"]'));

  async function setup(inputs: Record<string, unknown> = {}) {
    fixture = TestBed.createComponent(StoreStep);
    fixture.componentRef.setInput('stores', stores);
    for (const [k, v] of Object.entries(inputs)) fixture.componentRef.setInput(k, v);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('is locked until step 1 is done and says "Sign in first" as text (AC3.1.1)', async () => {
    await setup({ locked: true });
    expect(q('store-locked')!.textContent).toBe('Sign in first');
    expect(options().length).toBe(0);
  });

  it('shows "Loading stores" while the list loads', async () => {
    await setup({ loading: true });
    expect(q('store-loading')!.textContent).toBe('Loading stores');
    expect(q('store-loading')!.getAttribute('role')).toBe('status');
  });

  it('shows the empty view with Try again, different from the error view', async () => {
    await setup({ stores: [] });
    expect(q('store-empty')!.textContent).toBe('No stores found for this account');
    expect(q('store-error')).toBeNull();
    let retried = 0;
    fixture.componentInstance.retry.subscribe(() => retried++);
    q('store-retry')!.click();
    expect(retried).toBe(1);
  });

  it('shows the error view with its message and Try again', async () => {
    await setup({ error: { message: 'The supermarket took too long. Nothing was saved.', action: 'try-again' } });
    expect(q('store-error')!.textContent).toBe('The supermarket took too long. Nothing was saved.');
    expect(q('store-retry')).not.toBeNull();
    expect(options().length).toBe(0);
  });

  it('offers Sign in when the answer was "signed out"', async () => {
    await setup({ error: { message: 'Your sign-in has expired. Nothing was sent.', action: 'sign-in' } });
    let n = 0;
    fixture.componentInstance.signIn.subscribe(() => n++);
    q('store-sign-in')!.click();
    expect(n).toBe(1);
    expect(q('store-retry')).toBeNull();
  });

  it('lists the stores as plain text and filters on the phone ignoring case and spacing', async () => {
    await setup();
    expect(options().length).toBe(3);
    const search = q('store-search') as HTMLInputElement;
    search.value = 'NEWWORLD';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(options().length).toBe(2);
    search.value = 'zzz';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(q('store-no-match')!.textContent).toBe('No stores match');
  });

  it('keeps Done disabled until one store is chosen, then emits choose and done', async () => {
    await setup();
    expect((q('store-done') as HTMLButtonElement).disabled).toBe(true);
    const chosen: string[] = [];
    let done = 0;
    fixture.componentInstance.choose.subscribe((id) => chosen.push(id));
    fixture.componentInstance.done.subscribe(() => done++);
    options()[1].click();
    expect(chosen).toEqual(['s2']);
    fixture.componentRef.setInput('selectedStoreId', 's2');
    fixture.detectChanges();
    expect((q('store-done') as HTMLButtonElement).disabled).toBe(false);
    q('store-done')!.click();
    expect(done).toBe(1);
  });

  it('marks the current store in words and shows a busy label while saving', async () => {
    await setup({ currentStoreId: 's1', selectedStoreId: 's1', busy: true });
    expect(root().textContent).toContain('New World Metro (current store)');
    expect(q('store-done')!.textContent.trim()).toBe('Saving...');
    expect((q('store-done') as HTMLButtonElement).disabled).toBe(true);
  });
});
