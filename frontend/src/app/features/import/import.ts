import { HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, Injector, afterNextRender, computed, effect, inject, input, signal, viewChild, type OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { countSteps, flattenSteps, isStepGroup, type StepNode, type UnitMode } from '@nabbit/recipe-core';
import { RecipeEditor } from '../recipes/recipe-editor';
import { RecipeView } from '../recipes/recipe-view';
import { ImportActionBar, type ImportMode } from './import-action-bar';
import { ConfirmDialog, type ConfirmDialogData } from '../../shared/confirm-dialog';
import { imageUrl } from '../../core/api/image-url';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { ApiClient } from '../../core/api/api-client';
import { environment } from '../../../environments/environment';
import { stripTrackingParams } from './source-url';
import type { ImportErrorCode, ImportRequest, ImportResult, RecipeDraft, RecipeInput } from '../../core/api/api.types';

const FALLBACK = 'Paste the recipe text instead.';

/** Friendly copy per importer 422 code. */
export const IMPORT_ERROR_MESSAGES: Record<ImportErrorCode, string> = {
  bad_url: "That doesn't look like a valid link.",
  blocked_address: "We can't open that address.",
  too_large: 'That page is too big to import.',
  timeout: 'That site took too long to respond.',
  bad_status: "That site wouldn't let us read the page.",
  not_html: "That link isn't a web page.",
  not_image: "That image can't be used.",
  too_many_redirects: 'That link redirects too many times.',
  not_a_recipe: "That doesn't look like a recipe.",
  needs_text: "Instagram wouldn't let us read this post. Paste the caption (and the recipe comment if it's in the comments).",
};
/** needs_text for a non-Instagram page (client-rendered recipe the server could not read). */
export const NEEDS_TEXT_GENERIC_MESSAGE =
  "That site builds its recipes with JavaScript, so we can't read it. Copy the recipe text from the page and paste it here.";
/** needs_text for a YouTube URL (no transcript, or nothing usable came out of it). */
export const NEEDS_TEXT_YOUTUBE_MESSAGE =
  "Couldn't turn this video into a recipe automatically. On YouTube open the description and tap Show transcript, then paste the transcript (or the recipe text) here.";
/** A rerun / comment re-import came back after the user edited the draft: the edits win, the result is dropped. */
export const STALE_RESULT_MESSAGE = 'You edited the recipe while it was re-importing, so your edits were kept and the new result was not applied.';
/** Rerun with ignoreLinkedRecipe answered needs_text: there is no paste box while a draft is showing. */
export const RERUN_NO_TRANSCRIPT_MESSAGE = 'No transcript is available for this video, so the recipe page version is kept.';
/** A transcript rerun answered not_a_recipe: the linked-page draft stays (there is no paste box while a draft shows). */
export const RERUN_NOT_RECIPE_MESSAGE = "The video transcript doesn't look like a recipe, so the recipe page version is kept.";
export const RATE_LIMIT_MESSAGE = "You've imported a lot — try again in a while.";
export const GENERIC_ERROR_MESSAGE = "Couldn't import that recipe.";

const URL_RE = /https?:\/\/[^\s<>"']+/i;

/** First http(s) URL found in free text, minus trailing punctuation. */
export function firstUrl(text: string | undefined): string | undefined {
  const m = text ? URL_RE.exec(text) : null;
  return m ? m[0].replace(/[.,;:!?)\]]+$/, '') : undefined;
}

/** `https://` values go as `{url}`, anything else as `{text}`. */
export function toImportRequest(value: string): ImportRequest {
  const v = value.trim();
  return v.toLowerCase().startsWith('https://') ? { url: v } : { text: v };
}

const INSTAGRAM_HOSTS = new Set(['instagram.com', 'www.instagram.com', 'm.instagram.com', 'instagr.am']);

/** True for a URL whose hostname (one trailing dot ignored) is exactly instagram.com / www. / m. / instagr.am. */
export function isInstagramUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/\.$/, '');
    return INSTAGRAM_HOSTS.has(host) || (environment.extraInstagramHosts ?? []).includes(host);
  } catch {
    return false;
  }
}

