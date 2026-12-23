import {
  Component,
  DestroyRef,
  Injector,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  untracked,
  type OnInit,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink, type ParamMap } from '@angular/router';
import { EMPTY, map, of, switchMap, type Observable, type Subscription } from 'rxjs';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatButtonModule } from '@angular/material/button';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import {
  anchorAmount,
  canAddTogether,
  findDuplicate,
  findDurations,
  formatQuantity,
  isScaleAnchor,
  isStepGroup,
  itemDisplayText,
  scaleIngredient,
  type FoundDuration,
  type Ingredient,
  type StepNode,
  type Unit,
  type UnitMode,
} from '@nabbit/recipe-core';
import { ApiClient } from '../../core/api/api-client';
import type { DuplicateChoice, Recipe, RecipeInput } from '../../core/api/api.types';
import { ConfirmDialog, type ConfirmDialogData } from '../../shared/confirm-dialog';
import { HttpErrorResponse } from '@angular/common/http';
import { CONFLICT_MESSAGE, isVersionConflict } from './recipe-editor';
import { imageUrl } from '../../core/api/image-url';
import { RecipeDeleter } from './recipe-deleter';
import { AddToListDialog, listItemFor, type AddToListData, type AddToListResult } from './add-to-list-dialog';
import { DuplicateAskDialog, type DuplicateAnswer, type DuplicateMatch } from '../lists/duplicate-ask-dialog';
import { ListTarget } from '../lists/list-target';
import { RestoreSizeDialog, type RestoreSizeData } from './restore-size-dialog';
import { RecipeUnitsButton } from './recipe-units-button';
import { RecipeView } from './recipe-view';
import { StepTimerChip } from './step-timer-chip';
import type { RecipeTab } from './tab-memory';
import { TimerService } from '../../core/timers/timer.service';
import { UnitsPreference } from '../../core/units/units-preference';
import { anchorFactor, formatFactor, roundHalf, unitsInFamily } from './scale-state';

export const MIN_SERVINGS = 1;
export const MAX_SERVINGS = 99;

/** A step deep link (C4) after validation: the tab and step it names, either of which may be absent. */
interface DeepLink {
  tab: RecipeTab | null;
  step: number[] | null;
}

/** The step deep link's `step` value: indexes joined by "-", at most 40 characters (SEC-3). */
const STEP_PARAM = /^[0-9]+(-[0-9]+)*$/;
/** How long to wait for a step's anchor to render before leaving Instructions at the top (C4). */
const ANCHOR_WAIT_MS = 2000;

/** Whether `path` names a step (a leaf), not a missing node or a group heading. */
function isStepPath(steps: readonly StepNode[], path: readonly number[]): boolean {
  let nodes: readonly StepNode[] = steps;
  for (let depth = 0; depth < path.length; depth++) {
    const node: StepNode | undefined = nodes[path[depth]];
    if (node === undefined) return false;
    if (depth === path.length - 1) return !isStepGroup(node);
    if (!isStepGroup(node)) return false;
    nodes = node.steps;
  }
  return false;
}
type ScaleMode = 'servings' | { ingredientId: string };
const TOO_LARGE_MSG = 'This recipe is too large to keep a backup of the original size.';

/** The backup doubles the payload, so the API can answer 400 { error: 'too_large' }. */
function isTooLarge(err: unknown): boolean {
  return err instanceof HttpErrorResponse && err.status === 400 && (err.error as { error?: string } | null)?.error === 'too_large';
}

type Load = { status: 'loading' } | { status: 'notFound' } | { status: 'error' } | { status: 'ok'; recipe: Recipe };

interface WakeLockSentinelLike {
  release(): Promise<void>;
}
type WakeLockNav = Navigator & { wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> } };

