/**
 * Ship arm64 phones only (every phone that can run «كيف»). Prebuilt native
 * libraries (WebRTC for calls) carry four CPU types; without this filter the
 * APK would be ~3x bigger for nothing.
 */
const { withAppBuildGradle } = require('expo/config-plugins');

module.exports = (config) =>
  withAppBuildGradle(config, (c) => {
    if (!c.modResults.contents.includes('abiFilters "arm64-v8a"')) {
      c.modResults.contents = c.modResults.contents.replace(
        /defaultConfig\s*\{/,
        (m) => `${m}\n        ndk { abiFilters "arm64-v8a" }`,
      );
    }
    return c;
  });
