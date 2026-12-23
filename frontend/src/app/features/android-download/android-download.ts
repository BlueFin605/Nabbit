import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  InjectionToken,
  Injector,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import {
  ANDROID_APK_PATH,
  CHECK_TIMEOUT_MS,
  checkInstallFile,
  type InstallFileRequest,
} from './android-download-check';

/** The small "headers only" request the check makes. Specs hand in a stand-in; the default is a real HEAD request. */
export const INSTALL_FILE_REQUEST = new InjectionToken<InstallFileRequest>('INSTALL_FILE_REQUEST', {
  providedIn: 'root',
  factory: () => (address, signal) => fetch(address, { method: 'HEAD', signal, cache: 'no-store' }),
});

/** Sends the phone to the install file's address; the file arrives as an attachment, so the page stays open. */
export const START_DOWNLOAD = new InjectionToken<(address: string) => void>('START_DOWNLOAD', {
  providedIn: 'root',
  factory: () => (address) => window.location.assign(address),
});

export type DownloadState = 'idle' | 'checking' | 'started' | 'failed';

/**
 * The public Android download page (S11, BR1.1 to BR1.7). Opens signed in or out, collects nothing, and starts
 * the download only after the install file has been confirmed to be there with the Android install type.
 */
@Component({
  selector: 'app-android-download',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule],
  styles: `
    :host { display: block; max-width: 36rem; margin: 0 auto; padding: 16px; }
    h1 { margin: 0 0 8px; font-size: 1.5rem; }
    p { margin: 0 0 16px; }
    ol { margin: 24px 0 16px; padding-left: 24px; }
    li { margin-bottom: 8px; }
    .requirement { font-size: 0.875rem; opacity: 0.8; }
    .status { margin-top: 16px; }
  `,
  template: `
    <h1>Get Nabbit for Android</h1>
    <p>Nabbit keeps your recipes, timers and shopping lists in your pocket.</p>
    <button
      mat-flat-button
      type="button"
      data-testid="android-download-button"
      [attr.aria-busy]="state() === 'checking'"
      (click)="download()"
    >
      {{ buttonLabel() }}
    </button>
    <ol data-testid="android-steps">
      <li>Download the file.</li>
      <li>Open it and allow installs from this source if your phone asks.</li>
      <li>Open Nabbit and sign in.</li>
    </ol>
    <p class="requirement" data-testid="android-requirement">Needs Android 7.0 or newer</p>
    <div class="status" role="status" aria-live="polite" data-testid="android-status">
      @if (state() === 'failed') {
        <p data-testid="android-failure">The download didn't finish</p>
        <button
          mat-flat-button
          type="button"
          data-testid="android-retry"
          (click)="download()"
        >
          Try again
        </button>
      } @else if (state() === 'started') {
        <p data-testid="android-started">The download has started. Open the file when it finishes.</p>
      }
    </div>
  `,
})
export class AndroidDownload {
  private readonly request = inject(INSTALL_FILE_REQUEST);
  private readonly start = inject(START_DOWNLOAD);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly state = signal<DownloadState>('idle');

  protected buttonLabel(): string {
    switch (this.state()) {
      case 'checking':
        return 'Checking the file...';
      case 'started':
        return 'Download again';
      default:
        return 'Download the app';
    }
  }

  /** One check at a time (BR1.4): a tap while checking does nothing. */
  protected async download(): Promise<void> {
    if (this.state() === 'checking') return;
    this.state.set('checking');
    const result = await checkInstallFile(this.request, CHECK_TIMEOUT_MS);
    if (result === 'ok') {
      this.state.set('started');
      this.start(ANDROID_APK_PATH);
      return;
    }
    this.state.set('failed');
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLButtonElement>('[data-testid="android-retry"]')?.focus(), { injector: this.injector });
  }
}