/** Single recipe view: scaled ingredients, steps, units button and keep-awake. Scaling is client-side only. */
@Component({
  selector: 'app-recipe-detail',
  imports: [RecipeView, RecipeUnitsButton, StepTimerChip, RouterLink, MatButtonModule, MatSlideToggleModule],
  styleUrl: './recipe-detail.scss',
  template: `
    @switch (load().status) {
      @case ('loading') {
        <div class="controls"><app-recipe-units-button /></div>
        <p aria-busy="true">Loading…</p>
      }
      @case ('notFound') {
        <div class="state">
          <h1>Recipe not found</h1>
          <a routerLink="/recipes">Back to recipes</a>
        </div>
      }
      @case ('error') {
        <div class="state" role="alert">
          <p>Couldn't load this recipe.</p>
          <a routerLink="/recipes">Back to recipes</a>
        </div>
      }
      @default {
        @if (recipe(); as r) {
          <a routerLink="/recipes">Back to recipes</a>
          <app-recipe-view
            [recipe]="viewRecipe()!"
            [imageUrl]="r.imageKey ? imageSrc(r.imageKey) : undefined"
            [readOnly]="false"
            [recipeId]="r.id"
            [mode]="mode()"
            [added]="added()"
            [runningCount]="timers.countFor(r.id)"
            [(selectedTab)]="selectedTab"
            [stepEnd]="stepEnd"
            (addOne)="addOne($event)"
          >
          <div controls>
          <div class="controls">
            <div class="scale-by-field">
              <label for="scale-by">Scale by</label>
              <select id="scale-by" class="scale-by" [value]="scaleValue()" (change)="chooseScale($event)">
                <option value="servings" [selected]="scaleValue() === 'servings'">Servings</option>
                @for (a of anchors(); track a.id) {
                  <option [value]="a.id" [selected]="scaleValue() === a.id">{{ a.name }}</option>
                }
              </select>
            </div>

            @if (anchor(); as a) {
              <div class="anchor-box" role="group" [attr.aria-label]="'Amount of ' + a.name">
                <label for="anchor-amount">Amount of {{ a.name }}</label>
                <input
                  id="anchor-amount"
                  class="anchor-amount"
                  type="text"
                  inputmode="decimal"
                  [value]="amountValue()"
                  [attr.aria-invalid]="scaleError() ? 'true' : null"
                  [attr.aria-describedby]="scaleError() ? 'scale-error' : null"
                  (input)="setAmount($event)"
                />
                <label for="anchor-unit" class="visually-hidden">Unit</label>
                <!-- Changing the unit keeps the typed number: 6 l -> ml means 6 ml, not 6000 ml. -->
                <select id="anchor-unit" class="anchor-unit" [value]="unitValue()" (change)="setUnit($event)">
                  @for (u of anchorUnits(); track u) {
                    <option [value]="u" [selected]="u === unitValue()">{{ u || '(none)' }}</option>
                  }
                </select>
              </div>
              <p class="scale-summary" aria-live="polite">
                <span class="factor">×{{ factorText() }}</span>
                <span class="derived-servings">{{ servingsText() }}</span>
              </p>
            } @else {
              <div class="stepper" role="group" aria-label="Servings">
                <button mat-stroked-button type="button" aria-label="Fewer servings" [disabled]="servings() <= min" (click)="step(-1)">−</button>
                <output aria-live="polite">{{ servings() }}</output>
                <button mat-stroked-button type="button" aria-label="More servings" [disabled]="servings() >= max" (click)="step(1)">+</button>
                <span>servings</span>
              </div>
            }
            @if (scaleError(); as e) {
              <p id="scale-error" class="scale-error" role="alert">{{ e }}</p>
            }
            @if (resized()) {
              <button mat-stroked-button type="button" class="reset-scale" (click)="resetScale()">Reset</button>
            }

            <app-recipe-units-button />

            @if (wakeSupported) {
              <mat-slide-toggle class="wake" [checked]="awake()" (change)="toggleAwake($event.checked)">
                Keep screen awake
              </mat-slide-toggle>
            }
          </div>

          @if (resized()) {
            <div class="resize">
              <button mat-flat-button type="button" class="save-size" [disabled]="savingSize() || !servingsInBounds()"
                [attr.aria-describedby]="servingsInBounds() ? null : 'size-bounds'"
                (click)="confirmResize()"
              >
                Save as new size ({{ servingsLabel() }})
              </button>
              @if (!servingsInBounds()) {
                <p id="size-bounds" class="size-bounds">Resulting servings must be between {{ min }} and {{ max }}.</p>
              }
            </div>
          }
          @if (r.originalSize) {
            <div class="restore">
              <button mat-stroked-button type="button" class="restore-original" [disabled]="savingSize()" (click)="confirmRestore()">
                Restore original size
              </button>
            </div>
          }
          @if (conflict()) {
            <div class="conflict" role="alert">
              <span>{{ conflictMessage }}</span>
              <button mat-flat-button type="button" class="reload" (click)="reload()">Reload</button>
            </div>
          }
          @if (sizeError(); as e) {
            <p class="size-error" role="alert">{{ e }}</p>
          }
          </div>
          </app-recipe-view>

          <ng-template #stepEnd let-path let-text="stepText">
            @for (d of durationsFor(text); track d.index) {
              <app-step-timer
                [recipeId]="r.id"
                [recipeTitle]="r.title"
                [stepPath]="path"
                [stepText]="text"
                [duration]="d"
                [index]="d.index"
              />
            }
          </ng-template>

          <div class="actions">
            <a mat-stroked-button [routerLink]="['/recipes', r.id, 'edit']">Edit</a>
            <button mat-flat-button type="button" (click)="addToList()">Add to list</button>
            <button mat-button type="button" class="delete" (click)="remove()">Delete</button>
          </div>
        }
      }
    }
  `,
})
export class RecipeDetail implements OnInit {
  private readonly api = inject(ApiClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly injector = inject(Injector);
  private readonly deleter = inject(RecipeDeleter);
  private readonly listTarget = inject(ListTarget);
  protected readonly timers = inject(TimerService);
  /** findDurations per step text (NFR3.9): change detection never repeats the parse. Cleared when the recipe is fetched again. */
  private readonly durationCache = new Map<string, FoundDuration[]>();

  /** Bound from the `:id` route param via withComponentInputBinding. */
  readonly id = input<string>();

  protected readonly conflictMessage = CONFLICT_MESSAGE;
  protected readonly savingSize = signal(false);
  protected readonly conflict = signal(false);
  protected readonly sizeError = signal<string | null>(null);
  protected readonly min = MIN_SERVINGS;
  protected readonly max = MAX_SERVINGS;
  protected readonly load = signal<Load>({ status: 'loading' });
  private readonly units = inject(UnitsPreference);
  /** The shared units display mode (the avatar menu and the Units button both set it). */
  protected readonly mode = this.units.mode;
  /**
   * Ingredient ids added to the list since servings or units last changed. Starts empty again on every
   * mode change, so a Metric, Imperial, Metric round trip never brings the marks back.
   */
  protected readonly added = linkedSignal<UnitMode, ReadonlySet<string>>({
    source: this.mode,
    computation: () => new Set<string>(),
  });
  private readonly adding = new Set<string>();
  /** The ONE scale factor (1 = stored recipe); both the stepper and the ingredient amount box set it. */
  private readonly factor = signal(1);
  protected readonly scaleMode = signal<ScaleMode>('servings');
  /** Typed amount / unit for the anchor box; null = the stored anchor amount and unit. */
  private readonly amountText = signal<string | null>(null);
  private readonly amountUnit = signal<Unit | null>(null);
  protected readonly scaleError = signal<string | null>(null);

  protected readonly recipe = computed(() => {
    const l = this.load();
    return l.status === 'ok' ? l.recipe : null;
  });
  /** Derived from the factor, rounded to the nearest 0.5. */
  protected readonly servings = computed(() => roundHalf((this.recipe()?.servings ?? 1) * this.factor()));

  /** Whether the derived servings are a size the recipe can be saved at (the stepper's range). */
  protected readonly servingsInBounds = computed(() => this.servings() >= MIN_SERVINGS && this.servings() <= MAX_SERVINGS);
  /** The servings phrase for display: never "0"; out-of-range values read "under min serving" / "over max servings". */
  protected readonly servingsLabel = computed(() => {
    const n = this.servings();
    if (n < MIN_SERVINGS) return `under ${MIN_SERVINGS} serving`;
    if (n > MAX_SERVINGS) return `over ${MAX_SERVINGS} servings`;
    return `${n} ${n === 1 ? 'serving' : 'servings'}`;
  });
  protected readonly servingsText = computed(() => (this.servingsInBounds() ? `≈ ${this.servingsLabel()}` : this.servingsLabel()));

  protected readonly anchors = computed(() => (this.recipe()?.ingredients ?? []).filter(isScaleAnchor));
  /** The stored ingredient the amount box scales by, or null in Servings mode. */
  protected readonly anchor = computed((): Ingredient | null => {
    const m = this.scaleMode();
    return m === 'servings' ? null : (this.anchors().find((i) => i.id === m.ingredientId) ?? null);
  });
  protected readonly scaleValue = computed(() => this.anchor()?.id ?? 'servings');
  protected readonly amountValue = computed(() => {
    const a = this.anchor();
    return this.amountText() ?? (a ? String(Number(this.presetOf(a).quantity.toFixed(3))) : '');
  });
  protected readonly unitValue = computed((): Unit => {
    const a = this.anchor();
    return this.amountUnit() ?? (a ? this.presetOf(a).unit : '');
  });
  /**
   * The amount shown before editing: in Metric mode a US-unit ingredient shows its metric rendering
   * (4 l, not 1.057 gallons). Already-metric ingredients keep the exact stored value (the metric
   * rendering is rounded).
   */
  private presetOf(a: Ingredient): { quantity: number; unit: Unit } {
    const stored = anchorAmount(a);
    const storedIsMetric = ['ml', 'l', 'g', 'kg'].includes(stored.unit);
    return this.mode() === 'metric' && a.metric && !storedIsMetric ? { quantity: a.metric.quantity, unit: a.metric.unit } : stored;
  }
  protected readonly anchorUnits = computed(() => unitsInFamily(this.anchor()?.unit ?? ''));
  protected readonly factorText = computed(() => formatFactor(this.factor()));

  /** The stored ingredients scaled to the chosen servings (a new array; the recipe is untouched). */
  readonly scaledIngredients = computed<Ingredient[]>(() => {
    const r = this.recipe();
    if (!r) return [];
    const f = this.factor();
    return r.ingredients.map((i) => scaleIngredient(i, f));
  });

  /** The size differs from the stored recipe (either mode). */
  protected readonly resized = computed(() => !!this.recipe() && this.factor() !== 1);

  /** The recipe as shown: ingredients scaled to the chosen size. */
  protected readonly viewRecipe = computed(() => {
    const r = this.recipe();
    return r ? { ...r, ingredients: this.scaledIngredients() } : null;
  });

  protected readonly wakeSupported = typeof navigator !== 'undefined' && !!(navigator as WakeLockNav).wakeLock;
  protected readonly awake = signal(false);
  private sentinel: WakeLockSentinelLike | null = null;
  private readonly onVisibility = () => {
    if (document.visibilityState === 'visible') {
      if (this.awake() && !this.sentinel) void this.acquire();
    } else {
      void this.release();
    }
  };

  /** The shown tab (C1). Set by the deep link; a person's tap is written back. Never saved from here. */
  protected readonly selectedTab = signal<RecipeTab | null>(null);
  /** A deep link waiting for its recipe to load. */
  private pending: DeepLink | null = null;
  private cancelAnchorWait: (() => void) | null = null;
  private fetchSub: Subscription | null = null;
  private loadedId: string | undefined;
  private started = false;

  constructor() {
    document.addEventListener('visibilitychange', this.onVisibility);
    this.destroyRef.onDestroy(() => {
      document.removeEventListener('visibilitychange', this.onVisibility);
      this.cancelAnchorWait?.();
      this.fetchSub?.unsubscribe();
      void this.release();
    });
    // C4: reactive to the query parameters, so a tap on a tray or banner row while this recipe is open is still handled.
    this.route.queryParamMap.pipe(takeUntilDestroyed()).subscribe((params) => this.onQueryParams(params));
    // The router reuses this component when the id changes (a tray row for another recipe), so load the new recipe.
    effect(() => {
      const id = this.id();
      untracked(() => {
        if (this.started && id !== this.loadedId) this.changeRecipe();
      });
    });
  }

  /** The timers a step's displayed text offers (C3). Cached per text. */
  protected durationsFor(text: string): FoundDuration[] {
    let found = this.durationCache.get(text);
    if (!found) {
      found = findDurations(text);
      this.durationCache.set(text, found);
    }
    return found;
  }

  ngOnInit(): void {
    this.started = true;
    this.fetch();
  }

  private changeRecipe(): void {
    this.load.set({ status: 'loading' });
    this.conflict.set(false);
    this.sizeError.set(null);
    this.selectedTab.set(null);
    this.resetScale();
    this.fetch();
  }

  /** Validates the link (SEC-3) and either handles it now or keeps it until its recipe has loaded. */
  private onQueryParams(params: ParamMap): void {
    const rawTab = params.get('tab');
    const rawStep = params.get('step');
    if (rawTab === null && rawStep === null) return; // includes the emission the clearing causes (R-07)
    const tab: RecipeTab | null = rawTab === 'ingredients' || rawTab === 'instructions' ? rawTab : null;
    const step =
      rawStep !== null && rawStep.length <= 40 && STEP_PARAM.test(rawStep) ? rawStep.split('-').map((n) => Number(n)) : null;
    this.cancelAnchorWait?.(); // a newer link replaces the one being waited for
    this.cancelAnchorWait = null;
    this.pending = { tab, step };
    if (this.linkReady()) this.applyLink();
  }

  /** The recipe the page is on has loaded. The route's own id is used because the input may not have caught up yet. */
  private linkReady(): boolean {
    const r = this.recipe();
    const id = this.route.snapshot.paramMap.get('id') ?? this.id();
    return !!r && r.id === id;
  }

  private applyLink(): void {
    const link = this.pending;
    const recipe = this.recipe();
    this.pending = null;
    if (!link || !recipe) return;
    // Consumed once: only tab and step go, so a second tap on the same link is a fresh change (R-03).
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab: null, step: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
    const found = link.step !== null && isStepPath(recipe.steps, link.step);
    // A step is only on Instructions; a link that names a missing step still opens it, at the top (Q4).
    const tab = link.tab ?? (link.step !== null ? 'instructions' : null);
    const shown = link.step !== null && !found ? 'instructions' : tab;
    if (shown) this.selectedTab.set(shown);
    if (found && link.step) this.scrollToStep(link.step);
  }

  /** Polls each animation frame, for at most 2 s counted from the first frame that runs, for the step to render (C4). */
  private scrollToStep(path: readonly number[]): void {
    const id = `step-${path.join('-')}`;
    let started: number | null = null;
    let frame = 0;
    let cancelled = false;
    const tick = (now: number): void => {
      if (cancelled) return;
      started ??= now;
      const el = document.getElementById(id);
      if (el) {
        this.cancelAnchorWait = null;
        el.scrollIntoView({ block: 'start' });
        el.focus({ preventScroll: true });
      } else if (now - started < ANCHOR_WAIT_MS) {
        frame = requestAnimationFrame(tick);
      } else {
        this.cancelAnchorWait = null;
      }
    };
    this.cancelAnchorWait = () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
    frame = requestAnimationFrame(tick);
  }

  /** Refetches after a version conflict; drops the unsaved size change. */
  protected reload(): void {
    this.conflict.set(false);
    this.sizeError.set(null);
    this.resetScale();
    this.fetch();
  }

  private fetch(): void {
    const id = this.id();
    if (!id) {
      this.load.set({ status: 'notFound' });
      return;
    }
    this.loadedId = id;
    this.fetchSub?.unsubscribe();
    this.fetchSub = this.api.getRecipe(id).subscribe({
      next: (recipe) => {
        this.durationCache.clear();
        this.load.set(recipe.deletedAt ? { status: 'notFound' } : { status: 'ok', recipe });
        this.openScaleMode(recipe);
        // After the new recipe has rendered: the tabs reset their override when the recipe changes, and that must come first.
        if (this.pending) {
          afterNextRender(
            () => {
              if (this.linkReady()) this.applyLink();
              else this.pending = null; // the recipe is gone: drop the link
            },
            { injector: this.injector },
          );
        }
      },
      error: (err: { status?: number }) => {
        this.pending = null;
        this.load.set({ status: err?.status === 404 || err?.status === 410 ? 'notFound' : 'error' });
      },
    });
  }

  /** Confirm (before -> after per ingredient), then PUT the scaled ingredients with the new servings. */
  protected confirmResize(): void {
    const r = this.recipe();
    if (!r || !this.resized()) return;
    const mode = this.mode();
    const after = this.scaledIngredients();
    const data: ConfirmDialogData = {
      title: `Save as ${this.servings()} servings?`,
      message: `Changes this recipe from ${r.servings} to ${this.servings()} servings.`,
      lines: r.ingredients.map((b, i) => `${formatQuantity(b, mode)} → ${formatQuantity(after[i], mode)}`),
      confirmLabel: 'Save new size',
    };
    this.dialog
      .open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, { data })
      .afterClosed()
      .subscribe((ok) => {
        if (ok === true) this.saveSize(r);
      });
  }

