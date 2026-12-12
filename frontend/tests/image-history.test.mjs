import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/image-history.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022 },
});
const { adjacentImagePage, canPrefetchImage, imageHistoryEnabled, trimImageHistory } =
  await import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));

test('Personal and campus use the adaptive budget, while cloud Server remains on demand', () => {
  assert.equal(imageHistoryEnabled(true, 'cloud'), true);
  assert.equal(imageHistoryEnabled(false, 'intranet'), true);
  assert.equal(imageHistoryEnabled(false, 'cloud'), false);
  assert.equal(adjacentImagePage(1, 1, 3), 2);
  assert.equal(adjacentImagePage(1, -1, 3), 0);
  assert.equal(adjacentImagePage(0, -1, 3), undefined);
  assert.equal(adjacentImagePage(2, 1, 3), undefined);
});

test('speculation recognizes supported still images and skips remote paths and unknown formats', () => {
  assert.ok(canPrefetchImage({ path: '/images/A.PNG', name: 'A.PNG' }));
  assert.ok(canPrefetchImage({ path: 'member/compare/photo.jpeg', name: 'photo.jpeg' }));
  assert.ok(canPrefetchImage({ path: '/images/a.webp', name: 'a.webp' }));
  assert.ok(!canPrefetchImage({ path: 'ssh://id/a.png', name: 'a.png' }));
  assert.ok(!canPrefetchImage({ path: 'ssh://id/a.raw', name: 'a.raw' }, true, true));
  assert.ok(!canPrefetchImage({ path: '/images/cold.raw', name: 'cold.raw' }));
  assert.ok(canPrefetchImage({ path: '/images/warm.raw', name: 'warm.raw' }, false, true));
  assert.ok(!canPrefetchImage({ path: '', name: 'hidden.png' }));
  assert.ok(canPrefetchImage({ path: '', name: 'hidden.png' }, true));
  assert.ok(!canPrefetchImage({ path: '/images/clip.mp4', name: 'clip.mp4' }));
  assert.ok(!canPrefetchImage(undefined));
});

test('idle budget preserves visible and borrowed images and evicts the least recently used', () => {
  const images = ['old', 'visible', 'borrowed', 'recent', 'fresh'].map((key, used) => ({
    key, width: 10, height: 5, used,
  }));
  const pinned = new Set(['visible', 'borrowed']);
  assert.deepEqual(trimImageHistory(images, pinned, 400), { bytes: 400, evicted: ['old'] });
  assert.deepEqual(trimImageHistory(images, pinned, 0), { bytes: 0, evicted: ['old', 'recent', 'fresh'] });
});
