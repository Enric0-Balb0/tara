// Pure part of withShortCmakeStaging: no Expo import, so Vitest can load it alone.

const MARKER = '// tara: short CMake staging dir';
const BLOCK = new RegExp(`\\s*${MARKER}\\r?\\n[^\\r\\n]*\\r?\\n?`, 'g');

// Writes the staging directory at the end of android/app/build.gradle, replacing the one of an
// earlier prebuild. Without a directory the line goes away, and a file that never had it stays
// as it is.
function addCmakeStaging(contents, dir) {
  // Letters, digits and plain path characters only: the value ends up inside Groovy code.
  if (dir && !/^[A-Za-z]:[\\/][\w\\/.-]*$|^\/[\w/.-]+$/.test(dir)) {
    throw new Error('TARA_CMAKE_STAGING_DIR: serve un percorso assoluto semplice, per esempio C:/tbx');
  }
  const clean = contents.includes(MARKER) ? `${contents.replace(BLOCK, '').trimEnd()}\n` : contents;
  if (!dir) return clean;
  const path = dir.replaceAll('\\', '/');
  return `${clean.trimEnd()}\n\n${MARKER}\nandroid.externalNativeBuild.cmake.buildStagingDirectory = file('${path}')\n`;
}

module.exports = { addCmakeStaging };
