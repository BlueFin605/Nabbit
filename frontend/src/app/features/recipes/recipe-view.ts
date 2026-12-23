import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, input, model, output, type TemplateRef } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import {
  convertStepTemperatures,
  formatQuantity,
  mapSteps,
  type StepGroup,
  type StepNode,
  type UnitMode,
} from '@nabbit/recipe-core';
import type { RecipeInput } from '../../core/api/api.types';
import { IngredientsPanel, InstructionsPanel, RecipeTabs } from './recipe-tabs';
import type { RecipeTab } from './tab-memory';

/** The fields the view needs; satisfied by a saved recipe and by an unsaved draft (no id/version). */
export type RecipeViewModel = Pick<RecipeInput, 'title' | 'ingredients' | 'steps'> &
  Partial<Pick<RecipeInput, 'sourceUrl' | 'tags'>>;

/**
 * What the `stepEnd` template (C3) is rendered with, once after every step (never after a group heading).
 * `$implicit` is the step's path: its index at each level of nesting, e.g. `[2, 1]` for the second step in group 2.
 */
export interface StepEndContext {
  $implicit: number[];
  /** The step text exactly as shown (temperatures converted in Metric and Imperial mode, untouched in As written). */
  stepText: string;
  recipeId: string | null;
}

/**
 * Presentational recipe content: photo, title, Ingredients / Instructions tabs, tags and source.
 * No API or router. Ingredients are shown as given (the caller scales them), in the chosen unit mode. Scale controls and other
 * interactive extras are projected into the `[controls]` slot by the caller, above the tab bar.
 */
@Component({
  selector: 'app-recipe-view',
  imports: [NgTemplateOutlet, MatButtonModule, RecipeTabs, IngredientsPanel, InstructionsPanel],
  styleUrl: './recipe-view.scss',
  template: `
    @if (imageUrl(); as src) {
      <img class="photo" [src]="src" alt="" />
    }
    <h1>{{ recipe().title }}</h1>
    @if (readOnly() && recipe().tags?.length) {
      <ul class="tags" aria-label="Tags">
        @for (t of recipe().tags; track t) {
          <li>{{ t }}</li>
        }
      </ul>
    }

    <ng-content select="[controls]" />

    <app-recipe-tabs
      [recipeId]="recipeId()"
      [(selectedTab)]="selectedTab"
      [runningCount]="runningCount()"
      [resetKey]="resetKey() ?? recipeId()"
    >
      <ng-template appIngredientsPanel>
        <h2 class="cdk-visually-hidden">Ingredients</h2>
        @if (lines().length) {
          <ul class="ingredients">
            @for (line of lines(); track line.id) {
              <li [class.fixed]="line.fixed">
                <span class="qty">{{ line.text }}</span>
                @if (line.note) {
                  <span class="note">, {{ line.note }}</span>
                }
                @if (!readOnly()) {
                  <button
                    mat-icon-button
                    type="button"
                    class="add-one"
                    [attr.aria-label]="'Add ' + line.name + ' to shopping list'"
                    (click)="addOne.emit(line.id)"
                  >
                    <span aria-hidden="true">{{ added().has(line.id) ? '✓' : '+' }}</span>
                  </button>
                }
              </li>
            }
          </ul>
        } @else {
          <p class="empty">No ingredients listed</p>
        }
      </ng-template>
      <ng-template appInstructionsPanel>
        <h2 class="cdk-visually-hidden">Instructions</h2>
        @if (steps().length) {
          <ol class="steps">
            <ng-container *ngTemplateOutlet="stepList; context: { $implicit: steps(), path: [] }" />
          </ol>
        } @else {
          <p class="empty">No steps listed</p>
        }
      </ng-template>
    </app-recipe-tabs>

    @if (recipe().sourceUrl; as url) {
      <p class="source"><a [href]="url" target="_blank" rel="noopener noreferrer">Source</a></p>
    }

    <ng-template #stepList let-nodes let-prefix="path">
      @for (n of nodes; track $index) {
        @let path = childPath(prefix, $index);
        @if (isString(n)) {
          <li [attr.id]="stepId(path)" tabindex="-1" data-testid="step">
            {{ n }}
            @if (stepEnd(); as tpl) {
              <ng-container *ngTemplateOutlet="tpl; context: { $implicit: path, stepText: n, recipeId: recipeId() }" />
            }
          </li>
        } @else {
          @let g = asGroup(n);
          <li class="group">
            @if (g.heading) {
              <h3>{{ g.heading }}</h3>
            }
            <ol>
              <ng-container *ngTemplateOutlet="stepList; context: { $implicit: g.steps, path: path }" />
            </ol>
          </li>
        }
      }
    </ng-template>
  `,
})
export class RecipeView {
  readonly recipe = input.required<RecipeViewModel>();
  /** Resolved photo URL (e.g. a preview of an unsaved draft's image). */
  readonly imageUrl = input<string>();
  /** Hides the shopping-list buttons (and shows tags). Default true. */
  readonly readOnly = input(true);
  /** How amounts and step temperatures are shown. Defaults to as written. */
  readonly mode = input<UnitMode>('original');
  /** Ingredient ids to show as already added to the list. */
  readonly added = input<ReadonlySet<string>>(new Set());
  readonly addOne = output<string>();

  /** The saved recipe's id; the key for remembering its tab. Null (the import preview) turns memory off. */
  readonly recipeId = input<string | null>(null);
  /** The shown tab (C1). A write from outside is not remembered; a person's choice is written back. */
  readonly selectedTab = model<RecipeTab | null>(null);
  /** Running timers, shown on the Instructions tab label while Ingredients is selected (C2). */
  readonly runningCount = input<number | null>(null);
  /** Rendered once after every step's text (C3). */
  readonly stepEnd = input<TemplateRef<StepEndContext> | null>(null);
  /** Which recipe is shown; a change resets the tab. Defaults to `recipeId`. Never pass the recipe object. */
  readonly resetKey = input<unknown>(undefined);

  protected readonly lines = computed(() =>
    this.recipe().ingredients.map((i) => ({
      id: i.id,
      name: i.name,
      text: formatQuantity(i, this.mode()),
      note: i.note,
      fixed: !i.scalable,
    })),
  );
  protected readonly steps = computed((): StepNode[] => {
    const steps = this.recipe().steps;
    const mode = this.mode();
    return mode === 'original' ? steps : mapSteps(steps, (text) => convertStepTemperatures(text, mode));
  });

  protected isString(n: StepNode): n is string {
    return typeof n === 'string';
  }

  /** Narrows a non-string node inside the recursive (untyped `let-nodes`) template context. */
  protected asGroup(n: StepNode): StepGroup {
    return n as StepGroup;
  }

  /** The path of the node at `index` under `prefix` (an index per level of nesting). */
  protected childPath(prefix: readonly number[], index: number): number[] {
    return [...prefix, index];
  }

  /** The DOM anchor of a step. Built only from integer indexes, never from recipe text. */
  protected stepId(path: readonly number[]): string {
    return `step-${path.join('-')}`;
  }
}
