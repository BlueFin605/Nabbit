import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { ConnectionService, type ConnectionAnswer } from './connection-service';
import { SupermarketAccess } from './supermarket-access';

describe('SupermarketAccess', () => {
  let access: SupermarketAccess;
  let service: { getConnection: jest.Mock; markSignedOut: jest.Mock };
  let dialogOpen: jest.Mock;
  let dialogAnswer: string | undefined;
  let snackOpen: jest.Mock;
  let navigate: jest.Mock;
  let navigateByUrl: jest.Mock;

  const ready: ConnectionAnswer = { state: 'ready', storeId: 's', storeName: 'S', connectionId: 'id', request: jest.fn() };

  function setup(answers: ConnectionAnswer[]) {
    const queue = [...answers];
    service = { getConnection: jest.fn(() => Promise.resolve(queue.shift() ?? ready)), markSignedOut: jest.fn(() => Promise.resolve()) };
    dialogOpen = jest.fn(() => ({ afterClosed: () => of(dialogAnswer) }));
    snackOpen = jest.fn();
    navigate = jest.fn(() => Promise.resolve(true));
    navigateByUrl = jest.fn(() => Promise.resolve(true));
    TestBed.configureTestingModule({
      providers: [
        { provide: ConnectionService, useValue: service },
        { provide: MatDialog, useValue: { open: dialogOpen } },
        { provide: MatSnackBar, useValue: { open: snackOpen } },
        { provide: Router, useValue: { navigate, navigateByUrl } },
      ],
    });
    access = TestBed.inject(SupermarketAccess);
  }

  it('passes the read side straight to the connection service', async () => {
    setup([{ state: 'not-set-up' }]);
    expect(await access.getConnection('new-world')).toEqual({ state: 'not-set-up' });
    await access.markSignedOut('new-world', 'id');
    expect(service.markSignedOut).toHaveBeenCalledWith('new-world', 'id');
  });

  it('startSetup opens the set-up route and answers done when the page finishes, going back to the address the caller gave', async () => {
    setup([]);
    const result = access.startSetup('paknsave', '/somewhere');
    expect(navigate).toHaveBeenCalledWith(['/supermarkets', 'paknsave', 'setup']);
    expect(access.setupRequest('paknsave')).toEqual({ mode: 'new', returnTo: '/somewhere' });
    access.finishPage('paknsave', 'done');
    expect(await result).toBe('done');
    expect(navigateByUrl).toHaveBeenCalledWith('/somewhere', { replaceUrl: true });
    expect(access.takeAnnouncement()).toBe("Pak'nSave set up");
    expect(access.takeAnnouncement()).toBeNull();
  });

  it('answers cancelled on Back and does not announce', async () => {
    setup([]);
    const result = access.startSetup('new-world');
    access.finishPage('new-world', 'cancelled');
    expect(await result).toBe('cancelled');
    expect(navigateByUrl).toHaveBeenCalledWith('/supermarkets', { replaceUrl: true });
    expect(access.takeAnnouncement()).toBeNull();
  });

  it('answers cancelled without navigating when the page is closed some other way', async () => {
    setup([]);
    const result = access.startSetup('new-world');
    access.abandonPage('new-world');
    expect(await result).toBe('cancelled');
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('a page opened by address alone is a plain set-up that returns to the Supermarkets screen', () => {
    setup([]);
    expect(access.setupRequest('new-world')).toEqual({ mode: 'new', returnTo: '/supermarkets' });
  });

  it('changeStore checks first and opens step 2 only when ready', async () => {
    setup([ready]);
    const result = access.changeStore('new-world');
    await Promise.resolve();
    await Promise.resolve();
    expect(access.setupRequest('new-world').mode).toBe('store-only');
    access.finishPage('new-world', 'done');
    expect(await result).toBe('done');
  });

  it('changeStore on an expired sign-in runs sign in again first, and stops if that is cancelled', async () => {
    setup([{ state: 'sign-in-needed' }]);
    dialogAnswer = 'cancelled';
    expect(await access.changeStore('new-world')).toBe('cancelled');
    expect(dialogOpen).toHaveBeenCalledTimes(1);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('changeStore after signing in again checks once more and then opens step 2', async () => {
    setup([{ state: 'sign-in-needed' }, ready]);
    dialogAnswer = 'signed-in';
    const result = access.changeStore('new-world');
    await new Promise((r) => setTimeout(r, 0));
    expect(service.getConnection).toHaveBeenCalledTimes(2);
    expect(access.setupRequest('new-world').mode).toBe('store-only');
    access.abandonPage('new-world');
    expect(await result).toBe('cancelled');
  });

  it('changeStore that cannot finish the check shows the fixed message and changes nothing', async () => {
    setup([{ state: 'unavailable', reason: 'too-slow' }]);
    expect(await access.changeStore('new-world')).toBe('cancelled');
    expect(snackOpen).toHaveBeenCalledWith('The supermarket took too long. Nothing was saved.', 'Close');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('signInAgain answers what the dialog closed with, and cancelled when it closed with nothing', async () => {
    setup([]);
    dialogAnswer = 'signed-in';
    expect(await access.signInAgain('new-world')).toBe('signed-in');
    dialogAnswer = undefined;
    expect(await access.signInAgain('new-world')).toBe('cancelled');
  });
});
