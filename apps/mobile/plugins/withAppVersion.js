const { buildInfo, versionCode } = require('./appVersion');

// The version is written once, in app.json: versionCode comes from it. Date and commit of a local
// build go into `extra.build`, which expo-constants embeds again at every Gradle build; an
// EXPO_PUBLIC_ variable would stay stale, because Gradle reuses the bundle when no source changes.
// See docs/processo.md, "Versioni".
module.exports = function withAppVersion(config) {
  const build = buildInfo(process.env);
  return {
    ...config,
    android: { ...config.android, versionCode: versionCode(config.version) },
    extra: build ? { ...config.extra, build } : config.extra,
  };
};
