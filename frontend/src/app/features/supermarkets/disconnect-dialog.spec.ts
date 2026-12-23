import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { DisconnectDialog } from './disconnect-dialog';

describe('DisconnectDialog', () => {
  let fixture: ComponentFixture<DisconnectDialog>;
  let close: jest.Mock;
  const q = (id: string) => (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(`[data-testid="${id}"]`);

  async function setup(supermarket: 'new-world' | 'paknsave' = 'new-world') {
    close = jest.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: { supermarket, storeName: 'Lincoln' } },
        { provide: MatDialogRef, useValue: { close } },
      ],
    });
    fixture = TestBed.createComponent(DisconnectDialog);
    fixture.detectChanges();
    await fixture.whenStable();
  }

  it('asks "Disconnect <Supermarket>?" and says what is removed', async () => {
    await setup();
    expect(q('disconnect-title')!.textContent).toBe('Disconnect New World?');
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('This removes your sign-in and store from this phone.');
  });

  it('starts with the box unticked and its label naming the supermarket', async () => {
    await setup('paknsave');
    expect((q('disconnect-clear') as HTMLInputElement).checked).toBe(false);
    expect((fixture.nativeElement as HTMLElement).textContent).toContain("Also clear what Nabbit remembers about your Pak'nSave choices");
  });

  it('puts the initial focus on Cancel', async () => {
    await setup();
    expect(q('disconnect-cancel')!.hasAttribute('cdkfocusinitial')).toBe(true);
    expect(q('disconnect-confirm')!.hasAttribute('cdkfocusinitial')).toBe(false);
  });

  it('Cancel closes with nothing', async () => {
    await setup();
    q('disconnect-cancel')!.click();
    expect(close).toHaveBeenCalledWith(undefined);
  });

  it('Disconnect passes the unticked box to confirm', async () => {
    await setup();
    q('disconnect-confirm')!.click();
    expect(close).toHaveBeenCalledWith({ clearChoices: false });
  });

  it('Disconnect passes the ticked box to confirm', async () => {
    await setup();
    const box = q('disconnect-clear') as HTMLInputElement;
    box.click();
    fixture.detectChanges();
    q('disconnect-confirm')!.click();
    expect(close).toHaveBeenCalledWith({ clearChoices: true });
  });
});
