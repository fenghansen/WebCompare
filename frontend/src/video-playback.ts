type Lane = {
  slot:number; source:File|string; timestamps:number[]; offset:number;
  width:number; height:number;
};
type Player = Lane & {
  clip:HTMLDivElement; video:HTMLVideoElement; objectUrl?:string;
  callback:number; index:number; displayTime:number;
};

const cancelled = () => new DOMException('Cancelled','AbortError');

/** Native playback uses a shared frame timeline; the precise reader remains the source of frame numbers. */
export class VideoPlayback {
  readonly layer=document.createElement('div');
  readonly players:Player[];
  visible=false;
  private attempt:AbortController|null=null;
  private closed=false;

  constructor(lanes:Lane[]) {
    this.layer.className='native-video-layer';
    this.layer.setAttribute('aria-hidden','true');
    this.players=lanes.map(lane=>{
      const clip=document.createElement('div'),video=document.createElement('video');
      const objectUrl=typeof lane.source==='string'?undefined:URL.createObjectURL(lane.source);
      video.muted=true;video.playsInline=true;video.preload='auto';video.disablePictureInPicture=true;
      video.src=objectUrl??lane.source as string;
      video.style.width=lane.width+'px';video.style.height=lane.height+'px';
      video.style.objectFit='fill';
      clip.append(video);this.layer.append(clip);
      return {...lane,clip,video,objectUrl,callback:0,index:-1,displayTime:0};
    });
  }

  static compatible(lanes:Lane[],start:number,end:number) {
    if(!lanes.length||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||end<=start||
       typeof HTMLVideoElement==='undefined'||typeof HTMLVideoElement.prototype.requestVideoFrameCallback!=='function'||
       typeof HTMLVideoElement.prototype.cancelVideoFrameCallback!=='function')return false;
    const first=lanes[0],base=first.timestamps[start+first.offset];
    return lanes.every(lane=>{
      const origin=lane.timestamps[start+lane.offset];
      if(!(Math.abs(lane.timestamps[0])<=1e-6)||!Number.isFinite(origin)||end+lane.offset>=lane.timestamps.length)return false;
      for(let i=start;i<=end;i++) {
        const delta=lane.timestamps[i+lane.offset]-origin;
        const reference=first.timestamps[i+first.offset]-base;
        if(!Number.isFinite(delta)||Math.abs(delta-reference)>.0005)return false;
      }
      return true;
    });
  }

  private prepare(player:Player,index:number,end:number,signal:AbortSignal) {
    const {video,timestamps,offset}=player;
    const pts=timestamps[index+offset],last=timestamps[end+offset];
    return new Promise<void>((resolve,reject)=>{
      let sought=false;
      const events=['loadedmetadata','canplay','progress','seeked','error'];
      const abort=()=>finish(cancelled()),timer=window.setTimeout(()=>finish(new Error('Video playback buffer timed out')),8000);
      const finish=(error?:unknown)=>{
        clearTimeout(timer);signal.removeEventListener('abort',abort);
        events.forEach(event=>video.removeEventListener(event,check));
        if(error!==undefined)reject(error);else resolve();
      };
      const check=()=>{
        if(signal.aborted){abort();return;}
        if(video.error){finish(new Error('Native video playback unavailable'));return;}
        if(video.readyState<HTMLMediaElement.HAVE_METADATA)return;
        if(!sought) {
          sought=true;
          // Seek inside the selected sample so timestamp rounding cannot choose its predecessor.
          try {video.currentTime=pts+Math.min(.001,((timestamps[index+offset+1]??pts+.004)-pts)/4);}
          catch(error) {finish(error);return;}
        }
        if(video.seeking||video.readyState<HTMLMediaElement.HAVE_FUTURE_DATA)return;
        const target=Math.min(last,pts+1);
        for(let i=0;i<video.buffered.length;i++) {
          if(video.buffered.start(i)<=video.currentTime&&video.buffered.end(i)>=target){finish();return;}
        }
      };
      for(const event of events)video.addEventListener(event,check);
      signal.addEventListener('abort',abort,{once:true});
      check();
    });
  }

  private async prepareGroup(start:number,end:number,signal:AbortSignal) {
    const ready=()=>Promise.all(this.players.map(player=>this.prepare(player,start,end,signal)));
    if(this.players.length<2 || typeof window.requestAnimationFrame!=='function') {
      await ready();
      return;
    }
    // seeked/canplay may fire before the compositor has received a lane's first frame.
    // Watch the seek itself, so a fast lane needn't produce another frame while paused.
    const pending=new Map<HTMLVideoElement,number>();
    try {
      for(const {video,timestamps,offset} of this.players) {
        const pts=timestamps[start+offset];
        const presented:VideoFrameRequestCallback=(_,frame)=>{
          if(signal.aborted||!pending.has(video))return;
          if(Math.abs(frame.mediaTime-pts)<=.002)pending.delete(video);
          else pending.set(video,video.requestVideoFrameCallback(presented));
        };
        pending.set(video,video.requestVideoFrameCallback(presented));
      }
      await ready();
      if(signal.aborted)return;
      // Start all clocks in one render turn. Some browsers omit paused frame
      // callbacks. Bound this extra wait and keep the normal playback sync checks.
      await new Promise<void>(resolve=>{
        let animation=0;
        const finish=()=>{
          window.cancelAnimationFrame(animation);
          clearTimeout(timer);
          signal.removeEventListener('abort',finish);
          resolve();
        };
        const tick=()=>{
          // Let the last seek paint before advancing any video clock.
          animation=window.requestAnimationFrame(pending.size?tick:finish);
        };
        const timer=window.setTimeout(finish,100);
        signal.addEventListener('abort',finish,{once:true});
        animation=window.requestAnimationFrame(tick);
      });
    } finally {
      for(const [video,id] of pending)video.cancelVideoFrameCallback(id);
      pending.clear();
    }
  }