  private saveSize(r: Recipe): void {
    const servings = this.servings();
    const { id, version, createdAt: _c, updatedAt: _u, deletedAt: _d, ...rest } = r;
    void [_c, _u, _d];
    const input: RecipeInput = {
      ...rest,
      // The first resize keeps the pre-save size as a backup; later saves leave it as is.
      originalSize: r.originalSize ?? { servings: r.servings, ingredients: r.ingredients },
      // Saved while scaling by an ingredient: reopen the recipe scaled by that ingredient.
      ...(this.anchor() ? { scaleBy: this.anchor()!.id } : {}),
      servings,
      // The scaled quantity no longer matches the original text, so drop it from scaled lines.
      ingredients: this.scaledIngredients().map((i, n) => {
        if (i === r.ingredients[n]) return i;
        const { original: _o, ...scaled } = i;
        void _o;
        return scaled;
      }),
    };
    this.savingSize.set(true);
    this.sizeError.set(null);
    this.api.updateRecipe(id, input, version).subscribe({
      next: (updated) => {
        this.savingSize.set(false);
        this.resetScale();
        this.load.set({ status: 'ok', recipe: updated });
      },
      error: (err: unknown) => {
        this.savingSize.set(false);
        if (isVersionConflict(err)) this.conflict.set(true);
        else this.sizeError.set(isTooLarge(err) ? TOO_LARGE_MSG : "Couldn't save the new size. Try again.");
      },
    });
  }

