//   node --test scripts/check-doc-links.test.mjs
import assert from 'node:assert/strict';
import { normalize } from 'node:path';
import { test } from 'node:test';

import { anchors, brokenLinks, relativeLinks, slug } from './check-doc-links.mjs';

function check(files) {
  const byPath = new Map(Object.entries(files).map(([path, text]) => [normalize(path), text]));
  const disk = { exists: (path) => byPath.has(normalize(path)), read: (path) => byPath.get(normalize(path)) };
  return brokenLinks(Object.keys(files)[0], disk);
}

test('gives headings the anchors GitHub gives them', () => {
  assert.equal(slug('Attività e priorità'), 'attività-e-priorità');
  assert.equal(slug("Test dell'interfaccia"), 'test-dellinterfaccia');
  assert.equal(slug('1. `docs/` e [CI](ci.md)'), '1-docs-e-ci');
  assert.deepEqual([...anchors('# Note\n## Note\n## Note')], ['note', 'note-1', 'note-2']);
});

test('ignores code and external addresses', () => {
  const text = '[a](https://a.it) `[b](b.md)` [m](mailto:a@b.it)\n```\n[c](c.md)\n# No\n```\n[d](d.md)';
  assert.deepEqual(relativeLinks(text), ['d.md']);
  assert.equal(anchors(text).size, 0);
});

test('accepts links to files and headings that exist', () => {
  const files = {
    'docs/a.md': '# Uno\n[b](../b.md#due) [qui](#uno) [img](x.png "titolo")',
    'b.md': '## Due',
    'docs/x.png': '',
  };
  assert.deepEqual(check(files), []);
});

test('reports a missing file and a missing heading', () => {
  assert.equal(check({ 'a.md': '[x](docs/no.md)' }).length, 1);
  assert.equal(check({ 'a.md': '[x](b.md#tre)', 'b.md': '# Due' }).length, 1);
  assert.equal(check({ 'a.md': '# Uno\n[x](#due)' }).length, 1);
});
