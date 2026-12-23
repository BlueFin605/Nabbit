/**
 * The queue of supermarket searches (PD1 to PD3): three at a time, a pause when the supermarket limits the rate and
 * one at a time after it, giving up after three such episodes in a row, and a 10-second timer for each job.
 */
import type { SendClock } from './time-limit';

export const CONCURRENT_SEARCHES = 3;
export const ROW_LIMIT_MS = 10_000;
export const DEFAULT_PAUSE_SECONDS = 5;
export const MAX_PAUSE_SECONDS = 30;
export const MAX_EPISODES = 3;

export type JobStep = { kind: 'done'; success: boolean } | { kind: 'rate-limited'; retryAfter?: number };

export interface JobContext {
  /** False once the job was timed out, cancelled or stopped: its answer must then be ignored. */
  isLive(): boolean;
  /** Starts the job's 10 seconds. Work done before this is not timed. */
  startTimer(): void;
  remainingMs(): number;
}

export interface Job {
  key: string;
  run(context: JobContext): Promise<JobStep>;
  timedOut(): void;
  /** The queue will not run it: rate limited too often, or it failed unexpectedly. */
  gaveUp(): void;
}

interface Running {
  job: Job;
  /** How many pauses had begun when it started. */
  episode: number;
  timer: unknown;
  timed: boolean;
  deadline: number;
}

export class SearchQueue {
  private queued: Job[] = [];
  private readonly running = new Set<Running>();
  private pauseTimer: unknown = null;
  private paused = false;
  private episode = 0;
  private inARow = 0;
  private gaveUpAt = 0;
  private limit = CONCURRENT_SEARCHES;

  constructor(
    private readonly clock: SendClock,
    private readonly delayed: (delayed: boolean) => void,
  ) {}

  add(job: Job, front = false): void {
    this.cancel(job.key);
    if (front) this.queued.unshift(job);
    else this.queued.push(job);
    this.pump();
  }

  cancel(key: string): void {
    this.queued = this.queued.filter((j) => j.key !== key);
    for (const r of [...this.running]) {
      if (r.job.key === key) this.drop(r);
    }
    this.pump();
  }

  /** Drops everything; nothing is called back. */
  stop(): void {
    this.queued = [];
    for (const r of [...this.running]) this.drop(r);
    if (this.paused) {
      this.clock.clearTimeout(this.pauseTimer);
      this.paused = false;
      this.delayed(false);
    }
  }

  private pump(): void {
    while (!this.paused && this.running.size < this.limit) {
      const job = this.queued.shift();
      if (!job) return;
      this.start(job);
    }
  }

  private start(job: Job): void {
    const run: Running = { job, episode: this.episode, timer: null, timed: false, deadline: 0 };
    this.running.add(run);
    const context: JobContext = {
      isLive: () => this.running.has(run),
      startTimer: () => {
        if (!this.running.has(run) || run.timed) return;
        run.timed = true;
        if (!this.paused) this.arm(run);
      },
      remainingMs: () => (run.timed && !this.paused ? Math.max(run.deadline - this.clock.now(), 0) : ROW_LIMIT_MS),
    };
    let result: Promise<JobStep>;
    try {
      result = job.run(context);
    } catch (error) {
      result = Promise.reject(error instanceof Error ? error : new Error('job failed'));
    }
    result.then(
      (step) => this.settle(run, step),
      () => {
        if (!this.running.has(run)) return;
        this.drop(run);
        job.gaveUp();
        this.pump();
      },
    );
  }

  private arm(run: Running): void {
    run.deadline = this.clock.now() + ROW_LIMIT_MS;
    run.timer = this.clock.setTimeout(() => {
      this.drop(run);
      run.job.timedOut();
      this.pump();
    }, ROW_LIMIT_MS);
  }

  private drop(run: Running): void {
    this.clock.clearTimeout(run.timer);
    this.running.delete(run);
  }

  private settle(run: Running, step: JobStep): void {
    if (!this.running.has(run)) return;
    this.drop(run);
    if (step.kind === 'done') {
      if (step.success) this.inARow = 0;
    } else {
      this.rateLimited(run, step.retryAfter);
    }
    this.pump();
  }

  private rateLimited(run: Running, retryAfter: number | undefined): void {
    // Searches already running when a pause began belong to that episode and count once.
    if (run.episode < this.episode) {
      if (run.episode < this.gaveUpAt) run.job.gaveUp();
      else this.queued.unshift(run.job);
      return;
    }
    this.episode++;
    this.inARow++;
    this.limit = 1;
    if (this.inARow >= MAX_EPISODES) {
      const left = [run.job, ...this.queued];
      this.queued = [];
      this.inARow = 0;
      this.gaveUpAt = this.episode;
      this.delayed(false);
      for (const job of left) job.gaveUp();
      return;
    }
    this.queued.unshift(run.job);
    this.pause(Math.min(retryAfter ?? DEFAULT_PAUSE_SECONDS, MAX_PAUSE_SECONDS));
  }

  private pause(seconds: number): void {
    this.paused = true;
    for (const r of this.running) this.clock.clearTimeout(r.timer);
    this.delayed(true);
    this.pauseTimer = this.clock.setTimeout(() => {
      this.paused = false;
      for (const r of this.running) {
        if (r.timed) this.arm(r);
      }
      this.delayed(false);
      this.pump();
    }, seconds * 1000);
  }
}