  /** Compare dialog (current -> first size), then PUT the first size back with the backup removed. */
  protected confirmRestore(): void {
    const r = this.recipe();
    const original = r?.originalSize;
    if (!r || !original) return;
    const data: RestoreSizeData = {
      currentServings: r.servings,
      originalServings: original.servings,
      current: r.ingredients,
      original: original.ingredients,
      mode: this.mode(),
      clearsScaleBy: !!r.scaleBy && !original.ingredients.some((i) => i.id === r.scaleBy),
    };
    this.dialog
      .open<RestoreSizeDialog, RestoreSizeData, boolean>(RestoreSizeDialog, { data })
      .afterClosed()
      .subscribe((ok) => {
        if (ok === true) this.restore(r, original);
      });
  }

  private restore(r: Recipe, original: NonNullable<Recipe['originalSize']>): void {
    const { id, version, createdAt: _c, updatedAt: _u, deletedAt: _d, originalSize: _o, ...rest } = r;
    void [_c, _u, _d, _o];
    // scaleBy must name an ingredient in the same body; drop it if the original no longer has it.
    const { scaleBy, ...withoutScaleBy } = rest;
    const input: RecipeInput = {
      ...withoutScaleBy,
      ...(scaleBy && original.ingredients.some((i) => i.id === scaleBy) ? { scaleBy } : {}),
      servings: original.servings,
      ingredients: original.ingredients,
    };
    this.savingSize.set(true);
    this.sizeError.set(null);
    this.api.updateRecipe(id, input, version).subscribe({
      next: (updated) => {
        this.savingSize.set(false);
        this.resetScale();
        this.load.set({ status: 'ok', recipe: updated });
      },
      error: (err: unknown) => {
        this.savingSize.set(false);
        if (isVersionConflict(err)) this.conflict.set(true);
        else this.sizeError.set(isTooLarge(err) ? TOO_LARGE_MSG : "Couldn't restore the original size. Try again.");
      },
    });
  }