const YOUTUBE_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be']);

/** True for an https URL whose hostname (one trailing dot ignored) is exactly youtube.com / www. / m. / youtu.be. */
export function isYoutubeUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase().replace(/\.$/, '');
    return u.protocol === 'https:' && (YOUTUBE_HOSTS.has(host) || (environment.extraYoutubeHosts ?? []).includes(host));
  } catch {
    return false;
  }
}

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;

/**
 * https://www.youtube.com/watch?v=<id> for a watch, youtu.be, /shorts/, /live/ or /embed/ URL, so share params (si,
 * feature, t, list...) are never sent or saved; undefined when there is no valid video id. An e2e fixture host
 * (environment.extraYoutubeHosts) keeps its own host. Mirrors the backend `canonicalYoutubeUrl`.
 */
export function canonicalYoutubeUrl(url: string): string | undefined {
  if (!isYoutubeUrl(url)) return undefined;
  const u = new URL(url);
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  const id = host === 'youtu.be' ? u.pathname.split('/')[1] : u.pathname === '/watch' ? u.searchParams.get('v') : /^\/(?:shorts|live|embed)\/([^/]+)\/?$/.exec(u.pathname)?.[1];
  if (!id || id === 'videoseries' || !YOUTUBE_ID.test(id)) return undefined; // embed/videoseries = a playlist
  return `https://${YOUTUBE_HOSTS.has(host) ? 'www.youtube.com' : host}/watch?v=${id}`;
}

const IG_POST_PATH =/^\/(?:[^/]+\/)?(p|reel|reels|tv)\/([A-Za-z0-9_-]+)\/?$/;

/**
 * Canonical form of an Instagram URL so share params (igsh, igshid, utm_source, rpxt, srtk...) are never sent or saved:
 * a post URL becomes https://www.instagram.com/{p|reel|reels|tv}/{id}/, any other URL loses its query and fragment.
 * Mirrors the backend `canonicalInstagramUrl`.
 */
export function canonicalInstagramUrl(url: string): string {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase().replace(/\.$/, '');
    const m = IG_POST_PATH.exec(u.pathname);
    if (m && INSTAGRAM_HOSTS.has(host)) return `https://www.instagram.com/${m[1]}/${m[2]}/`;
    u.search = '';
    u.hash = '';
    return u.toString();
  } catch {
    return url;
  }
}

type RunMode = 'fresh' | 'replace' | 'merge' | 'rerun';

/** Appends items of `extra` whose lower-cased text is not already in `base`. */
function appendNew<T>(base: T[], extra: T[], key: (t: T) => string): T[] {
  const norm = (s: string) => s.trim().toLowerCase();
  const seen = new Set(base.map((t) => norm(key(t))));
  const out = [...base];
  for (const t of extra) {
    const k = norm(key(t));
    if (k && !seen.has(k)) {
      seen.add(k);
      out.push(t);
    }
  }
  return out;
}

/**
 * Appends the steps of `extra` at the top level of `base`, skipping any whose lower-cased text already appears at any
 * depth of `base` (or earlier in `extra`). Extra groups keep their structure; groups left empty are dropped.
 */
function mergeSteps(base: StepNode[], extra: StepNode[]): StepNode[] {
  const norm = (s: string) => s.trim().toLowerCase();
  const seen = new Set(flattenSteps(base).map(norm));
  const fresh = (nodes: StepNode[]): StepNode[] => {
    const out: StepNode[] = [];
    for (const n of nodes) {
      if (isStepGroup(n)) {
        const steps = fresh(n.steps);
        if (steps.length > 0) out.push({ ...n, steps });
      } else {
        const k = norm(n);
        if (k && !seen.has(k)) {
          seen.add(k);
          out.push(n);
        }
      }
    }
    return out;
  };
  return [...base, ...fresh(extra)];
}

