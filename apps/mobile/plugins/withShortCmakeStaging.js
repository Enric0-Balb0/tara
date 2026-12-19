const { withAppBuildGradle } = require('expo/config-plugins');

const { addCmakeStaging } = require('./cmakeStaging');

// Local Windows builds: CMake's default staging folder goes over the 260 character limit with
// the react-native-gesture-handler codegen. TARA_CMAKE_STAGING_DIR (C:/tbx) moves it to a short
// path; without the variable (CI, EAS) the project does not change. See docs/processo.md.
module.exports = function withShortCmakeStaging(config) {
  return withAppBuildGradle(config, (gradle) => {
    gradle.modResults.contents = addCmakeStaging(
      gradle.modResults.contents,
      process.env.TARA_CMAKE_STAGING_DIR,
    );
    return gradle;
  });
};