  protected imageSrc(key: string): string {
    return imageUrl(key);
  }

  protected step(delta: number): void {
    const r = this.recipe();
    if (!r) return;
    const next = Math.min(MAX_SERVINGS, Math.max(MIN_SERVINGS, this.servings() + delta));
    this.factor.set(next / r.servings);
    this.added.set(new Set());
  }

  /** Opens in ingredient mode when the recipe's scaleBy names an anchor ingredient, else Servings. */
  private openScaleMode(r: Recipe): void {
    const by = r.scaleBy && r.ingredients.find((i) => i.id === r.scaleBy && isScaleAnchor(i));
    this.scaleMode.set(by ? { ingredientId: by.id } : 'servings');
    this.resetScale();
  }

  protected chooseScale(ev: Event): void {
    const v = (ev.target as HTMLSelectElement).value;
    this.scaleMode.set(v === 'servings' ? 'servings' : { ingredientId: v });
    this.resetScale();
  }

  /** Back to the stored servings / stored anchor amount (factor 1). Non-destructive. */
  protected resetScale(): void {
    this.factor.set(1);
    this.amountText.set(null);
    this.amountUnit.set(null);
    this.scaleError.set(null);
    this.added.set(new Set());
  }

  protected setAmount(ev: Event): void {
    this.amountText.set((ev.target as HTMLInputElement).value);
    this.applyAnchor();
  }

