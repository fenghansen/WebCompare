import assert from 'node:assert/strict';
import test from 'node:test';
import {checkImageUploadHeader} from '../src/upload-state.js';

test('a campus upload can exceed the cloud limit and must still have a valid header', async () => {
  const cloud = 256 * 1024 ** 2;
  const header = new Uint8Array(32);
  header.set([137,80,78,71,13,10,26,10]);
  header[24] = 8;
  const image = {name:'large.png', size:cloud+1, slice:()=>new Blob([header])};
  await assert.rejects(checkImageUploadHeader(image), /256 MiB/);
  await assert.rejects(checkImageUploadHeader(image,cloud), /256 MiB/);
  assert.equal(await checkImageUploadHeader(image,Infinity),'png');
  header[0]=0;
  await assert.rejects(checkImageUploadHeader(image,Infinity));
});
