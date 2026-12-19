// Pure part of withShortCmakeStaging: no Expo import, so Vitest can load it alone.

const MARKER = '// tara: short CMake staging dir';

// Appends the staging directory to android/app/build.gradle. Without a directory, or when the
// line is already there, the file stays as it is.
function addCmakeStaging(contents, dir) {
  if (!dir || contents.includes(MARKER)) return contents;
  // Letters, digits and plain path characters only: the value ends up inside Groovy code.
  if (!/^[A-Za-z]:[\\/][\w\\/.-]*$|^\/[\w/.-]+$/.test(dir)) {
    throw new Error('TARA_CMAKE_STAGING_DIR: serve un percorso assoluto semplice, per esempio C:/tbx');
  }
  const path = dir.replaceAll('\\', '/');
  return `${contents.trimEnd()}\n\n${MARKER}\nandroid.externalNativeBuild.cmake.buildStagingDirectory = file('${path}')\n`;
}

module.exports = { addCmakeStaging };