  async play(start:number,end:number,signal:AbortSignal,show:(index:number)=>void) {
    if(this.closed||signal.aborted)throw cancelled();
    this.attempt?.abort();
    const attempt=this.attempt=new AbortController();
    const abort=()=>attempt.abort();
    signal.addEventListener('abort',abort,{once:true});
    try {
      await this.prepareGroup(start,end,attempt.signal);
      if(attempt.signal.aborted)throw cancelled();
      return await this.run(start,end,attempt.signal,show);
    } finally {
      abort();signal.removeEventListener('abort',abort);
      if(this.attempt===attempt)this.attempt=null;
    }
  }

  private run(start:number,end:number,signal:AbortSignal,show:(index:number)=>void) {
    const first=this.players[0];
    return new Promise<boolean>((resolve,reject)=>{
      let last=start-1,updated=performance.now(),finished=false;
      const abort=()=>finish(cancelled());
      const failed=()=>finish(new Error('Native video playback unavailable'));
      const stalled=(event:Event)=>{
        const player=this.players.find(lane=>lane.video===event.currentTarget)!;
        const {video,timestamps,offset}=player;
        if(last>=start&&video.readyState<HTMLMediaElement.HAVE_FUTURE_DATA&&video.currentTime<timestamps[end+offset]-.001)finish(undefined,false);
      };
      const ended=()=>{
        if(this.players.every(({video,timestamps,offset})=>video.ended&&end+offset===timestamps.length-1)) {
          if(last<end)show(end);
          finish();
        }
      };
      const timer=window.setInterval(()=>{
        const index=Math.max(start,last)+first.offset;
        // A compositor may omit a frame callback even while the decoder and clock keep progressing.
        const rate=first.video.playbackRate,next=Math.min(end+first.offset,index+(rate<1?2:1));
        const interval=(first.timestamps[next]-first.timestamps[index])*1000/rate;
        if(performance.now()-updated>Math.max(450,interval+250))finish(new Error('Native video lanes lost synchronization'));
      },150);
      const finish=(error?:unknown,completed=true)=>{
        if(finished)return;
        finished=true;
        clearInterval(timer);signal.removeEventListener('abort',abort);this.pausePlayers();
        for(const {video} of this.players) {
          video.removeEventListener('waiting',stalled);video.removeEventListener('ended',ended);video.removeEventListener('error',failed);
        }
        if(error!==undefined)reject(error);else resolve(completed);
      };
      const track=(player:Player)=>player.video.requestVideoFrameCallback((_,frame)=>{
        if(finished)return;
        player.callback=track(player);
        const {timestamps,offset}=player;
        let lo=start+offset,hi=end+offset+1;
        while(lo<hi){
          const mid=(lo+hi)>>>1;
          if(timestamps[mid]<frame.mediaTime)lo=mid+1;else hi=mid;
        }
        if(lo>start+offset&&frame.mediaTime-timestamps[lo-1]<Math.abs((timestamps[lo]??Infinity)-frame.mediaTime))lo--;
        player.index=lo<=end+offset&&Math.abs(timestamps[lo]-frame.mediaTime)<=.002?lo-offset:-1;
        player.displayTime=frame.expectedDisplayTime;
        const index=player.index;
        if(index<=last||!this.players.every(value=>value.index===index))return;
        const rate=first.video.playbackRate,displayTimes=this.players.map(lane=>lane.displayTime);
        const latest=Math.max(...displayTimes);
        if(rate>=1) {
          if(latest-Math.min(...displayTimes)>20)return;
        } else {
          // At slow speeds the compositor estimates may differ by several refreshes within the same frame.
          const times=this.players.map(lane=>lane.video.currentTime-lane.timestamps[start+lane.offset]);
          if(Math.max(...times)-Math.min(...times)>.02*rate)return;
          if(!this.players.every(({timestamps,offset,video,displayTime})=>{
            const sample=index+offset,end=timestamps[sample+1]??video.duration;
            const duration=(end-timestamps[sample])*1000/rate;
            return Number.isFinite(duration)&&latest<displayTime+duration;
          }))return;
        }
        last=index;updated=performance.now();show(index);
        if(index===end)finish();
      });
      signal.addEventListener('abort',abort,{once:true});
      for(const player of this.players) {
        player.index=-1;player.displayTime=0;
        player.video.addEventListener('waiting',stalled);
        player.video.addEventListener('ended',ended);
        player.video.addEventListener('error',failed);
        player.callback=track(player);
      }
      void Promise.all(this.players.map(player=>player.video.play())).catch(error=>finish(error));
    });
  }

  private pausePlayers() {
    for(const player of this.players) {
      player.video.pause();
      if(player.callback)player.video.cancelVideoFrameCallback(player.callback);
      player.callback=0;
    }
  }

  pause() {
    this.attempt?.abort();this.pausePlayers();
  }

  close() {
    if(this.closed)return;
    this.closed=true;this.pause();
    for(const {video,objectUrl} of this.players) {
      video.removeAttribute('src');video.load();
      if(objectUrl)URL.revokeObjectURL(objectUrl);
    }
    this.layer.remove();
  }
}