  protected setUnit(ev: Event): void {
    this.amountUnit.set((ev.target as HTMLSelectElement).value as Unit);
    this.applyAnchor();
  }

  /** Recomputes the factor from the amount box; on bad input shows an error and keeps the previous factor. */
  private applyAnchor(): void {
    const a = this.anchor();
    if (!a) return;
    const res = anchorFactor(a, this.amountValue(), this.unitValue());
    if ('error' in res) {
      this.scaleError.set(res.error);
      return;
    }
    this.scaleError.set(null);
    this.factor.set(res.factor);
    this.added.set(new Set());
  }

  protected async toggleAwake(on: boolean): Promise<void> {
    this.awake.set(on);
    if (on) await this.acquire();
    else await this.release();
  }

  private async acquire(): Promise<void> {
    try {
      this.sentinel = (await (navigator as WakeLockNav).wakeLock?.request('screen')) ?? null;
    } catch {
      this.sentinel = null;
      this.awake.set(false);
    }
  }

  private async release(): Promise<void> {
    const s = this.sentinel;
    this.sentinel = null;
    try {
      await s?.release();
    } catch {
      /* already released */
    }
  }

  protected remove(): void {
    const r = this.recipe();
    if (!r?.id) return;
    this.deleter.confirmAndDelete(r.id, { onDeleted: () => void this.router.navigate(['/recipes']) }, r.title);
  }

