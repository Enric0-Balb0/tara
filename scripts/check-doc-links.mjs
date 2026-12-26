// Checks the relative links of every Markdown file in the repository: the target must exist
// and, for Markdown targets, so must the heading of the anchor. External URLs are not fetched,
// so the result never depends on the network. Runs as a pre-commit hook, hence also in CI.
//   node scripts/check-doc-links.mjs
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** The lines outside fenced code blocks: an example is neither a heading nor a link. */
function proseLines(markdown) {
  let fence = null;
  return markdown.split(/\r?\n/).filter((line) => {
    const marker = FENCE.exec(line)?.[1];
    if (fence === null) {
      if (marker) fence = marker;
      return !marker;
    }
    if (marker?.startsWith(fence)) fence = null;
    return false;
  });
}

/** The anchor GitHub gives to a heading. */
export function slug(heading) {
  return heading
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}_\- ]/gu, '')
    .replaceAll(' ', '-');
}

export function anchors(markdown) {
  const seen = new Map();
  const found = new Set();
  for (const line of proseLines(markdown)) {
    const heading = /^#{1,6}\s+(.*?)(?:\s+#+)?\s*$/.exec(line)?.[1];
    if (heading === undefined) continue;
    const base = slug(heading);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    found.add(count === 0 ? base : `${base}-${count}`);
  }
  return found;
}

export function relativeLinks(markdown) {
  const text = proseLines(markdown)
    .join('\n')
    .replace(/`[^`\n]*`/g, '');
  return [...text.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)]
    .map((match) => match[1])
    .filter((target) => !/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(target));
}

/** Broken links of one file, as messages. `read` returns null for a missing file. */
export function brokenLinks(file, { exists, read }) {
  const problems = [];
  const markdown = read(file);
  for (const link of relativeLinks(markdown)) {
    const [path, anchor] = link.split('#', 2).map(decodeURIComponent);
    const target = path === '' ? file : normalize(join(dirname(file), path));
    if (!exists(target)) problems.push(`${file}: ${link} non esiste`);
    else if (anchor && target.endsWith('.md') && !anchors(read(target)).has(anchor))
      problems.push(`${file}: ${link} punta a un titolo che non c'è`);
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const listed = spawnSync('git', ['ls-files', '-z', '*.md'], { cwd: root, encoding: 'utf8' });
  if (listed.status !== 0) throw new Error(listed.stderr || 'git ls-files non riuscito');
  const disk = {
    exists: (path) => existsSync(join(root, path)),
    read: (path) => readFileSync(join(root, path), 'utf8'),
  };
  // A file deleted but not yet staged is still listed by git.
  const files = listed.stdout.split('\0').filter((file) => file !== '' && disk.exists(file));
  const problems = files.flatMap((file) => brokenLinks(file, disk));
  for (const problem of problems) console.error(problem);
  console.log(`${files.length} documenti, ${problems.length} link rotti`);
  process.exit(problems.length === 0 ? 0 : 1);
}
