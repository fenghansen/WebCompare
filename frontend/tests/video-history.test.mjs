import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';

const source = readFileSync(new URL('../src/video-history.ts', import.meta.url), 'utf8');
const {outputText} = ts.transpileModule(source, {
  compilerOptions: {module: ts.ModuleKind.ES2022, target: ts.ScriptTarget.ES2022},
});
const {VideoHistory, videoDiffKey} = await import('data:text/javascript;base64,' + Buffer.from(outputText).toString('base64'));

function group(...indices) {
  return new Map(indices.map((videoFrame, lane) => [
    String(lane), {key: lane + '/' + videoFrame, width: 3840, height: 2160, videoFrame},
  ]));
}

const uhd = 3840 * 2160 * 4;

function retained(before, after, count, budget = 8 * uhd) {
  const history = new VideoHistory();
  history.step(before, after, count);
  history.fit(budget);
  return history.frames;
}

test('a complete six-lane UHD step is kept when it fits, never partly admitted', () => {
  const before = group(2, 3, 4, 5, 6, 7), after = group(3, 4, 5, 6, 7, 8);
  assert.equal(retained(before, after, 6, 6 * uhd).size, 6);
  assert.equal(retained(before, after, 6, 6 * uhd - 1).size, 0);
  assert.equal(retained(group(2), group(1), 1, 0).size, 0);
});

test('reversals promote hits, and lowering the budget discards the oldest complete steps', () => {
  const h = new VideoHistory();
  for (let i = 0; i < 8; i++) {
    h.step(group(i, i), group(i+1, i+1), 2);
    h.fit(100 * uhd);
  }
  assert.equal(h.frames.size, 16);
  assert.deepEqual([...h.frames].slice(0,4), ['0/7','1/7','0/6','1/6']);
  h.step(group(8, 8), group(7, 7), 2);
  assert.equal(h.fit(3 * uhd), uhd);
  assert.deepEqual([...h.frames], ['0/8', '1/8']);
  h.fit(100 * uhd);
  assert.equal(h.frames.size, 2);
  h.step(group(7, 7), group(15, 15), 2);
  assert.equal(h.frames.size, 0);
});

test('difference identity is symmetric and only depends on its two source keys', () => {
  const a = 'lane:1/frame:4', b = 'lane:2/frame:7';
  assert.equal(videoDiffKey(a, b), videoDiffKey(b, a));
  assert.notEqual(videoDiffKey(a, b), videoDiffKey(a, 'lane:2/frame:8'));
  assert.notEqual(videoDiffKey(a, b), videoDiffKey(a, 'lane:3/frame:7'));
});

test('offset changes count only the displaced original, including one lane among six', () => {
  const before = group(1, 3, 5, 7, 9, 11), after = group(1, 3, 5, 6, 9, 11);
  assert.deepEqual([...retained(before, after, 6)], ['3/7']);
  assert.deepEqual([...retained(after, before, 6)], ['3/6']);
});

test('jumps, incomplete groups, changed lanes and playback previews cannot seed history', () => {
  const exact = group(2, 7), preview = group(3, 8);
  preview.get('1').reducedVideo = true;
  assert.equal(retained(exact, group(3, 9), 2).size, 0);
  assert.equal(retained(exact, group(3), 2).size, 0);
  assert.equal(retained(group(1), exact, 2).size, 0);
  assert.equal(retained(exact, preview, 2).size, 0);
  assert.equal(retained(preview, exact, 2).size, 0);
  const changed = group(3, 8);
  changed.set('other', changed.get('1'));
  changed.delete('1');
  assert.equal(retained(exact, changed, 2).size, 0);
});

test('one complete recent result beats two steps of originals, orphaned and redundant gains are removed', () => {
  const h = new VideoHistory();
  const size = {width:3840,height:2160};
  const diff = n=>({key:'d'+n,...size,used:n,videoInputs:['0/'+n,'1/'+n]});
  const gain = n=>['g'+n,{canvas:size,videoDiffKey:'d'+n,used:n}];
  const old = ['old',{...gain(2)[1],used:0}];
  for(let i=0;i<3;i++)h.step(group(i,i),group(i+1,i+1),2);
  const fit = frames => h.fit(frames*uhd,new Set(['0/3','1/3']),[0,1,2,9].map(diff),[old,...[0,1,2,9].map(gain)]);
  assert.equal(fit(12),0);
  assert.deepEqual([...h.gains],['g2','g1','g0']);
  assert.equal(fit(4),0);
  assert.deepEqual([...h.frames],['0/2','1/2']);
  assert.deepEqual([...h.differences],['d2']);
  assert.deepEqual([...h.gains],['g2']);
  fit(0);
  assert.equal(h.frames.size+h.differences.size+h.gains.size,0);
});