  /**
   * One-tap add of a single ingredient to the target list, with Undo. When an unchecked item of the same name
   * is already on the list, the same duplicate question as the list screen is asked first (Add together when
   * the units match, Separate row, Cancel), so the amount is never dropped; Cancel adds nothing.
   */
  protected addOne(ingredientId: string): void {
    const ing = this.scaledIngredients().find((i) => i.id === ingredientId);
    if (!ing || this.adding.has(ingredientId)) return;
    const item = listItemFor(ing, this.mode());
    this.adding.add(ingredientId);
    this.listTarget
      .resolve()
      .pipe(
        switchMap((list) =>
          this.api.getList(list.id).pipe(
            switchMap((before) => {
              const dup = findDuplicate(before.items, item.name);
              const choice$: Observable<DuplicateChoice | undefined> = dup
                ? this.askDuplicate({
                    key: 0,
                    name: item.name,
                    existing: itemDisplayText(dup),
                    incoming: itemDisplayText(item),
                    canAddTogether: canAddTogether(dup, item),
                  })
                : of(undefined);
              return choice$.pipe(
                switchMap((choice) => {
                  if (dup && !choice) {
                    this.adding.delete(ingredientId); // Cancel changes nothing
                    return EMPTY;
                  }
                  const sent = choice ? { ...item, onDuplicate: choice } : item;
                  return this.api.addItems(list.id, [sent]).pipe(
                    map((res) => {
                      const known = new Set(before.items.map((it) => it.id));
                      return { list, choice, created: res.items.find((it) => !known.has(it.id)) };
                    }),
                  );
                }),
              );
            }),
          ),
        ),
      )
      .subscribe({
        next: ({ list, choice, created }) => {
          this.adding.delete(ingredientId);
          this.listTarget.remember(list.id);
          if (!created) {
            if (choice === 'add-together') {
              this.setAdded(ingredientId, true);
              this.snack.open(`Added to the ${item.name} on ${list.name}`, 'OK', { duration: 5000 });
            } else {
              // The name reached the list after it was read: nothing was added, so tap again to choose.
              this.snack.open(`${item.name} is already on ${list.name}. Tap again to choose what to do.`, 'OK', { duration: 5000 });
            }
            return;
          }
          this.setAdded(ingredientId, true);
          this.snack
            .open(`Added to ${list.name}`, 'Undo', { duration: 5000 })
            .onAction()
            .subscribe(() => {
              this.api.deleteItem(list.id, created.id).subscribe({
                next: () => this.setAdded(ingredientId, false),
                error: () => this.snack.open("Couldn't undo that", 'OK', { duration: 5000 }),
              });
            });
        },
        error: () => {
          this.adding.delete(ingredientId);
          this.snack.open("Couldn't add that ingredient", 'OK', { duration: 5000 });
        },
      });
  }

