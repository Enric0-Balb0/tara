// Pure part of withAppVersion: no Expo import, so Vitest and the local build scripts can load it.

// 0.2.1 -> 201, 1.0.0 -> 10000: Android needs a whole number that grows with every APK. Two digits
// each for the last two parts; past 99 the order would break, so the build stops.
function versionCode(version) {
  const parts = /^(0|[1-9]\d*)\.(0|[1-9]\d?)\.(0|[1-9]\d?)$/.exec(version ?? '');
  if (!parts) {
    throw new Error(`Versione "${version}" in app.json: servono tre numeri, gli ultimi due fino a 99`);
  }
  const [major, minor, patch] = parts.slice(1).map(Number);
  return major * 10000 + minor * 100 + patch;
}

// Day and commit of the build, from the local build scripts. Without the variables (dev server,
// CI) there is nothing to show; half or wrong values stop the build instead of reaching the app.
function buildInfo(env) {
  const { TARA_BUILD_DATE: date, TARA_BUILD_COMMIT: commit } = env;
  if (!date && !commit) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date ?? '')) {
    throw new Error('TARA_BUILD_DATE: serve una data come 2026-12-27');
  }
  const parts = /^([0-9a-f]{7,40})(-dirty)?$/.exec(commit ?? '');
  if (!parts) {
    throw new Error('TARA_BUILD_COMMIT: serve un commit come 9257f50 o 9257f50-dirty');
  }
  return { date, commit: parts[1], dirty: parts[2] !== undefined };
}

module.exports = { buildInfo, versionCode };
