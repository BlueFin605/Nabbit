import { LiveAnnouncer } from '@angular/cdk/a11y';
import { TestBed } from '@angular/core/testing';
import { DUPLICATE_WARNING, SendResult, supermarketSite } from './send-result';
import type { SendState } from './send-runner';
import { product } from './testing/send-fakes';
import { FakeAnnouncer } from './testing/send-harness';
import { render } from './testing/render';

const state = (extra: Partial<SendState> = {}): SendState => ({
  ownerId: 'user-1',
  listId: 'l1',
  listName: 'Weekly shop',
  supermarket: 'new-world',
  entries: [
    { product: product('a'), items: [{ itemId: '1', name: 'Milk' }] },
    { product: product('b'), items: [{ itemId: '2', name: 'Flour' }] },
  ],
  leftOff: [{ itemId: '3', name: 'Salt (to taste)' }],
  status: 'done',
  kind: 'all-saved',
  reason: 'ok',
  signInNeeded: false,
  savedListRef: 'r',
  itemsSaved: 2,
  choicesFailed: false,
  recordFailed: false,
  message: '',
  ...extra,
});

describe('SendResult (S8)', () => {
  let announcer: FakeAnnouncer;

  async function open(extra: Partial<SendState> = {}) {
    announcer = new FakeAnnouncer();
    TestBed.configureTestingModule({ providers: [{ provide: LiveAnnouncer, useValue: announcer }] });
    return render(SendResult, { state: state(extra) });
  }

  const actions = (root: HTMLElement) =>
    [...root.querySelectorAll('button, a')].map((b) => b.textContent.trim());

  it('success names the supermarket and list, counts items, lists those left off and offers the site', async () => {
    const s = await open();
    expect(s.q('result-title')!.textContent).toBe('Sent to New World');
    expect(s.q('result-count')!.textContent).toBe('2 items are on your list');
    expect(s.text()).toContain('"Weekly shop" in the New World app');
    expect(s.q('result-not-sent')!.textContent).toContain('Salt (to taste)');
    expect(actions(s.root)).toEqual(['Open New World', 'Back to list']);
    const link = s.q<HTMLAnchorElement>('result-open')!;
    expect([link.getAttribute('href'), link.target, link.rel]).toEqual([supermarketSite('new-world'), '_blank', 'noopener noreferrer']);
    expect(announcer.said).toEqual(['Sent to New World']);
  });

  it('part saved never claims success and offers Try again', async () => {
    const s = await open({ kind: 'part-saved', reason: 'unreachable', itemsSaved: 1 });
    expect(s.q('result-title')!.textContent).toBe('Only part of your list was saved');
    expect(s.q('result-count')!.textContent).toBe('1 of 2 items are on your New World list. 1 were not saved.');
    expect(s.q('result-reason')!.textContent).toContain("can't be reached");
    expect(actions(s.root)).toEqual(['Try again', 'Back to list']);
    expect(s.text()).not.toContain('Sent to');
  });

  it('says when the list was created but nothing saved, and offers no retry after a refusal', async () => {
    const s = await open({ kind: 'part-saved', reason: 'refused', itemsSaved: 0 });
    expect(s.q('result-count')!.textContent).toBe('The list was created but nothing was saved.');
    expect(actions(s.root)).toEqual(['Back to list']);
  });

  it('signed out offers Sign in first, then Try again', async () => {
    const s = await open({ kind: 'part-saved', reason: 'signed-out', itemsSaved: 1, signInNeeded: true });
    expect(s.q('result-reason')!.textContent).toBe('Your sign-in has expired.');
    expect(actions(s.root)).toEqual(['Sign in', 'Back to list']);
    s.fixture.componentRef.setInput('state', state({ kind: 'part-saved', reason: 'signed-out', itemsSaved: 1 }));
    await s.settle();
    expect(actions(s.root)).toEqual(['Try again', 'Back to list']);
  });

  it('a changed reply after writing shows the changed message with no retry', async () => {
    const s = await open({ kind: 'part-saved', reason: 'changed', itemsSaved: 1 });
    expect(s.q('changed-message')!.textContent).toContain('Something was sent');
    expect(actions(s.root)).toEqual(['Open search links', 'Close']);
  });

  it('unknown warns about a second list', async () => {
    const s = await open({ kind: 'unknown', reason: 'too-slow' });
    expect(s.text()).toContain('Some items may have been saved. Check the supermarket app before trying again.');
    expect(s.q('result-duplicate')!.textContent).toBe(DUPLICATE_WARNING);
    expect(actions(s.root)).toEqual(['Back to list']);
  });

  it('a failed record keeps the result, warns and offers to record again; a failed choice is said', async () => {
    const s = await open({ recordFailed: true, choicesFailed: true, message: 'Sign in to New World and try again.' });
    expect(s.q('result-title')!.textContent).toBe('Sent to New World');
    expect(s.q('result-record-failed')!.textContent).toContain("Nabbit couldn't record this send");
    expect(s.q('result-record-failed')!.textContent).toContain(DUPLICATE_WARNING);
    expect(s.q('result-choices-failed')).not.toBeNull();
    expect(s.q('result-message')!.textContent).toContain('Sign in to New World');
    let retries = 0;
    s.fixture.componentInstance.retryRecord.subscribe(() => retries++);
    s.q('result-record-retry')!.click();
    expect(retries).toBe(1);
  });

  it('list gone offers a new list or Back; nothing begun offers Start again', async () => {
    const s = await open({ kind: 'list-gone', reason: 'list-gone' });
    expect(s.q('result-title')!.textContent).toBe('That list no longer exists at New World');
    expect(actions(s.root)).toEqual(['Create new list', 'Back']);
    s.fixture.componentRef.setInput('state', state({ kind: 'nothing-begun', reason: 'unreachable' }));
    await s.settle();
    expect(s.q('result-reason')!.textContent).toContain('Check your internet');
    expect(actions(s.root)).toEqual(['Start again', 'Back to list']);
  });
});
