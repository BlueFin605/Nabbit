import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { ReturnNote } from './return-note';

@Component({ selector: 'app-blank', template: '' })
class Blank {}

describe('return note', () => {
  let note: ReturnNote;
  let router: Router;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: 'lists', component: Blank },
          { path: 'lists/:listId/send', component: Blank },
          { path: 'supermarkets/:supermarket/setup', component: Blank },
        ]),
      ],
    });
    note = TestBed.inject(ReturnNote);
    router = TestBed.inject(Router);
  });

  const begin = () => note.begin('l1', 'new-world', 'setup', Promise.resolve('done'));

  it('gives the note for its list once', async () => {
    begin();
    const taken = note.take('l1');
    expect(taken).toMatchObject({ supermarket: 'new-world', kind: 'setup' });
    await expect(taken!.answer).resolves.toBe('done');
    expect(note.take('l1')).toBeNull();
  });

  it('gives nothing for another list, and nothing when none was made', () => {
    expect(note.take('l1')).toBeNull();
    begin();
    expect(note.take('l2')).toBeNull();
    expect(note.take('l1')).toBeNull();
  });

  it('is kept on the set-up page and on coming back to this send page', async () => {
    begin();
    await router.navigateByUrl('/supermarkets/new-world/setup');
    await router.navigateByUrl('/lists/l1/send');
    expect(note.take('l1')).not.toBeNull();
  });

  it('is cleared by going anywhere else', async () => {
    for (const url of ['/lists', '/lists/l2/send', '/supermarkets/paknsave/setup']) {
      begin();
      await router.navigateByUrl(url);
      expect(note.take('l1')).toBeNull();
    }
  });

  it('can be cleared when nothing was opened', () => {
    begin();
    note.clear();
    expect(note.take('l1')).toBeNull();
  });
});
