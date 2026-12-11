/**
 * Guard: every searchSubmissions call in the portal passes `search.include`.
 *
 * @kineticdata/react's searchSubmissions reads `search.include.length` without
 * checking it exists, so leaving `include` out throws a TypeError before any
 * request is sent. In an event handler that looks like a button that does
 * nothing: Christmas Alive "Return to the list" failed this way from
 * 2026-12-07 to 2026-12-11. Pass `include: []` if you need nothing extra.
 *
 * This checks object literals only. A `search` built elsewhere and passed in
 * as a variable is not inspected.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../../portal/src', import.meta.url));

const sourceFiles = dir =>
  readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(jsx?|mjs)$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });

// Returns the text of the balanced `{ ... }` starting at `open`.
const block = (text, open) => {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return text.slice(open, i + 1);
  }
  return text.slice(open);
};

export const searchesMissingInclude = (text, file = '<source>') => {
  const problems = [];
  for (const call of text.matchAll(/searchSubmissions\(\s*\{/g)) {
    const args = block(text, call.index + call[0].length - 1);
    const search = /\bsearch\s*:\s*\{/.exec(args);
    if (!search) continue; // `search: someVariable` or shorthand: not inspected
    const literal = block(args, search.index + search[0].length - 1);
    if (!/\binclude\s*:/.test(literal)) {
      const line = text.slice(0, call.index).split('\n').length;
      problems.push(`${file}:${line}`);
    }
  }
  return problems;
};

test('the check catches a search without include', () => {
  const bad = `searchSubmissions({ kapp, form, search: { q: lockQuery({ id }), limit: 25 } })`;
  const good = `searchSubmissions({ kapp, form, search: { q: lockQuery({ id }), include: [], limit: 25 } })`;
  assert.equal(searchesMissingInclude(bad).length, 1);
  assert.equal(searchesMissingInclude(good).length, 0);
});

test('every searchSubmissions call in the portal passes search.include', () => {
  const problems = sourceFiles(SRC).flatMap(path =>
    searchesMissingInclude(readFileSync(path, 'utf8'), relative(SRC, path)),
  );
  assert.deepEqual(problems, [], 'searchSubmissions calls without search.include');
});
