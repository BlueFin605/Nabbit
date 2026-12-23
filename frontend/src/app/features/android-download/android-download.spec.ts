import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { ANDROID_APK_PATH, CHECK_TIMEOUT_MS, INSTALL_FILE_TYPE, type InstallFileRequest, type InstallFileResponse } from './android-download-check';
import { AndroidDownload, INSTALL_FILE_REQUEST, START_DOWNLOAD } from './android-download';

function answer(status: number, contentType: string): InstallFileResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? contentType : null) },
  };
}

interface Setup {
  fixture: ComponentFixture<AndroidDownload>;
  el: HTMLElement;
  requests: string[];
  started: string[];
  /** Resolve the oldest request still waiting. */
  resolveNext: (response: InstallFileResponse) => void;
}

/** Each request waits until the test answers it, so the "checking" state can be looked at. */
function render(): Setup {
  const requests: string[] = [];
  const started: string[] = [];
  const waiting: ((r: InstallFileResponse) => void)[] = [];
  const request: InstallFileRequest = (address) => {
    requests.push(address);
    return new Promise((resolve) => waiting.push(resolve));
  };
  TestBed.configureTestingModule({
    providers: [
      { provide: INSTALL_FILE_REQUEST, useValue: request },
      { provide: START_DOWNLOAD, useValue: (address: string) => started.push(address) },
    ],
  });
  const fixture = TestBed.createComponent(AndroidDownload);
  fixture.detectChanges();
  return {
    fixture,
    el: fixture.nativeElement as HTMLElement,
    requests,
    started,
    resolveNext: (response) => waiting.shift()?.(response),
  };
}

const q = (el: HTMLElement, id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);

/** Let the check's promises finish and the page redraw. */
async function settle(fixture: ComponentFixture<AndroidDownload>): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  fixture.detectChanges();
}

function tapDownload(s: Setup): void {
  q(s.el, 'android-download-button')!.click();
  s.fixture.detectChanges();
}

describe('AndroidDownload page (BR1.1, BR1.7, NFR7.1)', () => {
  it('shows the title, one line, the button, the three steps in order and the requirement, with no sign-in', () => {
    const { el, requests } = render();
    expect(el.querySelectorAll('h1')).toHaveLength(1);
    expect(el.querySelector('h1')!.textContent).toBe('Get Nabbit for Android');
    const button = q(el, 'android-download-button')!;
    expect(button.tagName).toBe('BUTTON');
    expect(button.textContent.trim()).toBe('Download the app');
    const steps = q(el, 'android-steps')!;
    expect(steps.tagName).toBe('OL');
    expect([...steps.querySelectorAll('li')].map((li) => li.textContent.trim())).toEqual([
      'Download the file.',
      'Open it and allow installs from this source if your phone asks.',
      'Open Nabbit and sign in.',
    ]);
    expect(q(el, 'android-requirement')!.textContent).toBe('Needs Android 7.0 or newer');
    expect(el.textContent).not.toMatch(/unofficial|unsafe/i);
    expect(el.textContent).not.toMatch(/sign in to|sign-in required/i);
    expect(requests).toEqual([]);
    expect(q(el, 'android-failure')).toBeNull();
  });

  it('keeps the failure and started areas empty on first view, inside a polite live region', () => {
    const { el } = render();
    const region = q(el, 'android-status')!;
    expect(region.getAttribute('role')).toBe('status');
    expect(region.getAttribute('aria-live')).toBe('polite');
    expect(region.textContent.trim()).toBe('');
  });
});

