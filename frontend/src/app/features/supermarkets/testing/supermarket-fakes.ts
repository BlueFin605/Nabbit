import { of, throwError, type Observable } from 'rxjs';
import type { NativeReply, NativeRequestShape } from '../../../core/native/native-request';
import type { SecureStorage } from '../../../core/native/secure-storage';
import { isAllowedKey } from '../../../core/native/secure-storage';
import type {
  Credentials,
  Outcome,
  RequestFunction,
  Store,
  SupermarketAccessPort,
  SupermarketId,
} from '../supermarket-port';

/** Plain TypeScript on purpose (no test-runner globals): the app compile includes this folder. Fake values only. */

/** In-memory secure storage that applies the shell's real key check. */
export class FakeStorage implements SecureStorage {
  readonly values = new Map<string, string>();
  failSet = false;
  failRemove = false;
  failGet = false;
  /** Every write and removal, in order: `set <key>` and `remove <key>`. */
  readonly ops: string[] = [];
  /** Makes the next `set` of a key containing this text fail once. */
  failSetOnceFor: string | null = null;
  failRemoveOnceFor: string | null = null;

  get(key: string): Promise<string | null> {
    if (!isAllowedKey(key)) return Promise.reject(new Error('refused'));
    if (this.failGet) return Promise.reject(new Error('get failed'));
    return Promise.resolve(this.values.get(key) ?? null);
  }

  set(key: string, value: string): Promise<void> {
    if (!isAllowedKey(key)) return Promise.reject(new Error('refused'));
    if (this.failSet) return Promise.reject(new Error('set failed'));
    if (this.failSetOnceFor !== null && key.includes(this.failSetOnceFor)) {
      this.failSetOnceFor = null;
      return Promise.reject(new Error('set failed'));
    }
    this.ops.push(`set ${key}`);
    this.values.set(key, value);
    return Promise.resolve();
  }

  remove(key: string): Promise<void> {
    if (!isAllowedKey(key)) return Promise.reject(new Error('refused'));
    if (this.failRemove) return Promise.reject(new Error('remove failed'));
    if (this.failRemoveOnceFor !== null && key.includes(this.failRemoveOnceFor)) {
      this.failRemoveOnceFor = null;
      return Promise.reject(new Error('remove failed'));
    }
    this.ops.push(`remove ${key}`);
    this.values.delete(key);
    return Promise.resolve();
  }
}

type Answer<T> = Outcome<T> | (() => Promise<Outcome<T>>);

/** A scripted fake of the shared package's port. Each call takes the next scripted answer, else a default. */
export class FakePort implements SupermarketAccessPort {
  available = true;
  throwOnCall = false;
  readonly signInAnswers: Answer<{ token: string }>[] = [];
  readonly listAnswers: Answer<Store[]>[] = [];
  readonly setStoreAnswers: Answer<Store>[] = [];
  readonly calls: string[] = [];
  readonly signInCredentials: Credentials[] = [];
  /** The tokens the closures were made with, in order (test-only view; the app never reads these). */
  readonly carried: string[] = [];
  defaultToken = 'fake-token-1';
  defaultStores: Store[] = [
    { storeId: 'store-a', storeName: 'Store A' },
    { storeId: 'store-b', storeName: 'Store B' },
  ];

  isAvailable(_supermarket: SupermarketId): boolean {
    return this.available;
  }

  private async next<T>(queue: Answer<T>[], fallback: Outcome<T>): Promise<Outcome<T>> {
    if (this.throwOnCall) throw new Error('fake port failure');
    const answer = queue.shift();
    if (answer === undefined) return fallback;
    return typeof answer === 'function' ? answer() : answer;
  }

  signIn(supermarket: SupermarketId, _request: RequestFunction, credentials: Credentials): Promise<Outcome<{ token: string }>> {
    this.calls.push(`signIn ${supermarket}`);
    this.signInCredentials.push({ ...credentials });
    return this.next(this.signInAnswers, { outcome: 'ok', value: { token: this.defaultToken } });
  }

  listStores(supermarket: SupermarketId, _request: RequestFunction): Promise<Outcome<Store[]>> {
    this.calls.push(`listStores ${supermarket}`);
    return this.next(this.listAnswers, { outcome: 'ok', value: this.defaultStores });
  }

  setStore(supermarket: SupermarketId, _request: RequestFunction, storeId: string): Promise<Outcome<Store>> {
    this.calls.push(`setStore ${supermarket} ${storeId}`);
    const store = this.defaultStores.find((s) => s.storeId === storeId) ?? { storeId, storeName: storeId };
    return this.next(this.setStoreAnswers, { outcome: 'ok', value: store });
  }

  carryToken(_supermarket: SupermarketId, request: RequestFunction, token: string): RequestFunction {
    this.carried.push(token);
    return request;
  }

  count(prefix: string): number {
    return this.calls.filter((c) => c.startsWith(prefix)).length;
  }
}

/** Stands in for `ApiClient.clearChoices` (the one Nabbit call). */
export class FakeHistory {
  readonly calls: SupermarketId[] = [];
  fail = false;
  /** Called at the moment a clear starts, so a spec can look at the storage then. */
  onCall: (() => void) | null = null;

  clearChoices(supermarket: SupermarketId): Observable<void> {
    this.calls.push(supermarket);
    this.onCall?.();
    return this.fail ? throwError(() => new Error('clear failed')) : of(undefined);
  }
}

/** A request function that fails the test if it is ever called with a real request. */
export const fakeRequest: RequestFunction = (_req: NativeRequestShape): Promise<NativeReply> =>
  Promise.reject(new Error('the fake request function must not be called'));

/** A promise that is settled later by the test. */
export function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** A fixed Nabbit user id for specs. */
export const FAKE_USER = 'user-1';
