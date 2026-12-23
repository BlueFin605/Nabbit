/**
 * The file check behind the Android download page (BR1.2, BR1.3, BR1.5). Pure: the request function is handed
 * in, so no rule here touches the network and the same inputs always give the same answer.
 */

/** The page's own address (C8). Changing it needs the release run's addresses changed with it (BR1.5). */
export const ANDROID_PAGE_PATH = '/android';

/** The latest install file's address (C8), written once here and published by a release run (BR2.5). */
export const ANDROID_APK_PATH = '/android/nabbit.apk';

/** The only file type the check accepts: the Android install type (BR1.2). */
export const INSTALL_FILE_TYPE = 'application/vnd.android.package-archive';

/** How long the check waits for an answer before it gives up (BR1.3). */
export const CHECK_TIMEOUT_MS = 10000;

/** What the check needs from an answer: a success flag, a status and a way to read one header. */
export interface InstallFileResponse {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
}

/** Asks the site about an address without downloading it; `signal` is aborted when the limit passes. */
export type InstallFileRequest = (address: string, signal: AbortSignal) => Promise<InstallFileResponse>;

export type InstallFileCheck = 'ok' | 'failed';

/**
 * `ok` only for a success status and a content type that starts with the Android install type. Anything else
 * (the home page answered for a missing file, a 404, a wrong type, a network error, no answer in time) is
 * `failed`. Never throws.
 */
export async function checkInstallFile(request: InstallFileRequest, timeoutMs: number): Promise<InstallFileCheck> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<'failed'>((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve('failed');
    }, timeoutMs);
  });
  const answer = (async (): Promise<InstallFileCheck> => {
    try {
      const response = await request(ANDROID_APK_PATH, controller.signal);
      const type = (response.headers.get('content-type') ?? '').trim().toLowerCase();
      return response.ok && type.startsWith(INSTALL_FILE_TYPE) ? 'ok' : 'failed';
    } catch {
      return 'failed';
    }
  })();
  try {
    return await Promise.race([answer, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