/** Adds the ingredients and steps of `extra` to `base`, skipping duplicates (same lower-cased text). Confidence is 'ai' if either side is. */
export function mergeDrafts(base: RecipeDraft, extra: RecipeDraft): RecipeDraft {
  return {
    ...base,
    confidence: base.confidence === 'ai' || extra.confidence === 'ai' ? 'ai' : base.confidence,
    recipe: {
      ...base.recipe,
      ingredients: appendNew(base.recipe.ingredients, extra.recipe.ingredients, (i) => i.original ?? i.name),
      steps: mergeSteps(base.recipe.steps, extra.recipe.steps),
    },
  };
}

/**
 * Recipe import and Web Share Target landing page (GET /import?title=&text=&url=).
 * Paste a link or text, preview the parsed draft, then save (POST /recipes) or discard.
 */
@Component({
  selector: 'app-import',
  imports: [RecipeEditor, RecipeView, ImportActionBar, MatButtonModule, MatFormFieldModule, MatInputModule, MatProgressSpinnerModule],
  styles: `
    :host { display: block; }
    .box { width: 100%; }
    .banner { padding: 12px 16px; border-radius: 12px; margin: 12px 0; background: var(--mat-sys-tertiary-container, #fde7b0); }
    .info { padding: 12px 16px; border-radius: 12px; margin: 8px 0; background: var(--mat-sys-secondary-container, #e8def8); }
    .comment-appender { margin: 16px 0; }
    .hint { margin: 4px 0 8px; }
    .comment-appender summary { cursor: pointer; margin-bottom: 8px; }
    .error { color: var(--mat-sys-error, #b3261e); margin: 8px 0; }
    .not-recipe { padding: 12px 16px; border-radius: 12px; margin: 8px 0; background: var(--mat-sys-tertiary-container, #fde7b0); }
    .not-recipe .actions { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
    .top { position: sticky; top: calc(var(--top-bar-h) + var(--timer-banner-h, 0px)); z-index: 2; background: var(--mat-sys-surface, #fff); }
    .candidates { display: flex; gap: 8px; flex-wrap: wrap; margin: 8px 0; }
    .candidate { padding: 0; border: 2px solid transparent; border-radius: 8px; background: none; cursor: pointer; }
    .candidate.chosen { border-color: var(--mat-sys-primary, #6750a4); }
    .source-banner { display: flex; align-items: center; gap: 8px 16px; flex-wrap: wrap; }
    .source-banner .text { flex: 1 1 auto; }
    .rerun-error { margin: 0 0 8px; }
    .loading { display: flex; align-items: center; gap: 12px; margin: 16px 0; }
  `,
  template: `
    <h1>Import a recipe</h1>

    @if (!draft()) {
      <mat-form-field class="box" appearance="outline">
        <mat-label>{{ needsText() ? (needsTextYoutube() ? 'Paste the transcript' : needsTextGeneric() ? 'Paste the recipe text' : 'Paste the caption') :'Paste a link or recipe text' }}</mat-label>
        <textarea #box matInput rows="4" [value]="value()" (input)="onInput($event)"></textarea>
      </mat-form-field>

      @if (info(); as i) {
        <p class="info" role="status">{{ i }}</p>
      }

      @if (error(); as e) {
        <p class="error" role="alert">{{ e }}</p>
      }

      @if (notRecipe(); as nr) {
        <div class="not-recipe" role="alert">
          <p>That doesn't look like a recipe@if (nr.reason) {: {{ nr.reason }}}</p>
          <div class="actions">
            <button mat-flat-button type="button" class="import-anyway" [disabled]="loading()" (click)="importAnyway()">Import anyway</button>
            <button mat-stroked-button type="button" class="paste-instead" (click)="pasteInstead()">Paste text instead</button>
          </div>
        </div>
      }

      @if (loading()) {
        <div class="loading" role="status" aria-live="polite">
          <mat-spinner diameter="28" />
          <span>Importing…</span>
        </div>
      }

      <button mat-flat-button type="button" class="import-btn" [disabled]="loading() || !value().trim()" (click)="doImport()">
        Import
      </button>
    } @else {
      @if (draft(); as d) {
        @if (d.confidence === 'heuristic') {
          <p class="banner" role="note">Check this one carefully — we guessed at the layout of this page.</p>
        }
        @if (d.confidence === 'ai') {
          <p class="banner" role="note">AI-assisted - check the ingredients</p>
        }
        @if (source()) {
          <div class="banner source-banner" role="note">
            <span class="text">{{ source() === 'linked-page' ? 'Imported from the recipe page linked in the video' : source() === 'transcript' ? 'From the video transcript - check quantities' : '' }}</span>
            @if (videoUrl(); as v) {
              @if (isYoutube(v)) {
              <a class="watch-video" [href]="v" target="_blank" rel="noopener noreferrer">Watch the video</a>
              }
            }
            @if (source() === 'linked-page') {
              <button mat-stroked-button type="button" class="use-transcript" [disabled]="loading() || editorDirty()" (click)="useTranscript()">
                Use the video transcript instead
              </button>
            }
          </div>
          @if (source() === 'linked-page' && editorDirty()) {
            <p class="hint rerun-hint" role="note">You've edited the recipe, so it can't be switched to the transcript (that would replace your edits). Save it as it is, or import the video again to start over.</p>
          }
          @if (rerunError(); as e) {
            <p class="error rerun-error" role="alert">{{ e }}</p>
          }
        }
        @if (isEmpty()) {
          @if (igSource()) {
            <p class="banner empty-banner" role="note">We couldn't find a recipe in the caption. If it's in a comment, paste it under "Recipe in a comment?" below, or fill it in yourself — the source link is kept.</p>
          } @else {
            <p class="banner empty-banner" role="note">We couldn't find a recipe there. Fill it in yourself — the source link is kept.</p>
          }
        }
        @if (igSource()) {
          <details class="comment-appender">
            <summary>Recipe in a comment? Paste it here to add it</summary>
            <mat-form-field class="box" appearance="outline">
              <mat-label>Paste the comment</mat-label>
              <textarea matInput rows="4" [value]="comment()" (input)="onComment($event)"></textarea>
            </mat-form-field>
            @if (editorDirty()) {
              <p class="hint" role="note">You've edited the recipe, so a comment can't be added now (re-importing would replace your edits). Add the comment's ingredients and steps in the editor instead.</p>
            }
            <button mat-stroked-button type="button" class="add-comment" [disabled]="loading() || !comment().trim() || editorDirty()" (click)="addComment()">
              Add and re-import
            </button>
            @if (error(); as e) {
              <p class="error" role="alert">{{ e }}</p>
            }
          </details>
        }
        <app-import-action-bar #topBar class="top" label="Import actions (top)" [mode]="mode()" [saving]="saving()" [busy]="loading()" (save)="onSave()" (edit)="toggleMode()" (discard)="discard()" />
        @if (loading()) {
          <div class="loading reimporting" role="status" aria-live="polite" aria-busy="true">
            <mat-spinner diameter="20" />
            <span>Re-importing…</span>
          </div>
        }
        @if (reimportNotice(); as n) {
          <p class="info reimport-notice" role="status">{{ n }}</p>
        }
        @if (mode() === 'preview') {
          @if (!d.recipe.imageKey && (chosenCandidate() || candidates().length)) {
            @if (chosenCandidate()) {
              <p class="photo-note" role="note">Photo found, will be saved</p>
              <button mat-button type="button" class="decline-photo" (click)="onCandidate(undefined); showOptions.set(false)">Don't use this photo</button>
            }
            @if (!showOptions()) {
              <button mat-button type="button" class="show-options" (click)="showOptions.set(true)">{{ chosenCandidate() ? 'Show photo options' : 'Use a found photo' }}</button>
            } @else {
              <div class="candidates">
                @for (c of candidates(); track c) {
                  <button type="button" class="candidate" [class.chosen]="c === chosenCandidate()" [attr.aria-pressed]="c === chosenCandidate()" aria-label="Use this photo" (click)="onCandidate(c)">
                    <img [src]="c" alt="" width="72" height="72" />
                  </button>
                }
              </div>
            }
          }
          <!-- 'original': amounts and temperatures as parsed from the source, so the "check the quantities" banners check what was read -->
          <app-recipe-view [recipe]="d.recipe" [imageUrl]="previewSrc()" [readOnly]="true" [mode]="previewMode" [resetKey]="d" />
          @if (saveError(); as e) {
            <p class="error" role="alert">{{ e }}</p>
          }
        } @else {
          <app-recipe-editor
            [recipe]="d.recipe"
            [previewImage]="chosenCandidate()"
            [candidates]="candidates()"
            (candidateChosen)="onCandidate($event)"
            [saving]="saving()"
            [error]="saveError()"
            [hideActions]="true"
            (saved)="save($event)"
          />
        }
        <app-import-action-bar label="Import actions (bottom)" [mode]="mode()" [saving]="saving()" [busy]="loading()" (save)="onSave()" (edit)="toggleMode()" (discard)="discard()" />
      }
    }
  `,
})
export class Import implements OnInit {
  private readonly api = inject(ApiClient);
  private readonly router = inject(Router);
  private readonly snack = inject(MatSnackBar);
  private readonly dialog = inject(MatDialog);
  private readonly injector = inject(Injector);

