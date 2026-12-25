const { withAppBuildGradle } = require('expo/config-plugins');

/**
 * Signs Android release builds with the release key when these
 * environment variables are set (they are only set in CI):
 *   DEVCHAT_KEYSTORE_FILE, DEVCHAT_KEYSTORE_PASSWORD,
 *   DEVCHAT_KEY_ALIAS, DEVCHAT_KEY_PASSWORD
 * Without them (local builds) Expo's default debug signing is kept.
 */
const MARKER = '// devchat-release-signing';

module.exports = function withReleaseSigning(config) {
  return withAppBuildGradle(config, (cfg) => {
    let gradle = cfg.modResults.contents;
    if (gradle.includes(MARKER)) return cfg;

    gradle = gradle.replace(
      /signingConfigs\s*\{/,
      `signingConfigs {
        ${MARKER}
        release {
            if (System.getenv('DEVCHAT_KEYSTORE_FILE')) {
                storeFile file(System.getenv('DEVCHAT_KEYSTORE_FILE'))
                storePassword System.getenv('DEVCHAT_KEYSTORE_PASSWORD')
                keyAlias System.getenv('DEVCHAT_KEY_ALIAS')
                keyPassword System.getenv('DEVCHAT_KEY_PASSWORD')
            }
        }`,
    );

    // Inside buildTypes.release, use the release key when it is configured.
    gradle = gradle.replace(
      /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig\s+signingConfigs\.debug/,
      `$1signingConfig System.getenv('DEVCHAT_KEYSTORE_FILE') ? signingConfigs.release : signingConfigs.debug`,
    );

    cfg.modResults.contents = gradle;
    return cfg;
  });
};
