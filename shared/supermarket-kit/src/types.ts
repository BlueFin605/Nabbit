// Shared shapes for @nabbit/supermarket-kit (contract C3). Changes to these are additive only.

export type SupermarketId = 'new-world' | 'paknsave';

/** What the caller's request function is asked to send. The package never sends anything itself (BR1.1). */
export interface RequestInput {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: string;
}

/** What the request function answers when the supermarket replied. */
export interface Reply {
  status: number;
  headers?: Record<string, string>;
  /** Body as text (checked for size before parsing) or already-parsed data. */
  body?: unknown;
}

/** What the request function answers when there was no reply. */
export interface RequestFailure {
  failure: 'timeout' | 'offline' | 'blocked';
}

/** The one door out. A plain one for signIn; a token-carrying one for every other call. */
export type RequestFunction = (req: RequestInput) => Promise<Reply | RequestFailure>;

export interface Product {
  supermarket: SupermarketId;
  productId: string;
  name: string;
  packSize?: string;
  /** Whole New Zealand cents, or null when the price cannot be read. Never 0 for unknown. */
  priceCents: number | null;
  currency: 'NZD';
  /** Always false in anything handed out. */
  sponsored: false;
}

export interface Store {
  storeId: string;
  storeName: string;
}

export interface SearchResult {
  /** First of alternatives; null when nothing usable was found. */
  suggested: Product | null;
  /** Ranked, no sponsored product, at most 5 entries. */
  alternatives: Product[];
}

export interface WriteResult {
  savedListRef?: string;
  itemsSaved: number;
  itemsRemaining?: number;
  writeStarted?: boolean;
  listUnknown?: boolean;
}

export type OutcomeName =
  | 'ok'
  | 'changed'
  | 'signed-out'
  | 'too-slow'
  | 'rate-limited'
  | 'unreachable'
  | 'list-gone'
  | 'not-supported'
  | 'refused'
  | 'needs-code';

/** The closed list of fixed short codes a `changed` outcome may carry (BR1.2). */
export type DetailCode = 'bad-shape' | 'unreadable' | 'too-large' | 'no-store';

export interface OkOutcome<T> {
  name: 'ok';
  value: T;
}

export interface FailureOutcome {
  name: Exclude<OutcomeName, 'ok'>;
  detail?: DetailCode;
  /** Whole seconds; only with rate-limited, and only when the reply gave a readable number. */
  retryAfter?: number;
  /** Write fields, only on a failure of a write (BR4.3). */
  value?: WriteResult;
}

export type Outcome<T> = OkOutcome<T> | FailureOutcome;

export interface SignInValue {
  token: string;
}
