import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { ConnectionService, type ConnectionView } from './connection-service';
import { SupermarketAccess } from './supermarket-access';
import { SupermarketsPage } from './supermarkets-page';
import { deferred } from './testing/supermarket-fakes';

const views = (over: Partial<ConnectionView>[] = [{}, {}]): ConnectionView[] => [
  { supermarket: 'new-world', available: true, state: 'not-set-up', storeName: null, clearPending: false, ...over[0] },
  { supermarket: 'paknsave', available: true, state: 'not-set-up', storeName: null, clearPending: false, ...over[1] },
];

describe('SupermarketsPage', () => {
  let fixture: ComponentFixture<SupermarketsPage>;
  let service: { views: jest.Mock; disconnect: jest.Mock; clearChoices: jest.Mock };
  let access: { startSetup: jest.Mock; changeStore: jest.Mock; signInAgain: jest.Mock; takeAnnouncement: jest.Mock };
  let dialogAnswer: { clearChoices: boolean } | undefined;
  let dialogOpen: jest.Mock;
  const el = () => fixture.nativeElement as HTMLElement;
  const q = (id: string) => el().querySelector<HTMLButtonElement>(`[data-testid="${id}"]`);
  const message = () => q('supermarkets-message')!.textContent;

  async function setup(initial = views(), announced: string | null = null) {
    service = {
      views: jest.fn(() => Promise.resolve(initial)),
      disconnect: jest.fn(() => Promise.resolve({ disconnected: true, choicesCleared: false, clearFailed: false })),
      clearChoices: jest.fn(() => Promise.resolve({ ok: true })),
    };
    access = {
      startSetup: jest.fn(() => Promise.resolve('done')),
      changeStore: jest.fn(() => Promise.resolve('cancelled')),
      signInAgain: jest.fn(() => Promise.resolve('signed-in')),
      takeAnnouncement: jest.fn(() => announced),
    };
    dialogOpen = jest.fn(() => ({ afterClosed: () => of(dialogAnswer) }));
    TestBed.configureTestingModule({
      providers: [
        { provide: ConnectionService, useValue: service },
        { provide: SupermarketAccess, useValue: access },
        { provide: MatDialog, useValue: { open: dialogOpen } },
      ],
    });
    fixture = TestBed.createComponent(SupermarketsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('shows an h1 and one block per supermarket, New World first, from storage only', async () => {
    await setup();
    expect(q('supermarkets-title')!.tagName).toBe('H1');
    const rows = Array.from(el().querySelectorAll('[data-testid^="row-"][data-testid$="world"], [data-testid="row-paknsave"]'));
    expect(rows.length).toBe(2);
    expect(service.views).toHaveBeenCalledTimes(1);
    expect(access.startSetup).not.toHaveBeenCalled();
  });

  it('announces what the set-up screen reported when it returns here', async () => {
    await setup(views(), 'New World set up');
    expect(message()).toBe('New World set up');
  });

  it('Set up starts the set-up and refreshes the rows afterwards', async () => {
    await setup();
    q('row-setup')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(access.startSetup).toHaveBeenCalledWith('new-world');
    expect(service.views).toHaveBeenCalledTimes(2);
    expect(message()).toBe('New World set up');
  });

  it('a second tap while an action runs does nothing (D7) and the row shows it is busy', async () => {
    await setup();
    const gate = deferred<string>();
    access.startSetup.mockReturnValue(gate.promise);
    q('row-setup')!.click();
    await Promise.resolve();
    fixture.detectChanges();
    expect(q('row-busy')!.textContent).toBe('Working...');
    expect(q('row-setup')!.disabled).toBe(true);
    q('row-setup')!.click();
    expect(access.startSetup).toHaveBeenCalledTimes(1);
    gate.resolve('cancelled');
    await fixture.whenStable();
  });

  it('Sign in on an expired row opens sign in again and announces success', async () => {
    await setup(views([{ state: 'expired', storeName: 'Lincoln' }, {}]));
    q('row-sign-in')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(access.signInAgain).toHaveBeenCalledWith('new-world');
    expect(message()).toBe('New World signed in');
  });

  it('Disconnect opens the dialog, passes its tick box on, refreshes and announces', async () => {
    await setup(views([{ state: 'ready', storeName: 'Lincoln' }, {}]));
    dialogAnswer = { clearChoices: true };
    q('row-disconnect')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(dialogOpen).toHaveBeenCalledTimes(1);
    expect(service.disconnect).toHaveBeenCalledWith('new-world', true);
    expect(message()).toBe('New World disconnected');
    expect(service.views).toHaveBeenCalledTimes(2);
  });

  it('Cancel in the dialog changes nothing', async () => {
    await setup(views([{ state: 'ready', storeName: 'Lincoln' }, {}]));
    dialogAnswer = undefined;
    q('row-disconnect')!.click();
    await fixture.whenStable();
    expect(service.disconnect).not.toHaveBeenCalled();
  });

  it('a failed clear is announced with the fixed failure variant message', async () => {
    await setup(views([{ state: 'ready', storeName: 'Lincoln' }, {}]));
    dialogAnswer = { clearChoices: true };
    service.disconnect.mockResolvedValue({ disconnected: true, choicesCleared: false, clearFailed: true });
    q('row-disconnect')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(message()).toBe('Disconnected. Your remembered choices could not be cleared. Try again from this screen.');
  });

  it('a failed removal shows the storage message and keeps the row', async () => {
    await setup(views([{ state: 'ready', storeName: 'Lincoln' }, {}]));
    dialogAnswer = { clearChoices: false };
    service.disconnect.mockResolvedValue({ disconnected: false, message: "We couldn't remove this from your phone. Try again.", ignored: false });
    q('row-disconnect')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(message()).toBe("We couldn't remove this from your phone. Try again.");
  });

  it('Clear choices calls the service for that supermarket and announces', async () => {
    await setup(views([{ clearPending: true }, {}]));
    q('row-clear-choices')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(service.clearChoices).toHaveBeenCalledWith('new-world');
    expect(message()).toBe('Remembered choices cleared');
  });

  it('puts focus on a button of the row after an action', async () => {
    await setup(views([{ state: 'ready', storeName: 'Lincoln' }, {}]));
    dialogAnswer = { clearChoices: false };
    service.views.mockResolvedValue(views([{ state: 'not-set-up' }, {}]));
    q('row-disconnect')!.click();
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(document.activeElement).toBe(q('row-setup'));
  });
});
