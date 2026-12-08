import { NgTemplateOutlet } from '@angular/common';
import {
  Component,
  Directive,
  ElementRef,
  Injector,
  TemplateRef,
  ViewEncapsulation,
  afterNextRender,
  computed,
  contentChild,
  effect,
  inject,
  input,
  model,
  signal,
  untracked,
  type OnInit,
} from '@angular/core';
import { MatTabsModule, type MatTabChangeEvent } from '@angular/material/tabs';
import { TabMemory, type RecipeTab } from './tab-memory';

/** Marks the `ng-template` that holds the Ingredients panel. */
@Directive({ selector: 'ng-template[appIngredientsPanel]' })
export class IngredientsPanel {
  readonly template = inject<TemplateRef<unknown>>(TemplateRef);
}

/** Marks the `ng-template` that holds the Instructions panel. */
@Directive({ selector: 'ng-template[appInstructionsPanel]' })
export class InstructionsPanel {
  readonly template = inject<TemplateRef<unknown>>(TemplateRef);
}

const isTab = (v: unknown): v is RecipeTab => v === 'ingredients' || v === 'instructions';

/**
 * The Ingredients / Instructions tabs of a recipe. Presentational: it owns the remembered tab per recipe
 * (`TabMemory`) and nothing else. The tab bar sticks under the top bar; the page, not a panel, scrolls.
 *
 * `selectedTab` (two-way) is the consumer's handle on the tab. A write from outside switches the tab for this visit
 * without saving it; a person's tap or key press switches, saves (when `recipeId` is set) and is written back to it.
 */
@Component({
  selector: 'app-recipe-tabs',
  imports: [MatTabsModule, NgTemplateOutlet],
  encapsulation: ViewEncapsulation.None,
  styles: `
    app-recipe-tabs {
      display: block;
    }
    app-recipe-tabs .mat-mdc-tab-header {
      position: sticky;
      top: var(--recipe-tabs-top, calc(var(--top-bar-h, 0px) + var(--timer-banner-h, 0px)));
      z-index: 2;
      background: var(--mat-sys-surface, #fff);
    }
    /* Material clips and scrolls inside the tab body; the page must scroll instead, or the sticky bar, the scroll
       after a switch and the deep link's scrollIntoView would all act on an inner box. */
    app-recipe-tabs .mat-mdc-tab-body-wrapper,
    app-recipe-tabs .mat-mdc-tab-group .mat-mdc-tab-body.mat-mdc-tab-body-active,
    app-recipe-tabs .mat-mdc-tab-group .mat-mdc-tab-body-active > .mat-mdc-tab-body-content {
      overflow: visible;
    }
    app-recipe-tabs .mat-mdc-tab-header .mat-mdc-tab {
      min-height: 48px;
    }
  `,
  template: `
    <mat-tab-group
      animationDuration="0ms"
      [preserveContent]="true"
      mat-stretch-tabs
      dynamicHeight
      [selectedIndex]="index()"
      (selectedTabChange)="onTabChange($event)"
    >
      <mat-tab>
        <ng-template mat-tab-label><span data-testid="tab-ingredients">Ingredients</span></ng-template>
        <ng-template matTabContent>
          <ng-container *ngTemplateOutlet="ingredients()?.template ?? null" />
        </ng-template>
      </mat-tab>
      <mat-tab>
        <ng-template mat-tab-label
          ><span data-testid="tab-instructions">{{ instructionsLabel() }}</span></ng-template
        >
        <ng-template matTabContent>
          <ng-container *ngTemplateOutlet="instructions()?.template ?? null" />
        </ng-template>
      </mat-tab>
    </mat-tab-group>
  `,
})
export class RecipeTabs implements OnInit {
  private readonly memory = inject(TabMemory);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  /** Memory key; null turns memory off (the import preview). */
  readonly recipeId = input<string | null>(null);
  /** The consumer's handle on the tab (C1). Writes from outside are not saved. */
  readonly selectedTab = model<RecipeTab | null>(null);
  /** Which recipe is shown. A change resets the override and re-resolves the tab. Defaults to `recipeId`. */
  readonly resetKey = input<unknown>(undefined);
  /** Running timers, shown on the Instructions label while Ingredients is selected (C2). */
  readonly runningCount = input<number | null>(null);

  protected readonly ingredients = contentChild(IngredientsPanel);
  protected readonly instructions = contentChild(InstructionsPanel);

  private readonly active = signal<RecipeTab>('ingredients');
  protected readonly activeTab = this.active.asReadonly();
  protected readonly index = computed(() => (this.active() === 'instructions' ? 1 : 0));
  protected readonly instructionsLabel = computed(() => {
    const n = this.runningCount();
    if (this.active() !== 'ingredients' || typeof n !== 'number' || !Number.isInteger(n) || n < 1) return 'Instructions';
    return `Instructions · ${n} ${n === 1 ? 'timer' : 'timers'}`;
  });

  /** One-shot marker: the tab this component is about to switch to itself. Material also raises its change event for that. */
  private marker: RecipeTab | null = null;
  private lastKey: unknown;
  private ready = false;

  private readonly key = computed(() => this.resetKey() ?? this.recipeId());

  constructor() {
    // T2: a consumer write.
    effect(() => {
      const v = this.selectedTab();
      untracked(() => {
        if (this.ready && isTab(v)) this.switchTo(v);
      });
    });
    // T3: another recipe in the same component.
    effect(() => {
      const key = this.key();
      untracked(() => {
        if (!this.ready || Object.is(key, this.lastKey)) return;
        this.lastKey = key;
        this.selectedTab.set(null);
        this.switchTo(this.memory.read(this.recipeId()) ?? 'ingredients');
      });
    });
  }

  ngOnInit(): void {
    const override = this.selectedTab();
    this.active.set(isTab(override) ? override : (this.memory.read(this.recipeId()) ?? 'ingredients'));
    this.lastKey = this.key();
    this.ready = true;
  }

  /** Changes the tab from code. Does nothing when it is already shown, since no change event would clear the marker. */
  private switchTo(tab: RecipeTab): void {
    if (tab === this.active()) return;
    this.marker = tab;
    this.active.set(tab);
  }

  protected onTabChange(event: MatTabChangeEvent): void {
    const tab: RecipeTab = event.index === 1 ? 'instructions' : 'ingredients';
    const programmatic = this.marker === tab;
    this.marker = null;
    if (programmatic) return;
    const stuck = this.stuckOffset();
    this.active.set(tab);
    this.selectedTab.set(tab);
    this.memory.save(this.recipeId(), tab);
    if (stuck !== null) afterNextRender(() => this.scrollToPanel(stuck), { injector: this.injector });
  }

  /** The sticky offset when the tab bar is stuck (the page has scrolled past its normal place), else null. */
  private stuckOffset(): number | null {
    const header = this.header();
    if (!header) return null;
    const top = parseFloat(getComputedStyle(header).top);
    const offset = Number.isFinite(top) ? top : 0;
    return header.getBoundingClientRect().top <= offset + 1 ? offset : null;
  }

  /** Lands the new panel's first line directly under the stuck bar. */
  private scrollToPanel(offset: number): void {
    const header = this.header();
    const panel = this.host.nativeElement.querySelector<HTMLElement>('.mat-mdc-tab-body-active');
    if (!header || !panel) return;
    const top = window.scrollY + panel.getBoundingClientRect().top - offset - header.getBoundingClientRect().height;
    window.scrollTo({ top: Math.max(0, top) });
  }

  private header(): HTMLElement | null {
    return this.host.nativeElement.querySelector<HTMLElement>('.mat-mdc-tab-header');
  }
}
