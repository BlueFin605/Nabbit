import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { SendToSupermarketButton } from './send-to-supermarket-button';
import { render } from './testing/render';

describe('SendToSupermarketButton (C6)', () => {
  const open = (itemCount: number) => {
    const navigate = jest.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    return render(SendToSupermarketButton, { listId: 'l1', itemCount, uncheckedCount: itemCount }).then((s) => ({ ...s, navigate }));
  };

  it('opens the send page for the list', async () => {
    const s = await open(3);
    const button = s.q<HTMLButtonElement>('send-to-supermarket')!;
    expect(button.textContent.trim()).toBe('Send to supermarket');
    button.click();
    expect(s.navigate).toHaveBeenCalledWith(['/lists', 'l1', 'send']);
  });

  it('is disabled when the list has no items', async () => {
    const s = await open(0);
    expect(s.q<HTMLButtonElement>('send-to-supermarket')!.disabled).toBe(true);
    s.q('send-to-supermarket')!.click();
    expect(s.navigate).not.toHaveBeenCalled();
  });
});
