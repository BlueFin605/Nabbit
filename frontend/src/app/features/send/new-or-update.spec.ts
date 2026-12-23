import { NewOrUpdate, type EarlierChoice } from './new-or-update';
import { render } from './testing/render';

describe('NewOrUpdate (S7)', () => {
  const open = () => render(NewOrUpdate, { listName: 'Weekly shop', sentAt: '2026-12-12T01:00:00Z' });

  it('names the earlier list and its date, with neither selected and Send disabled', async () => {
    const s = await open();
    expect(s.root.querySelector('h1')!.textContent).toBe('You sent this list before');
    expect(s.text()).toMatch(/Update "Weekly shop" from 1[23] Dec/);
    expect([...s.root.querySelectorAll<HTMLInputElement>('input')].some((i) => i.checked)).toBe(false);
    expect(s.q<HTMLButtonElement>('earlier-send')!.disabled).toBe(true);
    expect(document.activeElement).toBe(s.root.querySelector('h1'));
  });

  it.each<[string, EarlierChoice]>([
    ['earlier-new', 'new'],
    ['earlier-update', 'update'],
  ])('sends the choice made with %s', async (id, expected) => {
    const s = await open();
    const seen: EarlierChoice[] = [];
    s.fixture.componentInstance.chosen.subscribe((v) => seen.push(v));
    s.q(id)!.click();
    await s.settle();
    s.q('earlier-send')!.click();
    expect(seen).toEqual([expected]);
  });

  it('goes back', async () => {
    const s = await open();
    let back = 0;
    s.fixture.componentInstance.backed.subscribe(() => back++);
    s.q('earlier-back')!.click();
    expect(back).toBe(1);
  });

  it('disables both buttons while sending', async () => {
    const s = await open();
    s.fixture.componentRef.setInput('sending', true);
    await s.settle();
    expect(s.q<HTMLButtonElement>('earlier-send')!.disabled).toBe(true);
    expect(s.q<HTMLButtonElement>('earlier-back')!.disabled).toBe(true);
  });
});
