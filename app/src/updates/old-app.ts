/**
 * Builds up to this one are the old app (another package and signing key):
 * they can't update the app of today, so they are kept apart and never offered.
 */
export const LAST_OLD_BUILD = 1000;
export const isOldApp = (r: { versionCode: number }) => r.versionCode <= LAST_OLD_BUILD;
