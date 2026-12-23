import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { from } from 'rxjs';
import type { SendRecord } from '../../core/api/api.types';
import type { ConnectionAnswer } from '../supermarkets/connection-service';
import type { NativeRequestShape } from '../../core/native/native-request';
import { ReturnNote } from './return-note';
import { SendRunner } from './send-runner';
import { SendSession } from './send-session';
import { deferred, fakeRequest, flush, found, product } from './testing/send-fakes';
import { listItem, ready, sendWorld, view, type SendWorld } from './testing/send-harness';
import type { SearchAnswer, WriteAnswer } from './send-port';

describe('send session', () => {
  let world: SendWorld;
  let session: SendSession;
  let navigate: jest.SpyInstance;

  beforeEach(() => {
    world = sendWorld();
    TestBed.configureTestingModule({ providers: [...world.providers, SendSession] });
    navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    session = TestBed.inject(SendSession);
  });

  const enter = async () => {
    await session.enter('l1');
    await flush();
  };
  const review = async () => {
    await enter();
    session.select('new-world');
    await session.proceed();
    await flush();
  };
  const row = (id: string) => session.rows().find((r) => r.id === id)!;
  const settle = async () => {
    TestBed.tick();
    await flush();
  };

  describe('entering', () => {
    it('reads the list once and offers the choice with nothing selected (D2)', async () => {
      await enter();
      expect(session.phase()).toBe('choose');
      expect(session.selected()).toBeNull();
      expect(session.listName()).toBe('Weekly shop');
      expect(world.api.calls).toEqual(['getList l1']);
    });

    it('says there is nothing to send when every item is checked', async () => {
      world.api.list = { ...world.api.list, items: [listItem('1', 'Milk', { checked: true })] };
      await enter();
      expect(session.phase()).toBe('nothing');
    });

    it('tells a missing list from a failed read', async () => {
      world.api.listStatus = 404;
      await enter();
      expect(session.phase()).toBe('not-found');
      world.api.listStatus = 500;
      await session.retryRead();
      expect(session.phase()).toBe('load-failed');
      world.api.listStatus = 200;
      await session.retryRead();
      expect(session.phase()).toBe('choose');
    });

    it('shows a supermarket as unavailable unless both the connection side and the port say so', async () => {
      world.port.available = false;
      await enter();
      expect(session.views().map((v) => v.available)).toEqual([false, false]);
      session.select('new-world');
      await session.proceed();
      expect(world.access.calls).toEqual([]);
    });
  });

  describe('connecting', () => {
    it('starts set-up with the send address to come back to, and notes it', async () => {
      world.views.list = [view('new-world', 'not-set-up'), view('paknsave')];
      world.access.connections.push({ state: 'not-set-up' });
      await review();
      expect(world.access.calls).toContain('startSetup new-world /lists/l1/send');
      expect(TestBed.inject(ReturnNote).take('l1')).toMatchObject({ supermarket: 'new-world', kind: 'setup' });
    });

    it('goes on to the review when set-up is done', async () => {
      TestBed.inject(ReturnNote).begin('l1', 'paknsave', 'setup', Promise.resolve('done'));
      await enter();
      expect(session.phase()).toBe('review');
      expect(session.supermarket()).toBe('paknsave');
    });

    it('selects the supermarket when set-up was cancelled, or after Change store (D2)', async () => {
      TestBed.inject(ReturnNote).begin('l1', 'paknsave', 'setup', Promise.resolve('cancelled'));
      await enter();
      expect([session.phase(), session.selected()]).toEqual(['choose', 'paknsave']);
      TestBed.inject(ReturnNote).begin('l1', 'new-world', 'change', Promise.resolve('done'));
      await enter();
      expect([session.phase(), session.selected()]).toEqual(['choose', 'new-world']);
      expect(world.access.calls).toEqual([]);
    });

    it('asks to sign in again, then connects; a cancel returns to the list', async () => {
      world.access.connections.push({ state: 'sign-in-needed' });
      await review();
      expect(world.access.calls).toEqual(['getConnection new-world', 'signInAgain new-world', 'getConnection new-world']);
      expect(session.phase()).toBe('review');

      session.back();
      world.access.connections.push({ state: 'sign-in-needed' });
      world.access.signInAnswer = 'cancelled';
      await session.proceed();
      expect(navigate).toHaveBeenCalledWith(['/lists']);
    });

    it('stays on the choice with the shared message when the check cannot finish', async () => {
      world.access.connections.push({ state: 'unavailable', reason: 'unreachable' });
      await review();
      expect(session.phase()).toBe('choose');
      expect(session.chooseMessage()).toContain('Check your internet');
    });
  });

  describe('searching', () => {
    it('searches unchecked items with their amount and a 4 second request limit', async () => {
      world.api.list = { ...world.api.list, items: [listItem('1', 'Milk', { quantity: 2, unit: 'l' })] };
      const limits: unknown[] = [];
      world.access.connections.push({
        ...ready(),
        request: (_req: NativeRequestShape, options?: { limitMs?: number }) => {
          limits.push(options?.limitMs);
          return Promise.resolve({ failure: 'timeout' as const });
        },
      });
      await review();
      expect(world.port.searches.map((s) => [s.term, s.quantity, s.unit])).toEqual([['Milk', 2, 'l']]);
      await world.port.searches[0].request({ method: 'GET', url: '/x', headers: {}, body: '' });
      expect(limits).toEqual([4000]);
      expect(row('1').state).toBe('matched');
      expect(world.announcer.said).toEqual(['Searching your store', '1 items matched']);
    });

    it('offers the remembered product first, searching its name when the first search misses it', async () => {
      world.api.choices.set('Milk', { item: 'Milk', supermarket: 'new-world', productId: 'b', productName: 'Blue milk' });
      world.api.choices.set('Flour', { item: 'Flour', supermarket: 'new-world', productId: 'z', productName: 'Old flour' });
      world.port.script('Milk', found(product('a'), product('b')));
      world.port.script('Flour', found(product('f')));
      world.port.script('Old flour', found(product('y'), product('z')));
      await review();
      expect(row('1')).toMatchObject({ usedBefore: true, product: { productId: 'b' } });
      expect(row('2')).toMatchObject({ usedBefore: true, product: { productId: 'z' } });
      expect(world.port.searches.filter((s) => s.term === 'Old flour')).toHaveLength(1);
    });

    it('carries on without history when it fails, and does not wait past 2 seconds for it', async () => {
      world.api.choiceHangs = true;
      await review();
      expect(world.port.searches).toEqual([]);
      await world.clock.advance(2_000);
      expect(row('1').state).toBe('matched');
    });

    it('retries a slow or unreachable search once, then offers Try again', async () => {
      world.port.script('Milk', { outcome: 'unreachable' });
      await review();
      expect(world.port.searches.filter((s) => s.term === 'Milk')).toHaveLength(2);
      expect(row('1')).toMatchObject({ state: 'failed', timedOut: false });
      world.port.script('Milk', found(product('a')));
      session.retry('1');
      await flush();
      expect(row('1').state).toBe('matched');
      expect(world.announcer.said).toContain('Searching for Milk');
      expect(world.announcer.said).toContain('Milk: Product a');
    });

    it('gives a row 10 seconds, then fails it and ignores the late answer', async () => {
      const slow = deferred<SearchAnswer>();
      world.port.script('Milk', slow.promise);
      await review();
      await world.clock.advance(10_000);
      expect(row('1')).toMatchObject({ state: 'failed', timedOut: true });
      expect(world.announcer.said).toContain('Milk: this is taking too long. Try again is available.');
      slow.resolve(found(product('late')));
      await flush();
      expect(row('1').state).toBe('failed');
    });

    it('never replaces the user choice with a late answer (D3)', async () => {
      const slow = deferred<SearchAnswer>();
      world.port.script('Milk', slow.promise);
      await review();
      session.choose('1', product('mine'));
      slow.resolve(found(product('late')));
      await flush();
      expect(row('1').product!.productId).toBe('mine');
    });

    it('shows one sign-in dialog however many searches answer signed out, keeps rows and carries on', async () => {
      world.port.script('Milk', { outcome: 'signed-out' }, found(product('a')));
      world.port.script('Flour', { outcome: 'signed-out' }, found(product('f')));
      await review();
      await flush();
      expect(world.access.count('markSignedOut')).toBe(1);
      expect(world.access.count('signInAgain')).toBe(1);
      expect(session.rows().map((r) => r.state)).toEqual(['matched', 'matched']);
    });

    it('stops everything when the supermarket has changed; nothing was sent', async () => {
      world.port.script('Milk', { outcome: 'changed' });
      await review();
      expect(session.phase()).toBe('changed');
      await session.send();
      expect(world.port.writes).toEqual([]);
    });

    it('shows results are delayed while paused after a rate limit', async () => {
      world.port.script('Milk', { outcome: 'rate-limited', retryAfter: 3 }, found(product('a')));
      await review();
      expect(session.delayed()).toBe(true);
      await world.clock.advance(3_000);
      expect(session.delayed()).toBe(false);
      expect(row('1').state).toBe('matched');
    });

    it('a new word searches again through the queue, and reports when nothing can be read', async () => {
      await review();
      world.port.script('oat milk', found(product('o')));
      await expect(session.searchWord('1', '  oat milk ')).resolves.toEqual({ products: [product('o')] });
      await expect(session.searchWord('1', '   ')).resolves.toBeNull();
      world.port.script('bad', { outcome: 'unreachable' });
      await expect(session.searchWord('1', 'bad')).resolves.toEqual({ message: "Couldn't search. Try again." });
    });

    it('fails a row, rather than leaving it searching, when no fresh connection can be had', async () => {
      world.port.script('Milk', { outcome: 'unreachable' });
      world.port.writeAnswers.push({ outcome: 'unreachable', itemsSaved: 0 });
      await review();
      await session.send();
      world.access.connections.push({ state: 'unavailable', reason: 'unreachable' });
      session.retry('1');
      await flush();
      expect(row('1').state).toBe('failed');
      expect(session.reviewMessage()).toContain('Check your internet');
    });

    it('fails the unfinished rows when the connection cannot be had after signing in again', async () => {
      world.port.script('Milk', { outcome: 'signed-out' });
      world.access.connections.push(ready(), { state: 'unavailable', reason: 'unreachable' });
      await review();
      await flush();
      expect(row('1').state).toBe('failed');
    });

    it('keeps rows for the same supermarket and clears them for the other one', async () => {
      await review();
      session.skip('1');
      session.back();
      await session.proceed();
      await flush();
      expect(row('1').state).toBe('skipped');
      expect(world.port.searches).toHaveLength(2);
      session.back();
      session.select('paknsave');
      await session.proceed();
      await flush();
      expect(row('1').state).toBe('matched');
      expect(world.port.searches).toHaveLength(4);
    });

    it('drops kept rows on Change store and clears the note when no page opened', async () => {
      await review();
      session.skip('1');
      session.back();
      const changing = session.changeStore('new-world');
      world.access.setup.resolve('cancelled');
      await changing;
      expect(TestBed.inject(ReturnNote).take('l1')).toBeNull();
      await session.proceed();
      await flush();
      expect(row('1').state).toBe('matched');
    });

    it('stops searching and writes nothing once the Nabbit sign-in is gone', async () => {
      const slow = deferred<SearchAnswer>();
      world.port.script('Milk', slow.promise);
      await review();
      world.auth.user.set(null);
      await settle();
      slow.resolve(found(product('late')));
      await flush();
      expect(session.expired()).toBe(true);
      expect(row('1').state).toBe('searching');
      await session.send();
      expect(world.port.writes).toEqual([]);
    });
  });

  describe('sending', () => {
    it('writes a new list when there is no earlier one', async () => {
      await review();
      await session.send();
      expect(world.port.writes.map((w) => w.mode)).toEqual(['new']);
      expect(session.sent()).toMatchObject({ kind: 'all-saved' });
      expect(world.api.calls.filter((c) => c.startsWith('saveChoice'))).toHaveLength(2);
    });

    it('saves no choice before Send, and none for a skipped row (D5)', async () => {
      await review();
      expect(world.api.savedChoices).toEqual([]);
      session.skip('1');
      await session.send();
      expect(world.api.savedChoices.map((c) => c.item)).toEqual(['Flour']);
      expect(world.api.records[0].send.itemsLeftOff).toEqual([{ itemId: '1', name: 'Milk' }]);
    });

    it('asks new or update when an earlier list is recorded, and updates it when chosen', async () => {
      world.api.latest = { supermarket: 'new-world', savedListRef: 'old', itemsSent: [], itemsLeftOff: [], sendId: 's', sentAt: '2026-12-12T00:00:00Z' };
      await review();
      await session.send();
      expect(session.phase()).toBe('earlier');
      expect(world.port.writes).toEqual([]);
      session.back();
      expect(session.phase()).toBe('review');
      await session.send();
      await session.answerEarlier('update');
      expect(world.port.writes.map((w) => w.mode)).toEqual([{ update: 'old' }]);
    });

    it('writes nothing when it cannot check for an earlier list, and can try again', async () => {
      world.api.latestFails = true;
      await review();
      await session.send();
      expect(session.cannotCheck()).toBe(true);
      expect(world.port.writes).toEqual([]);
      world.api.latestFails = false;
      await session.send();
      expect(world.port.writes).toHaveLength(1);
    });

    it('sends once for a double tap', async () => {
      await review();
      await Promise.all([session.send(), session.send()]);
      expect(world.port.writes).toHaveLength(1);
    });

    it('says a send is still running when the runner refuses', async () => {
      const write = deferred<WriteAnswer>();
      world.port.writeAnswers.push(write.promise);
      void TestBed.inject(SendRunner).start(
        { listId: 'other', listName: 'Other', supermarket: 'paknsave', entries: [], leftOff: [] },
        { request: fakeRequest, connectionId: 'c' },
        'new',
      );
      await review();
      await session.send();
      expect(session.reviewMessage()).toBe('A send is still running. Try again when it has finished.');
    });

    it('returns to the review with rows kept and the reason when nothing was begun, and asks a fresh connection next time', async () => {
      world.port.writeAnswers.push({ outcome: 'unreachable', itemsSaved: 0 });
      await review();
      session.skip('2');
      await session.send();
      await flush();
      expect(session.phase()).toBe('review');
      expect(session.sent()).toBeNull();
      expect(row('2').state).toBe('skipped');
      expect(session.reviewMessage()).toContain('Check your internet');
      await session.send();
      expect(world.access.count('getConnection')).toBe(2);
      expect(world.port.writes).toHaveLength(2);
    });

    it('shows the changed message when the write could not be read and nothing was begun', async () => {
      world.port.writeAnswers.push({ outcome: 'changed', itemsSaved: 0 });
      await review();
      await session.send();
      await flush();
      expect(session.phase()).toBe('changed');
    });

    it('does not send while offline, or with nothing matched', async () => {
      await review();
      session.online.set(false);
      await session.send();
      session.online.set(true);
      session.skip('1');
      session.skip('2');
      await session.send();
      expect(world.port.writes).toEqual([]);
    });

    it('does not write when the page is left during the check', async () => {
      await review();
      const sending = session.send();
      session.destroy();
      await sending;
      expect(world.port.writes).toEqual([]);
    });

    const holdCheck = () => {
      const check = deferred<SendRecord>();
      jest.spyOn(world.api, 'latestSend').mockReturnValueOnce(from(check.promise));
      return check;
    };
    const earlierList: SendRecord = {
      supermarket: 'new-world',
      savedListRef: 'old',
      itemsSent: [],
      itemsLeftOff: [],
      sendId: 's',
      sentAt: '2026-12-12T00:00:00Z',
    };
    const noEarlierList = new HttpErrorResponse({ status: 404 });

    it.each<[string, (check: ReturnType<typeof holdCheck>) => void]>([
      ['finds no earlier list', (check) => check.reject(noEarlierList)],
      ['finds an earlier list', (check) => check.resolve(earlierList)],
      ['fails', (check) => check.reject(new HttpErrorResponse({ status: 500 }))],
    ])('Back during the check cancels the send when the check then %s', async (_name, settleCheck) => {
      await review();
      const check = holdCheck();
      const sending = session.send();
      session.back();
      expect(session.checking()).toBe(false);
      settleCheck(check);
      await sending;
      expect(world.port.writes).toEqual([]);
      expect(session.phase()).toBe('choose');
      expect([session.earlier(), session.cannotCheck()]).toEqual([null, false]);
    });

    it('switching supermarket during the check drops the earlier send', async () => {
      await review();
      const check = holdCheck();
      const sending = session.send();
      session.back();
      session.select('paknsave');
      await session.proceed();
      await flush();
      check.resolve(earlierList);
      await sending;
      expect(world.port.writes).toEqual([]);
      expect([session.phase(), session.supermarket(), session.earlier()]).toEqual(['review', 'paknsave', null]);
      await session.send();
      expect(world.port.writes.map((w) => [w.supermarket, w.mode])).toEqual([['paknsave', 'new']]);
    });

    it('an abandoned check does not release or overtake the send that follows it', async () => {
      await review();
      const first = holdCheck();
      const abandoned = session.send();
      session.back();
      await session.proceed();
      const second = holdCheck();
      const sending = session.send();
      first.reject(noEarlierList);
      await abandoned;
      expect(world.port.writes).toEqual([]);
      expect(session.checking()).toBe(true);
      second.reject(noEarlierList);
      await sending;
      expect(world.port.writes).toHaveLength(1);
    });

    it('writes nothing when a search answers changed during the check', async () => {
      world.port.script('Milk', { outcome: 'unreachable' });
      await review();
      const check = holdCheck();
      const sending = session.send();
      world.port.script('Milk', { outcome: 'changed' });
      session.retry('1');
      await flush();
      check.reject(noEarlierList);
      await sending;
      expect(world.port.writes).toEqual([]);
      expect([session.phase(), session.checking()]).toEqual(['changed', false]);
    });

    it.each<[string, ConnectionAnswer]>([
      ['is ready', ready('late')],
      ['needs a sign-in', { state: 'sign-in-needed' }],
      ['is unavailable', { state: 'unavailable', reason: 'unreachable' }],
    ])('Back while the send is getting a connection that %s writes nothing', async (_name, answer) => {
      world.port.writeAnswers.push({ outcome: 'unreachable', itemsSaved: 0 });
      await review();
      await session.send();
      const connecting = deferred<ConnectionAnswer>();
      jest.spyOn(world.access, 'getConnection').mockReturnValueOnce(connecting.promise);
      const sending = session.send();
      await flush();
      session.back();
      connecting.resolve(answer);
      await sending;
      expect(world.port.writes).toHaveLength(1);
      expect([session.phase(), session.checking(), session.reviewMessage()]).toEqual(['choose', false, '']);
      expect(world.access.count('signInAgain')).toBe(0);
    });

    it('finishes and records a write that had already started when Back is used', async () => {
      const write = deferred<WriteAnswer>();
      world.port.writeAnswers.push(write.promise);
      await review();
      const sending = session.send();
      await flush();
      session.back();
      write.resolve({ outcome: 'ok', itemsSaved: 2, savedListRef: 'r' });
      await sending;
      expect(world.api.records).toHaveLength(1);
      expect(session.sent()).toMatchObject({ kind: 'all-saved', recordFailed: false });
    });

    it('drops a finished result when the page is left', async () => {
      await review();
      await session.send();
      session.destroy();
      expect(TestBed.inject(SendRunner).stateFor('l1')).toBeNull();
    });
  });
});
