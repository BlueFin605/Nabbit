import { ChangedMessage } from './changed-message';
import { render } from './testing/render';

describe('ChangedMessage (S9)', () => {
  const open = (writeBegan: boolean) => render(ChangedMessage, { label: 'New World', writeBegan });

  it('says nothing was sent when no write began', async () => {
    const s = await open(false);
    expect(s.root.querySelector('h1')!.textContent).toBe('New World has changed');
    expect(s.q('changed-message')!.textContent).toContain('nothing was sent');
  });

  it('says something was sent when a write had begun', async () => {
    const s = await open(true);
    expect(s.q('changed-message')!.textContent).toContain('Something was sent');
    expect(s.text()).not.toContain('nothing was sent');
  });

  it('offers search links and Close, and no retry', async () => {
    const s = await open(false);
    const seen: string[] = [];
    s.fixture.componentInstance.searchLinks.subscribe(() => seen.push('links'));
    s.fixture.componentInstance.closed.subscribe(() => seen.push('close'));
    s.q('changed-search-links')!.click();
    s.q('changed-close')!.click();
    expect(seen).toEqual(['links', 'close']);
    expect(s.root.querySelectorAll('button')).toHaveLength(2);
  });

  it('takes focus on its heading', async () => {
    const s = await open(false);
    expect(document.activeElement).toBe(s.root.querySelector('h1'));
  });
});
