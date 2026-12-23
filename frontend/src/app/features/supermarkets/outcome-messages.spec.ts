import { OUTCOME_NAMES } from './supermarket-port';
import {
  LOCKOUT_WARNING,
  STORAGE_REMOVE_MESSAGE,
  STORAGE_SAVE_MESSAGE,
  describeOutcome,
  describeUnavailable,
} from './outcome-messages';

describe('describeOutcome', () => {
  it('gives every C3 outcome name a fixed, non-empty message and an action (total map)', () => {
    for (const name of OUTCOME_NAMES) {
      const d = describeOutcome(name);
      expect(d.message.length).toBeGreaterThan(10);
      expect(['try-again', 'sign-in', 'close', 'back']).toContain(d.action);
    }
  });

  it('says what the design table says for each outcome', () => {
    expect(describeOutcome('refused')).toEqual({ message: 'The supermarket did not accept that email and password.', action: 'try-again' });
    expect(describeOutcome('needs-code').message).toContain('extra code');
    expect(describeOutcome('signed-out')).toEqual({ message: 'Your sign-in has expired. Nothing was sent.', action: 'sign-in' });
    expect(describeOutcome('too-slow')).toEqual({ message: 'The supermarket took too long. Nothing was saved.', action: 'try-again' });
    expect(describeOutcome('rate-limited').message).toContain('busy');
    expect(describeOutcome('unreachable').message).toContain('Check your internet');
    expect(describeOutcome('changed').action).toBe('close');
    expect(describeOutcome('not-supported')).toEqual({ message: "The supermarket isn't available right now.", action: 'back' });
  });

  it('treats an unknown name as changed', () => {
    expect(describeOutcome('something-new')).toEqual(describeOutcome('changed'));
    expect(describeOutcome('')).toEqual(describeOutcome('changed'));
  });

  it('never leaks the outcome name or any detail into the message', () => {
    for (const name of [...OUTCOME_NAMES, 'weird-name-42']) {
      expect(describeOutcome(name).message).not.toContain(name === 'changed' ? '###' : name);
    }
  });
});

describe('describeUnavailable', () => {
  it('uses the same words as describeOutcome so the send flow shows the same message', () => {
    for (const reason of ['unreachable', 'too-slow', 'rate-limited', 'changed', 'not-supported']) {
      expect(describeUnavailable(reason)).toEqual(describeOutcome(reason));
    }
    expect(describeUnavailable('unknown-reason')).toEqual(describeOutcome('changed'));
  });
});

describe('fixed storage and lockout texts', () => {
  it('has the storage and warning wording of the design', () => {
    expect(STORAGE_SAVE_MESSAGE).toBe("We couldn't save this on your phone. Try again.");
    expect(STORAGE_REMOVE_MESSAGE).toBe("We couldn't remove this from your phone. Try again.");
    expect(LOCKOUT_WARNING).toContain("Check your password on the supermarket's website");
  });
});
