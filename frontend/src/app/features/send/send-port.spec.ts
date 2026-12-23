import { TestBed } from '@angular/core/testing';
import { SEND_PORT } from './send-port';
import { fakeRequest, product } from './testing/send-fakes';

describe('send port default', () => {
  it('says both supermarkets are not available, and searches and writes answer not-supported', async () => {
    const port = TestBed.inject(SEND_PORT);
    expect(port.isAvailable('new-world')).toBe(false);
    expect(port.isAvailable('paknsave')).toBe(false);
    await expect(port.searchProduct('new-world', fakeRequest, 'milk')).resolves.toEqual({ outcome: 'not-supported' });
    await expect(port.writeSavedList('paknsave', fakeRequest, 'Weekly', [product('a')], 'new')).resolves.toEqual({
      outcome: 'not-supported',
      itemsSaved: 0,
    });
  });
});
