import { SendBar } from './send-bar';
import { render } from './testing/render';

describe('SendBar', () => {
  const open = (state: string, count = 8, leftOff = 2) => render(SendBar, { state, count, leftOff });
  const button = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('[data-testid="send-button"]')!;

  it('says how many are sent and left off, and sends', async () => {
    const s = await open('ready');
    expect(button(s.root).textContent.trim()).toBe('Send 8 items');
    expect(s.q('send-left-off')!.textContent).toBe('2 items will be left off');
    let sent = 0;
    s.fixture.componentInstance.send.subscribe(() => sent++);
    button(s.root).click();
    expect(sent).toBe(1);
  });

  it('uses the singular for one, and hides the left-off line for none', async () => {
    const s = await open('ready', 1, 1);
    expect(button(s.root).textContent.trim()).toBe('Send 1 item');
    expect(s.q('send-left-off')!.textContent).toBe('1 item will be left off');
    s.fixture.componentRef.setInput('leftOff', 0);
    await s.settle();
    expect(s.q('send-left-off')).toBeNull();
  });

  it('is disabled while searching and while sending', async () => {
    const s = await open('counting');
    expect([button(s.root).disabled, button(s.root).textContent.trim()]).toEqual([true, 'Searching...']);
    expect(s.q('send-left-off')).toBeNull();
    s.fixture.componentRef.setInput('state', 'sending');
    await s.settle();
    expect([button(s.root).disabled, button(s.root).textContent.trim()]).toEqual([true, 'Sending...']);
  });

  it('is disabled offline', async () => {
    const s = await open('offline');
    expect(button(s.root).disabled).toBe(true);
  });

  it('offers search links when there is nothing to send', async () => {
    const s = await open('nothing', 0, 3);
    expect([button(s.root).disabled, button(s.root).textContent.trim()]).toEqual([true, 'Nothing to send']);
    let links = 0;
    s.fixture.componentInstance.searchLinks.subscribe(() => links++);
    s.q('send-search-links')!.click();
    expect(links).toBe(1);
  });
});
