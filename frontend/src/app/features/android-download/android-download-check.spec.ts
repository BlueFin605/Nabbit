import {
  ANDROID_APK_PATH,
  ANDROID_PAGE_PATH,
  CHECK_TIMEOUT_MS,
  INSTALL_FILE_TYPE,
  checkInstallFile,
  type InstallFileRequest,
} from './android-download-check';

function reply(status: number, contentType: string | null): InstallFileRequest {
  return () =>
    Promise.resolve({
      ok: status >= 200 && status < 300,
      status,
      headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? contentType : null) },
    });
}

describe('checkInstallFile (BR1.2, BR1.3)', () => {
  afterEach(() => jest.useRealTimers());

  it('is ok for a success status with the Android install type', async () => {
    await expect(checkInstallFile(reply(200, INSTALL_FILE_TYPE), CHECK_TIMEOUT_MS)).resolves.toBe('ok');
  });

  it('is ok when the type carries extra parameters or different letter case', async () => {
    await expect(checkInstallFile(reply(200, `${INSTALL_FILE_TYPE.toUpperCase()}; charset=binary`), CHECK_TIMEOUT_MS)).resolves.toBe('ok');
  });

  it('fails when the site answers the home page for a missing file (200 text/html)', async () => {
    await expect(checkInstallFile(reply(200, 'text/html; charset=utf-8'), CHECK_TIMEOUT_MS)).resolves.toBe('failed');
  });

  it('fails on a 404 even when the type looks right', async () => {
    await expect(checkInstallFile(reply(404, INSTALL_FILE_TYPE), CHECK_TIMEOUT_MS)).resolves.toBe('failed');
  });

  it('fails on a wrong type such as a zip, and on a missing type', async () => {
    await expect(checkInstallFile(reply(200, 'application/zip'), CHECK_TIMEOUT_MS)).resolves.toBe('failed');
    await expect(checkInstallFile(reply(200, null), CHECK_TIMEOUT_MS)).resolves.toBe('failed');
  });

  it('fails, without throwing, on a network error or a synchronous throw', async () => {
    await expect(checkInstallFile(() => Promise.reject(new Error('offline')), CHECK_TIMEOUT_MS)).resolves.toBe('failed');
    await expect(
      checkInstallFile(() => {
        throw new Error('boom');
      }, CHECK_TIMEOUT_MS),
    ).resolves.toBe('failed');
  });

  it('asks about the install file address only', async () => {
    const seen: string[] = [];
    await checkInstallFile((address) => {
      seen.push(address);
      return reply(200, INSTALL_FILE_TYPE)(address, new AbortController().signal);
    }, CHECK_TIMEOUT_MS);
    expect(seen).toEqual([ANDROID_APK_PATH]);
  });

  it('fails and aborts the request when there is no answer within the limit', async () => {
    jest.useFakeTimers();
    let signal: AbortSignal | undefined;
    const never: InstallFileRequest = (_address, s) => {
      signal = s;
      return new Promise(() => undefined);
    };
    const result = checkInstallFile(never, CHECK_TIMEOUT_MS);
    await jest.advanceTimersByTimeAsync(CHECK_TIMEOUT_MS - 1);
    expect(signal?.aborted).toBe(false);
    await jest.advanceTimersByTimeAsync(1);
    await expect(result).resolves.toBe('failed');
    expect(signal?.aborted).toBe(true);
  });
});

describe('address constants (BR1.5, NFR4.1, NFR9.1)', () => {
  it('state the page address and the install file address exactly', () => {
    expect(ANDROID_PAGE_PATH).toBe('/android');
    expect(ANDROID_APK_PATH).toBe('/android/nabbit.apk');
    expect(INSTALL_FILE_TYPE).toBe('application/vnd.android.package-archive');
    expect(CHECK_TIMEOUT_MS).toBe(10000);
  });
});
