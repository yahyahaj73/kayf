/**
 * Dynamic Expo config on top of app.json.
 *
 * - APP_VERSION_CODE: Android versionCode. Must grow with every build that
 *   users install, or Android refuses the update. CI passes its run number.
 * - EXPO_PUBLIC_DEMO=1: the offline demo build gets its own app id and name,
 *   so it can be installed next to the real app without conflicts.
 * - google-services.json (Firebase, for notifications) is written by CI from
 *   the GOOGLE_SERVICES_JSON secret; never committed. The demo has no Firebase.
 */
const { existsSync } = require('fs');
const { join } = require('path');

module.exports = ({ config }) => {
  const demo = process.env.EXPO_PUBLIC_DEMO === '1';
  const versionCode = Number(process.env.APP_VERSION_CODE || 1);
  const pkg = config.android.package + (demo ? '.demo' : '');

  return {
    ...config,
    name: demo ? 'كيف تجريبي' : config.name,
    android: {
      ...config.android,
      package: pkg,
      versionCode,
      // Google's map: the key comes from CI's GOOGLE_MAPS_KEY; without it the app draws its other map.
      ...(process.env.GOOGLE_MAPS_KEY ? { config: { googleMaps: { apiKey: process.env.GOOGLE_MAPS_KEY } } } : {}),
      ...(!demo && existsSync(join(__dirname, 'google-services.json'))
        ? { googleServicesFile: './google-services.json' }
        : {}),
    },
    ios: { ...config.ios, bundleIdentifier: config.ios.bundleIdentifier + (demo ? '.demo' : '') },
    plugins: [
      ...config.plugins,
      './plugins/with-release-signing',
      './plugins/with-arm64-only',
      './plugins/with-call-strings',
    ],
    extra: { ...config.extra, versionCode, demo },
  };
};
