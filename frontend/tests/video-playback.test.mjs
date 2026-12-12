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

// Step animation frames independently of media callbacks, as a compositor does.
function compositor(t) {
  const queue=new Map();
  let id=0;
  globalThis.requestAnimationFrame=fn=>{queue.set(++id,fn);return id;};
  globalThis.cancelAnimationFrame=key=>queue.delete(key);
  t.after(()=>{delete globalThis.requestAnimationFrame;delete globalThis.cancelAnimationFrame;});
  return {queue,async paint(){
    const callbacks=[...queue.values()];queue.clear();
    callbacks.forEach(fn=>fn(performance.now()));
    await turn();
  }};
}

test('six lanes wait for their offset seek frames and start in the same paint',async t=>{
  const {paint,queue}=compositor(t);
  const six=[0,2,-1,1,0,3].map((offset,slot)=>({...lanes[0],slot,offset}));
  const playback=new VideoPlayback(six),controller=new AbortController(),shown=[];
  t.after(()=>{controller.abort();playback.close();});
  const running=playback.play(4,6,controller.signal,i=>shown.push(i));
  // Five lanes present before the last one finishes seeking. An obsolete
  // callback from the last lane must not count towards readiness.
  const players=playback.players;
  players.forEach(({video,offset},i)=>video.present((i===5?3:4)+offset));
  await turn();
  await paint();
  assert.ok(players.every(p=>p.video.paused));
  players[5].video.present(7);
  assert.ok(players.every(p=>p.video.paused));
  await paint();
  assert.ok(players.every(p=>p.video.paused));
  await paint();
  assert.equal(queue.size,0);
  assert.ok(players.every(p=>!p.video.paused));
  assert.deepEqual(shown,[]);
  players.forEach(({video,offset},i)=>video.present(5+offset,100+(i===5?24:0)));
  assert.deepEqual(shown,[],'the 20 ms playback limit still applies');
  players.forEach(({video,offset})=>video.present(6+offset,200));
  assert.equal(await running,true);
  assert.deepEqual(shown,[6]);
  assert.ok(players.every(p=>p.video.paused&&!p.video.callbacks.size));
});

test('cancelling a pending first paint leaves no callbacks or delayed play',async t=>{
  const {paint,queue}=compositor(t);
  const playback=new VideoPlayback(lanes),controller=new AbortController();
  t.after(()=>playback.close());
  const running=playback.play(0,5,controller.signal,()=>assert.fail('cancelled playback'));
  await turn();
  assert.equal(queue.size,1);
  controller.abort();
  await assert.rejects(running,{name:'AbortError'});
  assert.equal(queue.size,0);
  await paint();
  assert.ok(playback.players.every(p=>p.video.paused&&!p.video.callbacks.size));
});

test('missing paused callbacks do not block playback or leave stale trackers',async t=>{
  const {queue}=compositor(t);
  const playback=new VideoPlayback(lanes),controller=new AbortController(),shown=[];
  t.after(()=>{controller.abort();playback.close();});
  const running=playback.play(0,1,controller.signal,i=>shown.push(i));
  await turn();
  assert.ok(playback.players.every(p=>p.video.paused));
  await new Promise(resolve=>setTimeout(resolve,130));
  assert.equal(queue.size,0);
  for(const {video,offset} of playback.players){
    assert.equal(video.paused,false);
    assert.equal(video.callbacks.size,1);
    video.present(1+offset);
  }
  assert.equal(await running,true);
  assert.deepEqual(shown,[1]);
});

test('single video starts immediately and a failed lane cancels group preparation',async t=>{
  const {queue}=compositor(t);
  const controller=new AbortController(),single=new VideoPlayback(lanes.slice(0,1)), group=new VideoPlayback(lanes);
  t.after(()=>{controller.abort();single.close();group.close();});
  const running=single.play(0,1,controller.signal,()=>{});
  await turn();
  assert.equal(single.players[0].video.paused,false);
  single.players[0].video.present(1);
  assert.equal(await running,true);
  group.players[1].video.error={code:3};
  await assert.rejects(group.play(0,1,controller.signal,()=>{}),/unavailable/);
  assert.equal(queue.size,0);
  assert.ok(group.players.every(p=>p.video.paused&&!p.video.callbacks.size));
});