describe('AndroidDownload states (BR1.2, BR1.3, BR1.4)', () => {
  it('idle -> checking -> started: asks about the install file, then hands its address to the phone', async () => {
    const s = render();
    tapDownload(s);
    expect(s.requests).toEqual([ANDROID_APK_PATH]);
    expect(s.started).toEqual([]);
    const button = q(s.el, 'android-download-button')!;
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(button.textContent.trim()).toBe('Checking the file...');

    s.resolveNext(answer(200, INSTALL_FILE_TYPE));
    await settle(s.fixture);
    expect(s.started).toEqual([ANDROID_APK_PATH]);
    expect(q(s.el, 'android-started')).not.toBeNull();
    expect(q(s.el, 'android-failure')).toBeNull();
    expect(button.getAttribute('aria-busy')).toBe('false');
    expect(button.textContent.trim()).toBe('Download again');
  });

  it('starts nothing and shows the failure with Try again when the site answers its home page (W2)', async () => {
    const s = render();
    tapDownload(s);
    s.resolveNext(answer(200, 'text/html; charset=utf-8'));
    await settle(s.fixture);
    expect(s.started).toEqual([]);
    expect(q(s.el, 'android-failure')!.textContent).toBe("The download didn't finish");
    expect(q(s.el, 'android-retry')).not.toBeNull();
    expect(q(s.el, 'android-started')).toBeNull();
  });

  it('starts nothing on a 404', async () => {
    const s = render();
    tapDownload(s);
    s.resolveNext(answer(404, 'text/plain'));
    await settle(s.fixture);
    expect(q(s.el, 'android-failure')).not.toBeNull();
    expect(s.started).toEqual([]);
  });

  it('announces the failure in the live region and moves focus to Try again', async () => {
    const s = render();
    document.body.appendChild(s.el);
    tapDownload(s);
    s.resolveNext(answer(500, 'text/html'));
    await settle(s.fixture);
    const region = q(s.el, 'android-status')!;
    expect(region.contains(q(s.el, 'android-failure'))).toBe(true);
    expect(document.activeElement).toBe(q(s.el, 'android-retry'));
    s.el.remove();
  });

  it('Try again runs the check again from the start and can then succeed (failed -> checking -> started)', async () => {
    const s = render();
    tapDownload(s);
    s.resolveNext(answer(200, 'text/html'));
    await settle(s.fixture);
    q(s.el, 'android-retry')!.click();
    s.fixture.detectChanges();
    expect(s.requests).toHaveLength(2);
    expect(q(s.el, 'android-failure')).toBeNull();
    s.resolveNext(answer(200, INSTALL_FILE_TYPE));
    await settle(s.fixture);
    expect(s.started).toEqual([ANDROID_APK_PATH]);
  });

  it('Download again after started runs a second check', async () => {
    const s = render();
    tapDownload(s);
    s.resolveNext(answer(200, INSTALL_FILE_TYPE));
    await settle(s.fixture);
    tapDownload(s);
    expect(s.requests).toHaveLength(2);
    expect(q(s.el, 'android-download-button')!.getAttribute('aria-busy')).toBe('true');
  });

  it('ignores a second tap while checking: one check, one download', async () => {
    const s = render();
    tapDownload(s);
    tapDownload(s);
    tapDownload(s);
    expect(s.requests).toHaveLength(1);
    s.resolveNext(answer(200, INSTALL_FILE_TYPE));
    await settle(s.fixture);
    expect(s.started).toEqual([ANDROID_APK_PATH]);
  });
});

describe('AndroidDownload time limit (BR1.3)', () => {
  afterEach(() => jest.useRealTimers());

  it('fails after the limit when the request never answers, and offers Try again', async () => {
    jest.useFakeTimers();
    const started: string[] = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: INSTALL_FILE_REQUEST, useValue: () => new Promise(() => undefined) },
        { provide: START_DOWNLOAD, useValue: (a: string) => started.push(a) },
      ],
    });
    const fixture = TestBed.createComponent(AndroidDownload);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    q(el, 'android-download-button')!.click();
    await jest.advanceTimersByTimeAsync(CHECK_TIMEOUT_MS);
    fixture.detectChanges();
    expect(q(el, 'android-failure')).not.toBeNull();
    expect(q(el, 'android-retry')).not.toBeNull();
    expect(started).toEqual([]);
  });
});
