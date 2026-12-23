import type { CapacitorConfig } from '@capacitor/cli';

/**
 * Android shell settings. The web view serves the app from https://localhost (the secure scheme), never from the
 * site's own address, so the app cannot answer requests to the site (update files included) from its own storage.
 * Navigation to any other address is left at Capacitor's default: only the app's own origin loads in the web view,
 * everything else (the Hosted UI included) opens in the phone's browser.
 */
const config: CapacitorConfig = {
  appId: 'com.bluefin605.nabbit',
  appName: 'Nabbit',
  webDir: 'dist-app/browser',
  server: { androidScheme: 'https', cleartext: false },
  android: { allowMixedContent: false, webContentsDebuggingEnabled: false },
  plugins: {
    // Manual mode: the app's own update service decides what to download. A web part not confirmed within
    // 10 seconds of starting is rolled back by the plugin.
    CapacitorUpdater: { autoUpdate: false, appReadyTimeout: 10000, statsUrl: '', updateUrl: '', channelUrl: '' },
  },
};

export default config;
