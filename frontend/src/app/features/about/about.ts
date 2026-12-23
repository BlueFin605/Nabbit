import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { NATIVE_SHELL } from '../../core/native/native-tokens';
import type { UpdateResult } from '../../core/native/diagnostics';

/** Words for the last update result; short and free of any reply text. */
export function describeUpdate(result: UpdateResult | null): string {
  if (!result) return 'No update yet';
  switch (result.kind) {
    case 'applied':
      return `Updated to ${result.version}`;
    case 'rolled-back':
      return `Update ${result.version} did not start and was rolled back`;
    case 'refused':
      return `Update refused (${result.reason})`;
    case 'check-failed':
      return `Update check failed (${result.reason})`;
  }
}

/** About the app (Android app only): installed version, web part version and the last update result (NFR10.1). */
@Component({
  selector: 'app-about',
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host { display: block; padding: 16px; }
    h1 { margin: 0 0 16px; font-size: 1.5rem; }
    dl { display: grid; grid-template-columns: max-content 1fr; gap: 8px 16px; margin: 0; }
    dt { font-weight: 600; }
    dd { margin: 0; overflow-wrap: anywhere; }
  `,
  template: `
    <h1>About the app</h1>
    @if (info(); as i) {
      <dl>
        <dt>App version</dt>
        <dd data-testid="about-app-version">{{ i.installedVersion }}</dd>
        <dt>Web part version</dt>
        <dd data-testid="about-web-version">{{ i.webVersion }}</dd>
        <dt>Last update</dt>
        <dd data-testid="about-last-update">{{ lastUpdate() }}</dd>
      </dl>
    } @else {
      <p data-testid="about-web-note">These details are shown in the Android app.</p>
    }
  `,
})
export class About {
  private readonly shell = inject(NATIVE_SHELL);
  protected readonly info = () => this.shell?.diagnostics.snapshot() ?? null;
  protected readonly lastUpdate = () => describeUpdate(this.info()?.lastUpdate ?? null);
}
