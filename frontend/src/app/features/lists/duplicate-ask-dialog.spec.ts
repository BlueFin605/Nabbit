import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { DuplicateAskDialog, type DuplicateMatch } from './duplicate-ask-dialog';

const flour: DuplicateMatch = { key: 0, name: 'Flour', existing: 'Flour 480 ml', incoming: 'Flour 20 ml', canAddTogether: true };
const eggs: DuplicateMatch = { key: 1, name: 'Eggs', existing: 'Eggs 6', incoming: 'Eggs 1 kg', canAddTogether: false };

describe('DuplicateAskDialog', () => {
  let fixture: ComponentFixture<DuplicateAskDialog>;
  let close: jest.Mock;
  const el = () => fixture.nativeElement as HTMLElement;
  const q = (sel: string) => el().querySelector<HTMLElement>(sel);

  async function setup(matches: DuplicateMatch[]) {
    close = jest.fn();
    TestBed.configureTestingModule({
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: { matches } },
        { provide: MatDialogRef, useValue: { close } },
      ],
    });
    fixture = TestBed.createComponent(DuplicateAskDialog);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('names the item and both amounts, and offers Add together, Separate row and Cancel when allowed', async () => {
    await setup([flour]);
    expect(q('h2')!.textContent).toContain('Flour is already on the list');
    expect(q('.amounts')!.textContent).toContain('Flour 480 ml');
    expect(q('.amounts')!.textContent).toContain('Flour 20 ml');
    expect(q('[data-testid="ask-add-together"]')).not.toBeNull();
    expect(q('[data-testid="ask-separate"]')).not.toBeNull();
    expect(q('[data-testid="ask-cancel"]')).not.toBeNull();
  });

  it('answers with the chosen button', async () => {
    await setup([flour]);
    q('[data-testid="ask-add-together"]')!.click();
    expect(close).toHaveBeenCalledWith({ 0: 'add-together' });
    q('[data-testid="ask-separate"]')!.click();
    expect(close).toHaveBeenLastCalledWith({ 0: 'separate' });
  });

  it('leaves out Add together when the amounts cannot be added', async () => {
    await setup([eggs]);
    expect(q('[data-testid="ask-add-together"]')).toBeNull();
    expect(q('[data-testid="ask-separate"]')).not.toBeNull();
  });

  it('asks once for a batch, with one choice for each item, and starts on the safe choice', async () => {
    await setup([flour, eggs]);
    expect(el().querySelectorAll('fieldset')).toHaveLength(2);
    expect(el().querySelectorAll('[data-testid="ask-add-together-option"]')).toHaveLength(1); // only Flour may be added together
    q('[data-testid="ask-apply"]')!.click();
    expect(close).toHaveBeenCalledWith({ 0: 'add-together', 1: 'separate' });
  });

  it('lets a batch choice change to Separate row', async () => {
    await setup([flour, eggs]);
    q('[data-testid="ask-separate-option"] input')!.click();
    fixture.detectChanges();
    q('[data-testid="ask-apply"]')!.click();
    expect(close).toHaveBeenCalledWith({ 0: 'separate', 1: 'separate' });
  });
});
