import { describe, expect, it } from 'vitest';

import { addCmakeStaging } from './cmakeStaging.js';

const GRADLE = 'android {\n}\n';

describe('addCmakeStaging', () => {
  it('leaves the file alone without a directory', () => {
    expect(addCmakeStaging(GRADLE, undefined)).toBe(GRADLE);
    expect(addCmakeStaging(GRADLE, '')).toBe(GRADLE);
  });

  it('appends the staging directory with forward slashes', () => {
    const line = "android.externalNativeBuild.cmake.buildStagingDirectory = file('C:/tbx')";
    expect(addCmakeStaging(GRADLE, 'C:/tbx')).toContain(line);
    expect(addCmakeStaging(GRADLE, 'C:\\tbx')).toContain(line);
    expect(addCmakeStaging(GRADLE, '/tmp/tbx')).toContain("file('/tmp/tbx')");
  });

  it('adds the line only once', () => {
    const once = addCmakeStaging(GRADLE, 'C:/tbx');
    expect(addCmakeStaging(once, 'C:/tbx')).toBe(once);
  });

  it('rejects relative paths and characters that would break the Groovy string', () => {
    for (const dir of ['tbx', "C:/a'b", 'C:/a$b', 'C:/a\nb']) {
      expect(() => addCmakeStaging(GRADLE, dir)).toThrow('TARA_CMAKE_STAGING_DIR');
    }
  });
});