  /** Web Share Target query params, bound via withComponentInputBinding. */
  readonly title = input<string>();
  readonly text = input<string>();
  readonly url = input<string>();

  private readonly box = viewChild<ElementRef<HTMLTextAreaElement>>('box');
  private readonly editor = viewChild(RecipeEditor);
  private readonly topBar = viewChild<unknown, ElementRef<HTMLElement>>('topBar', { read: ElementRef });
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    // The action bar pins under the top bar and can wrap to two lines on a phone, so its height is not constant. The
    // recipe tabs pin just below it (never under it): measure it and hand the offset to them as a CSS variable.
    effect((onCleanup) => {
      const bar = this.topBar()?.nativeElement;
      if (!bar || typeof ResizeObserver === 'undefined') return;
      const apply = () =>
        this.host.nativeElement.style.setProperty('--recipe-tabs-top', `calc(var(--top-bar-h) + var(--timer-banner-h, 0px) + ${bar.getBoundingClientRect().height}px)`);
      apply();
      const observer = new ResizeObserver(apply);
      observer.observe(bar);
      onCleanup(() => observer.disconnect());
    });
  }
  /** The editor resets when the draft changes, so the appender is off while the user has unsaved edits. */
  protected readonly editorDirty = computed(() => this.edited() || (this.editor()?.dirty() ?? false));

  protected readonly mode = signal<ImportMode>('preview');
  /** The preview always shows the source's own units, whatever the shared units mode is. */
  protected readonly previewMode: UnitMode = 'original';
  /** True once edits made in the editor were carried back into the draft (the editor is gone in preview). */
  private readonly edited = signal(false);
  /** Whether the found photo is shown (third-party image only loads after an explicit tap). */
  protected readonly showOptions = signal(false);
  protected readonly saveError = signal<string | null>(null);
  protected readonly previewSrc = computed(() => {
    const key = this.draft()?.recipe.imageKey;
    return key ? imageUrl(key) : this.showOptions() ? this.chosenCandidate() : undefined;
  });

  protected readonly value = signal('');
  protected readonly loading = signal(false);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly draft = signal<RecipeDraft | null>(null);
  protected readonly candidates = signal<string[]>([]);
  /** The photo that will be fetched on save; undefined once the user supplies or removes their own. */
  protected readonly chosenCandidate = signal<string | undefined>(undefined);
  protected readonly isEmpty = computed(() => {
    const d = this.draft();
    return !!d && d.recipe.ingredients.length === 0 && countSteps(d.recipe.steps) === 0;
  });

  /** Non-error guidance shown above the box (the needs_text paste prompt). */
  protected readonly info = signal<string | null>(null);
  /** True after a needs_text response: the box now expects the pasted caption. */
  protected readonly needsText = signal(false);
  /** True when the needs_text came from a non-Instagram URL (generic message and label, no comment appender). */
  protected readonly needsTextGeneric = signal(false);
  /** True when the import came from an Instagram URL or an Instagram needs_text flow: offer the comment appender. */
  protected readonly igSource = signal(false);
  /** True when the needs_text came from a YouTube URL (transcript message and label). */
  protected readonly needsTextYoutube = signal(false);
  protected readonly comment = signal('');
  /** Where a YouTube draft came from, and the video it was made from. */
  protected readonly source = signal<'linked-page' | 'transcript' | undefined>(undefined);
  protected readonly videoUrl = signal<string | undefined>(undefined);
  /** Error from the "Use the video transcript instead" rerun; the current draft is kept. */
  protected readonly rerunError = signal<string | null>(null);
  /** A rerun / comment re-import result was dropped because the draft was edited meanwhile (always-visible notice). */
  protected readonly reimportNotice = signal<string | null>(null);

  /** Set after a not_a_recipe 422: the request to re-run with forceRecipe, and the model's reason. */
  protected readonly notRecipe = signal<{ request: ImportRequest; reason?: string } | null>(null);

  private sourceUrl: string | undefined;
  /** URL remembered across a needs_text round trip, applied as sourceUrl once the pasted text imports. */
  private pendingUrl: string | undefined;
  /** Caption the user pasted (needs_text or paste flow); unknown when the server auto-fetched it. */
  private caption: string | undefined;
  /** Key returned by images/import for a candidate, kept so a Save retry does not re-fetch. */
  private fetched: { candidate: string; imageKey: string } | undefined;

  protected toggleMode(): void {
    if (this.mode() === 'edit') {
      const e = this.editor();
      if (e) {
        if (e.dirty()) this.edited.set(true);
        const recipe = e.value();
        this.draft.update((d) => (d ? { ...d, recipe } : d));
      }
      this.mode.set('preview');
    } else {
      this.mode.set('edit');
    }
  }

  /**
   * Save from either bar: the editor owns the form in edit mode (its normalisation included, e.g. a blank title becomes
   * "Untitled recipe"); preview saves the draft as is. An empty or untitled draft would fail the backend, so preview
   * switches to the editor and saves through it once it has rendered.
   */
  protected onSave(): void {
    if (this.mode() === 'edit') {
      this.editor()?.requestSave();
      return;
    }
    const d = this.draft();
    if (!d) return;
    if (this.isEmpty() || !d.recipe.title.trim()) {
      this.mode.set('edit');
      afterNextRender(() => this.editor()?.requestSave(), { injector: this.injector });
      return;
    }
    this.save(d.recipe);
  }

  protected onCandidate(c: string | undefined): void {
    if (c !== this.fetched?.candidate) this.fetched = undefined;
    this.chosenCandidate.set(c);
  }

  ngOnInit(): void {
    const shared = this.url()?.trim() || firstUrl(this.text()) || this.text()?.trim() || '';
    if (shared) {
      this.value.set(shared);
      this.doImport();
    }
  }

  protected isYoutube(url: string | undefined): boolean {
    return isYoutubeUrl(url);
  }

  protected val(e: Event): string {
    return (e.target as HTMLInputElement | HTMLTextAreaElement).value;
  }

  protected onInput(e: Event): void {
    this.value.set(this.val(e));
  }

  protected doImport(): void {
    const v = this.value().trim();
    if (!v || this.loading()) return;
    // After needs_text the box holds a caption, sent as text even if it starts with https://. The exception is
    // a single https URL: the user gave up on the caption and pasted another link, so import it normally. In Instagram
    // caption mode an Instagram URL stays text (probably part of the caption); in generic mode any link resets.
    if (this.needsText() && /^https:\/\/\S+$/i.test(v) && (this.needsTextGeneric() || !isInstagramUrl(v))) {
      this.needsText.set(false);
      this.pendingUrl = undefined;
    }
    let request: ImportRequest = this.needsText() ? { text: v } : toImportRequest(v);
    if (request.url && isInstagramUrl(request.url)) request = { url: canonicalInstagramUrl(request.url) };
    else if (request.url && isYoutubeUrl(request.url)) request = { url: canonicalYoutubeUrl(request.url) ?? request.url };
    this.sourceUrl = request.url ? stripTrackingParams(request.url) : this.pendingUrl;
    this.caption = request.text;
    this.igSource.set(isInstagramUrl(request.url) || (this.needsText() && !this.needsTextGeneric()));
    // A pasted Instagram caption gets no not-a-recipe exit (as the server does for an auto-fetched caption): a
    // "recipe in the comments" caption must reach the preview and its comment appender.
    if (request.text && this.igSource()) request = { ...request, forceRecipe: true };
    this.run(request, 'fresh');
  }

  private run(request: ImportRequest, mode: RunMode): void {
    this.error.set(null);
    this.info.set(null);
    this.notRecipe.set(null);
    this.rerunError.set(null);
    this.reimportNotice.set(null);
    this.loading.set(true);
    this.api.importRecipe(request).subscribe({
      next: (res) => {
        this.needsText.set(false);
        // A rerun / comment re-import only starts on an unedited draft (its buttons are off while dirty), so a dirty
        // draft now means the user edited in the still-open editor meanwhile: keep their edits, drop the result.
        if (mode !== 'fresh' && this.editorDirty()) {
          this.loading.set(false);
          this.reimportNotice.set(STALE_RESULT_MESSAGE);
          return;
        }
        this.onResult(res, mode);
      },
      error: (err: unknown) => {
        this.loading.set(false);
        if (mode === 'fresh' && this.isNeedsText(err)) {
          this.pendingUrl = request.url ? stripTrackingParams(request.url) : this.pendingUrl;
          const youtube = isYoutubeUrl(this.pendingUrl);
          const generic = !!this.pendingUrl && !isInstagramUrl(this.pendingUrl);
          this.needsText.set(true);
          this.needsTextGeneric.set(generic);
          this.needsTextYoutube.set(youtube);
          this.value.set('');
          this.info.set(youtube ? NEEDS_TEXT_YOUTUBE_MESSAGE : generic ? NEEDS_TEXT_GENERIC_MESSAGE : IMPORT_ERROR_MESSAGES.needs_text);
        } else if (mode === 'rerun') {
          this.rerunError.set(
            this.isNeedsText(err) ? RERUN_NO_TRANSCRIPT_MESSAGE : this.isNotRecipe(err) ? RERUN_NOT_RECIPE_MESSAGE : this.messageFor(err, false),
          );
        } else if (mode === 'fresh' && this.isNotRecipe(err)) {
          this.notRecipe.set({ request, reason: (err.error as { reason?: string }).reason });
        } else {
          // only a fresh import has the paste box to fall back to
          this.error.set(this.messageFor(err, mode === 'fresh'));
        }
        if (mode === 'fresh') setTimeout(() => this.box()?.nativeElement.focus());
      },
    });
  }

  /** Re-runs the same video URL without the linked recipe page. A failure leaves the current draft in place. */
  protected useTranscript(): void {
    const url = this.sourceUrl;
    if (!url || this.loading() || this.editorDirty()) return;
    this.run({ url, ignoreLinkedRecipe: true }, 'rerun');
  }

  protected importAnyway(): void {
    const nr = this.notRecipe();
    if (!nr || this.loading()) return;
    this.run({ ...nr.request, forceRecipe: true }, 'fresh');
  }

  /** Dismisses the not_a_recipe panel; a URL stays in the box and is remembered as the source of the pasted text. */
  protected pasteInstead(): void {
    const nr = this.notRecipe();
    this.notRecipe.set(null);
    if (nr?.request.url) {
      this.pendingUrl = stripTrackingParams(nr.request.url);
      this.needsText.set(true);
      this.needsTextGeneric.set(!isInstagramUrl(this.pendingUrl));
      this.needsTextYoutube.set(isYoutubeUrl(this.pendingUrl));
    }
    setTimeout(() => this.box()?.nativeElement.focus());
  }

  protected onComment(e: Event): void {
    this.comment.set(this.val(e));
  }

  /**
   * Known caption (pasted here): re-imports caption + comment and REPLACES the draft with the result (spec 2c).
   * Unknown caption (auto-fetched server-side): imports just the comment and MERGES it into the preview,
   * appending new ingredients and steps and skipping duplicates (same lower-cased text).
   */
  protected addComment(): void {
    const c = this.comment().trim();
    if (!c || this.loading()) return;
    // forceRecipe: the user has said the comment holds the recipe, so there is no not-a-recipe exit here.
    if (this.caption) this.run({ text: `${this.caption}

${c}`, forceRecipe: true }, 'replace');
    else this.run({ text: c, forceRecipe: true }, 'merge');
  }

  private isNotRecipe(err: unknown): err is HttpErrorResponse {
    return err instanceof HttpErrorResponse && err.status === 422 && (err.error as { error?: string } | null)?.error === 'not_a_recipe';
  }

  private isNeedsText(err: unknown): boolean {
    return err instanceof HttpErrorResponse && err.status === 422 && (err.error as { error?: string } | null)?.error === 'needs_text';
  }

  private onResult(res: ImportResult, mode: RunMode): void {
    this.loading.set(false);
    const existing = this.draft();
    const incoming = mode === 'merge' && existing ? mergeDrafts(existing, res.draft) : res.draft;
    const recipe = { ...incoming.recipe };
    if (this.sourceUrl && !recipe.sourceUrl) recipe.sourceUrl = this.sourceUrl;
    this.draft.set({ ...incoming, recipe });
    this.mode.set('preview');
    this.edited.set(false);
    this.comment.set('');
    if (mode !== 'merge') {
      this.source.set(res.source);
      this.videoUrl.set(res.videoUrl);
    }
    // A comment re-import keeps the photo choice the user already has. A fresh import or a transcript rerun takes the
    // result's photos (none for a transcript, so the linked page's photo is not saved with the transcript recipe).
    if (mode === 'merge' || mode === 'replace') return;
    // Always offer the found photo(s) so they can be re-picked after declining.
    this.candidates.set(res.candidates?.length ? res.candidates : res.imageUrl ? [res.imageUrl] : []);
    this.fetched = undefined;
    this.chosenCandidate.set(res.candidates?.[0] ?? res.imageUrl);
  }

  /** `pasteFallback`: append "Paste the recipe text instead." (only where the paste box is showing). */
  private messageFor(err: unknown, pasteFallback: boolean): string {
    if (err instanceof HttpErrorResponse) {
      if (err.status === 429) return RATE_LIMIT_MESSAGE;
      if (err.status === 422) {
        const code = (err.error as { error?: string } | null)?.error as ImportErrorCode | undefined;
        const msg = (code && IMPORT_ERROR_MESSAGES[code]) ?? GENERIC_ERROR_MESSAGE;
        return pasteFallback ? `${msg} ${FALLBACK}` : msg;
      }
    }
    return GENERIC_ERROR_MESSAGE;
  }

  protected save(input: RecipeInput): void {
    if (this.saving()) return;
    this.saving.set(true);
    this.saveError.set(null);
    const chosen = this.chosenCandidate();
    if (input.imageKey || !chosen) {
      this.create(input);
      return;
    }
    if (this.fetched?.candidate === chosen) {
      this.create({ ...input, imageKey: this.fetched.imageKey });
      return;
    }
    this.api.importImage(chosen).subscribe({
      next: ({ imageKey }) => {
        this.fetched = { candidate: chosen, imageKey };
        this.create({ ...input, imageKey });
      },
      error: () => {
        this.snack.open('Saved without a photo - add one in the editor.', 'OK', { duration: 6000 });
        this.create(input);
      },
    });
  }

  private create(input: RecipeInput): void {
    this.api.createRecipe(input).subscribe({
      next: (created) => void this.router.navigate(['/recipes', created.id]),
      error: () => {
        this.saving.set(false);
        this.saveError.set("Couldn't save the recipe. Try again.");
      },
    });
  }

  /** Leaves without saving; asks first only when the draft was edited. */
  protected discard(): void {
    if (!this.editorDirty()) {
      void this.router.navigate(['/recipes']);
      return;
    }
    const data: ConfirmDialogData = {
      title: 'Discard this recipe?',
      message: "Your edits won't be saved.",
      confirmLabel: 'Discard',
      cancelLabel: 'Keep editing',
    };
    this.dialog
      .open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, { data })
      .afterClosed()
      .subscribe((ok) => {
        if (ok === true) void this.router.navigate(['/recipes']);
      });
  }
}
