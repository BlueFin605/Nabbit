import type { SupermarketId } from './supermarket-port';

export type AttemptKind = 'setup' | 'check' | 'change-store' | 'disconnect';

/**
 * One counter per supermarket and kind of action (PD6, D8). An action takes the next number when it starts; its
 * answer is applied only while that number is still the latest. One mechanism for "ignore a late answer".
 */
export class AttemptGate {
  private readonly counters = new Map<string, number>();

  private key(supermarket: SupermarketId, kind: AttemptKind): string {
    return `${supermarket}:${kind}`;
  }

  begin(supermarket: SupermarketId, kind: AttemptKind): number {
    const k = this.key(supermarket, kind);
    const next = (this.counters.get(k) ?? 0) + 1;
    this.counters.set(k, next);
    return next;
  }

  isCurrent(supermarket: SupermarketId, kind: AttemptKind, attempt: number): boolean {
    return this.counters.get(this.key(supermarket, kind)) === attempt;
  }

  /** Makes the running attempt not current (leaving the screen) without starting a new one. */
  invalidate(supermarket: SupermarketId, kind: AttemptKind): void {
    this.begin(supermarket, kind);
  }
}