  /** The list screen's duplicate question for one item; the choice, or undefined on Cancel. */
  private askDuplicate(match: DuplicateMatch): Observable<DuplicateChoice | undefined> {
    return this.dialog
      .open<DuplicateAskDialog, { matches: DuplicateMatch[] }, DuplicateAnswer>(DuplicateAskDialog, { data: { matches: [match] } })
      .afterClosed()
      .pipe(map((answer) => answer?.[match.key]));
  }

  private setAdded(id: string, on: boolean): void {
    this.added.update((cur) => {
      const next = new Set(cur);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  /** Opens the add-to-list dialog with the ingredients as currently scaled and in the current unit mode. */
  protected addToList(): void {
    if (!this.recipe()) return;
    const data: AddToListData = { ingredients: this.scaledIngredients(), mode: this.mode() };
    this.dialog
      .open<AddToListDialog, AddToListData, AddToListResult>(AddToListDialog, { data })
      .afterClosed()
      .subscribe((res) => {
        if (!res) return;
        const noun = res.count === 1 ? 'item' : 'items';
        this.snack
          .open(`Added ${res.count} ${noun} to ${res.listName}`, 'View list', { duration: 8000 })
          .onAction()
          .subscribe(() => void this.router.navigate(['/lists']));
      });
  }
}
