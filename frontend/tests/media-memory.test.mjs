import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
const source=readFileSync(new URL('../src/media-memory.ts',import.meta.url),'utf8')
  .replace("import { api } from './api';",'const api=globalThis.memoryTestApi;')
  .replace("from './i18n.js'",`from '${new URL('../src/i18n.js',import.meta.url).href}'`);
const {outputText}=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}});
let serial=0;
async function fixture(available){
  let reads=0;
  globalThis.memoryTestApi={personalMemory:async()=>{reads++;return {available_bytes:available()};}};
  const module=await import('data:text/javascript;base64,'+Buffer.from(outputText).toString('base64')+'#'+(++serial));
  return {...module,reads:()=>reads};
}
const floor=512*1024**2;
test('allocation can leave exactly 512 MiB but cannot take the byte below it',async()=>{
  const m=await fixture(()=>floor+8);
  await m.checkMediaMemory(8);
  let started=false;
  await assert.rejects(m.withMediaMemory(9,async()=>{started=true}),m.MediaMemoryError);
  assert.equal(started,false);
});
test('large media use available bytes and concurrent work shares the same reading',async()=>{
  const m=await fixture(()=>floor+1_000_000_000);
  let finish,started;
  const marker=new Promise(r=>{started=r});
  const running=m.withMediaMemory(600_000_000,async()=>{started();await new Promise(r=>{finish=r});});
  await marker;
  await assert.rejects(m.withMediaMemory(500_000_000,async()=>{}),m.MediaMemoryError);
  finish();await running;
  await m.withMediaMemory(500_000_000,async()=>{});
  assert.equal(m.reads(),2,'spent estimates must be refreshed before refusing work');
});
test('unmeasurable browser memory adds no fixed cap',async()=>{
  const m=await fixture(()=>null);
  await m.withMediaMemory(16*1024**3,async()=>{});
});

test('a reclaimed history triggers a fresh reserve check before allocating', async () => {
  let available = floor, attempts = 0;
  const m = await fixture(() => available);
  const result = await m.withMediaMemory(8, async () => ++attempts, () => {
    available += 8;
    return true;
  });
  assert.equal(result, 1);
  assert.equal(m.reads(), 2);
  await assert.rejects(m.withMediaMemory(9, async () => ++attempts, () => true), m.MediaMemoryError);
  assert.equal(attempts, 1);
});

test('concurrent differences share one memory reading after the first one frees history', async () => {
  let available = floor, reclaims = 0;
  const m = await fixture(() => available);
  const allocate = () => m.withMediaMemory(8, async () => true, () => {
    if (reclaims) return false;
    reclaims++;
    available += 16;
    return true;
  });
  assert.deepEqual(await Promise.all([allocate(), allocate()]), [true, true]);
  assert.equal(reclaims, 1);
  assert.equal(m.reads(), 2);
});

test('local history budget tracks actual headroom, outstanding allocations and idle pressure', async () => {
  const MiB = 1024 ** 2;
  let available = floor + 16 * 1024 * MiB;
  const m = await fixture(() => available);
  await m.checkMediaMemory();
  assert.equal(m.videoHistoryBudget(true), 2048 * MiB);
  await m.withMediaMemory(1024 * MiB, async () => {
    assert.equal(m.videoHistoryBudget(true), 1920 * MiB);
  });
  assert.equal(m.videoHistoryBudget(true), 1920 * MiB);
  assert.equal(m.videoHistoryBudget(false, 8), 1024 * MiB);
  available = floor - 1;
  await new Promise(resolve => setTimeout(resolve, 270));
  await m.refreshVideoMemory();
  assert.equal(m.videoHistoryBudget(true), 0);
});

test('remote and campus clients use device estimates, cloud keeps its pixel limit', async () => {
  const m = await fixture(() => null);
  await m.checkMediaMemory();
  assert.equal(m.videoHistoryBudget(true, 8), 1024 ** 3);
  assert.equal(m.videoHistoryBudget(false, 2), 256 * 1024 ** 2);
  assert.equal(m.videoHistoryBudget(false), m.videoHistoryBudget(false, 4));
  assert.equal(m.cloudVideoPixels, 24 * 1024 ** 2);
});

test('campus warning accounts for sources and timestamp sorting and asks once per page',async t=>{
  const m = await fixture(()=>null);
  const uhd = 3840 * 2160;
  const original = globalThis.confirm;
  t.after(()=>{if(original)globalThis.confirm=original;else delete globalThis.confirm;});
  let prompts=0;
  globalThis.confirm=()=>{prompts++;return true;};
  assert.throws(()=>new m.CampusVideoBudget(1).check('large',7680*4320,0,true));
  const page = new m.CampusVideoBudget(4);
  for(let i=0;i<6;i++){
    page.check(String(i),uhd,0);
    page.check(String(i),uhd,500001);
  }
  assert.equal(prompts,0);
  for(let i=6;i<12;i++)page.check(String(i),uhd,500001);
  assert.equal(prompts,1);
  const large = new m.CampusVideoBudget(32);
  large.check('large',7680*4320,500001);
  assert.equal(prompts,1);
  globalThis.confirm=()=>false;
  assert.throws(()=>new m.CampusVideoBudget(1).check('large',7680*4320,12345),m.MediaMemoryError);
});
