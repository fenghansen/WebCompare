import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const source=readFileSync(new URL('../src/video-playback.ts',import.meta.url),'utf8');
const {outputText}=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}});
const {VideoPlayback}=await import('data:text/javascript;base64,'+Buffer.from(outputText).toString('base64'));
const timestamps=Array.from({length:41},(_,i)=>i/10);
const lanes=[0,0,2].map((offset,slot)=>({slot,offset,timestamps,source:'/fixture-'+slot+'.mp4',width:320,height:180}));

class TestVideo extends EventTarget {
  style={};
  readyState=4;
  bufferedEnd=3;
  buffered={length:1,start:()=>0,end:()=>this.bufferedEnd};
  paused=true;
  playbackRate=1;
  callbacks=new Map();
  sequence=0;
  requestVideoFrameCallback(fn){this.callbacks.set(++this.sequence,fn);return this.sequence;}
  cancelVideoFrameCallback(id){this.callbacks.delete(id);}
  present(index,expectedDisplayTime=100){
    const pending=[...this.callbacks.values()];this.callbacks.clear();
    for(const fn of pending)fn(expectedDisplayTime,{mediaTime:timestamps[index],expectedDisplayTime});
  }
  async play(){this.paused=false;}
  pause(){this.paused=true;}
  removeAttribute(){}
  load(){}
}
globalThis.HTMLVideoElement=TestVideo;
globalThis.HTMLMediaElement={HAVE_METADATA:1,HAVE_FUTURE_DATA:3};
globalThis.window=globalThis;
globalThis.document={createElement:tag=>tag==='video'?new TestVideo():{style:{},setAttribute(){},append(){},remove(){}}};
const turn=()=>new Promise(resolve=>setImmediate(resolve));

test('compatible timelines align by source PTS including each lane offset',()=>{
  assert.equal(VideoPlayback.compatible(lanes,0,35),true);
  const different={...lanes[1],timestamps:timestamps.map((pts,i)=>i===8?pts+.02:pts)};
  assert.equal(VideoPlayback.compatible([lanes[0],different],0,35),false);
  assert.equal(VideoPlayback.compatible(lanes,0,40),false);
});

test('slow playback tolerates callback jitter only inside a shared frame display window',async()=>{
  for(const [rate,spread,clockSkew,expected] of [
    [1,50,0,false], [.25,50,0,true], [.25,450,0,false], [.25,50,.06,false],
  ]){
    const playback=new VideoPlayback(lanes),controller=new AbortController(),shown=[];
    const running=playback.play(0,30,controller.signal,index=>shown.push(index));
    try {
      await turn();
      playback.players.forEach(({video,offset},i)=>{
        video.playbackRate=rate;video.currentTime=timestamps[1+offset]+(i===1?clockSkew:0);
        video.present(1+offset,100+(i===1?spread:0));
      });
      assert.deepEqual(shown,expected?[1]:[],`speed ${rate}, display spread ${spread} ms, clock skew ${clockSkew} s`);
    } finally {
      controller.abort();await assert.rejects(running,{name:'AbortError'});playback.close();
    }
  }
});

test('all lanes prebuffer one second and restart a short stall from the last common frame',async t=>{
  const playback=new VideoPlayback(lanes),controller=new AbortController(),shown=[];
  t.after(()=>{controller.abort();playback.close();});
  const videos=playback.players.map(player=>player.video);
  const lagging=videos[2];
  lagging.bufferedEnd=1.19; // 第三路有 +2 帧偏移，第一秒要缓冲到源时间 1.2。
  const firstRun=playback.play(0,30,controller.signal,index=>shown.push(index));
  await turn();
  assert.ok(videos.every(video=>video.paused));
  lagging.bufferedEnd=1.2;lagging.dispatchEvent(new Event('progress'));
  await turn();
  assert.ok(videos.every(video=>!video.paused));
  videos[0].present(1);videos[1].present(1);
  assert.deepEqual(shown,[]);
  lagging.present(3);videos[0].present(2);
  assert.deepEqual(shown,[1]);
  lagging.readyState=2;lagging.dispatchEvent(new Event('waiting'));
  assert.equal(await firstRun,false);
  assert.ok(videos.every(video=>video.paused&&video.callbacks.size===0));

  const resumed=playback.play(shown.at(-1),30,controller.signal,index=>shown.push(index));
  await turn();
  assert.ok(videos.every(video=>video.paused));
  lagging.readyState=4;lagging.bufferedEnd=1.31;lagging.dispatchEvent(new Event('canplay'));
  await turn();
  assert.ok(videos.every(video=>!video.paused));
  videos.forEach((video,i)=>assert.ok(Math.abs(video.currentTime-timestamps[1+lanes[i].offset])<.002));
  videos.forEach((video,i)=>video.present(2+lanes[i].offset));
  assert.equal(shown.at(-1),2);
  controller.abort();
  await assert.rejects(resumed,{name:'AbortError'});
  assert.ok(videos.every(video=>video.paused&&video.callbacks.size===0));
});
