/**
 * Every answer from the shared package has one fixed message and one offered action (SD12, D14). Messages come
 * only from this map: never from a reply, a request or an exception's text (SD10). Pure.
 */

export type OfferedAction = 'try-again' | 'sign-in' | 'close' | 'back';

export interface OutcomeDescription {
  message: string;
  action: OfferedAction;
}

export const STORAGE_SAVE_MESSAGE = "We couldn't save this on your phone. Try again.";
export const STORAGE_REMOVE_MESSAGE = "We couldn't remove this from your phone. Try again.";
export const CLEAR_FAILED_MESSAGE = 'Your remembered choices could not be cleared.';
export const DISCONNECTED_CLEAR_FAILED_MESSAGE = 'Disconnected. Your remembered choices could not be cleared. Try again from this screen.';
export const LOCKOUT_WARNING = "Check your password on the supermarket's website before trying again.";

const CHANGED: OutcomeDescription = {
  message: "The supermarket has changed. We couldn't read its reply so nothing was saved. Nabbit needs an update.",
  action: 'close',
};

const TABLE: Record<string, OutcomeDescription> = {
  refused: { message: 'The supermarket did not accept that email and password.', action: 'try-again' },
  'needs-code': { message: "The supermarket asked for an extra code, which Nabbit can't take.", action: 'try-again' },
  'signed-out': { message: 'Your sign-in has expired. Nothing was sent.', action: 'sign-in' },
  'too-slow': { message: 'The supermarket took too long. Nothing was saved.', action: 'try-again' },
  'rate-limited': { message: 'The supermarket is busy; results are delayed. Try again in a moment.', action: 'try-again' },
  unreachable: {
    message: "No connection, or the supermarket can't be reached. Check your internet and try again.",
    action: 'try-again',
  },
  changed: CHANGED,
  'not-supported': { message: "The supermarket isn't available right now.", action: 'back' },
};

/** The message and action for an outcome name; a name this code does not know is treated as `changed`. */
export function describeOutcome(name: string): OutcomeDescription {
  return Object.hasOwn(TABLE, name) ? TABLE[name] : CHANGED;
}

/** The same words for the `unavailable` answer's reason, so the send flow shows exactly what this Unit shows. */
export function describeUnavailable(reason: string): OutcomeDescription {
  return describeOutcome(reason);
}
