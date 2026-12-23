import { ChooseSupermarket } from './choose-supermarket';
import type { Choice } from './send-session';
import { render } from './testing/render';

const choices: Choice[] = [
  { supermarket: 'new-world', label: 'New World', available: true, state: 'ready', storeName: 'Metro' },
  { supermarket: 'paknsave', label: "Pak'nSave", available: true, state: 'not-set-up', storeName: null },
];

describe('ChooseSupermarket (S3)', () => {
  const open = (inputs: Record<string, unknown> = {}) => render(ChooseSupermarket, { listName: 'Weekly shop', choices, ...inputs });

  it('names the list, focuses the heading, selects nothing and disables Continue (D2)', async () => {
    const s = await open();
    const heading = s.root.querySelector('h1')!;
    expect(heading.textContent).toBe('Send "Weekly shop" to');
    expect(document.activeElement).toBe(heading);
    expect([...s.root.querySelectorAll<HTMLInputElement>('input')].some((i) => i.checked)).toBe(false);
    expect(s.q<HTMLButtonElement>('choose-continue')!.disabled).toBe(true);
  });

  it('shows the store or "Not set up", with Change store only for a set-up supermarket', async () => {
    const s = await open();
    expect(s.text()).toContain('Signed in - Metro');
    expect(s.text()).toContain('Not set up');
    expect(s.q('change-store-new-world')!.getAttribute('aria-label')).toBe('Change store for New World');
    expect(s.q('change-store-paknsave')).toBeNull();
  });

  it('cannot select an unavailable supermarket, and says so in words', async () => {
    const s = await open({ choices: [{ ...choices[0], available: false }, choices[1]], selected: 'new-world' });
    expect(s.q<HTMLInputElement>('choose-new-world')!.disabled).toBe(true);
    expect(s.text()).toContain('Not available right now');
    expect(s.q<HTMLButtonElement>('choose-continue')!.disabled).toBe(true);
    expect(s.q('change-store-new-world')).toBeNull();
  });

  it('emits the pick, Continue, Change store and search links', async () => {
    const s = await open({ selected: 'new-world' });
    const seen: string[] = [];
    const c = s.fixture.componentInstance;
    c.picked.subscribe((v) => seen.push(`picked ${v}`));
    c.proceed.subscribe(() => seen.push('proceed'));
    c.changeStore.subscribe((v) => seen.push(`change ${v}`));
    c.searchLinks.subscribe(() => seen.push('links'));
    s.q('choose-paknsave')!.click();
    s.q('choose-continue')!.click();
    s.q('change-store-new-world')!.click();
    s.q('choose-search-links')!.click();
    expect(seen).toEqual(['picked paknsave', 'proceed', 'change new-world', 'links']);
  });

  it('shows the message politely, and an expired sign-in', async () => {
    const s = await open({ message: 'No connection.', choices: [{ ...choices[0], state: 'expired' }] });
    expect(s.q('choose-message')!.getAttribute('aria-live')).toBe('polite');
    expect(s.q('choose-message')!.textContent).toContain('No connection.');
    expect(s.text()).toContain('Sign-in expired - Metro');
  });
});
