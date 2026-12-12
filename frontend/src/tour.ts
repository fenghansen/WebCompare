import { t } from './i18n.js';
import './tour.css';

type Context = { view:'pick'|'compare'; video:boolean; server:boolean };
type Step = [selector:string, title:string, hint:string];

function steps({view, video, server}: Context): Step[] {
  if (view === 'pick') return [
    ['.media-toggle', t('先选素材类型'), t('图片和 RAW 选「图像模式」，看视频选右侧。切换模式会清空已选项。')],
    ['.filebar', t('打开素材目录'), server
      ? t('输入站内目录后点「打开」。要传本机文件，先进入自己的可写文件夹，再点上传。')
      : t('粘贴本机文件夹路径，按回车打开。文件在服务器上时，先从上方的 SSH 入口连接。')],
    ['.picker-search', t('找到同一帧'), t('输入文件名的一部分，按回车筛选。试试 *006*，找出名字里带 006 的条目。')],
    ['.thumbgrid, .ftable', t('勾选要比较的文件'), t('勾选两项试试。点目录名进入下一级，勾目录前的框则选中整个目录。换目录后已选项仍保留。')],
    ['.compare-order', t('多组结果怎么排'), t('选了两个序列时，「按序号交错」会排成 A1、B1、A2、B2，方便逐帧对照。只选了单个文件可跳过。')],
    ['.selection-actions .primary:not(:disabled), .selection-actions .primary:last-of-type', t('进入对比页'), t('点高亮的「对比」进入画布，引导会接着走。按钮灰色时，先返回勾选文件。')],
  ];
  const list: Step[] = [
    ['.layout-select', t('安排同屏画面'), t('用两列对照两路结果，四路可以选 2 行 × 2 列。放不下的内容会排到下一页。')],
    ['.canvas-wrap', t('对齐同一个细节'), t('滚轮放大，按住左键拖动。双击一格可单独调节，再双击取消选中。')],
  ];
  if (video) list.push(
    ['.video-play', t('一起播放，停下来细看'), t('点播放，各路一起走。暂停后恢复原分辨率。用上一帧、下一帧或输入帧号定位细节。')],
    ['.video-frame-target', t('只移动一路'), t('在「帧操作」中选一路，再逐帧调整。选回「全部联动」后，各路保留相对偏移一起走。')],
    ['.video-frame-offset', t('修正帧偏移'), t('选中一路后输入 2，这一路会显示公共帧号之后的第 2 帧。点「帧对齐归零」可清除偏移并回到开头。')],
  );
  list.push(
    ['.compare-modes', t('找出哪里不同'), video
      ? t('点「差分」选基准。基准格保留原画面，其他格显示差异。播放时逐帧预览，算得慢就放慢，暂停看完整帧。')
      : t('点「分割」对照相邻两图，点「差分」选基准。基准格保留原图，其他格越亮表示相差越大。')],
    ['[data-tone="exposure"], .view-settings-toggle', t('微调一格或全部'), t('在曝光滑条旁输入 0.25，按回车提亮。选中时只改一格，未选中时改全部。窄屏先点「参数」。')],
    ['.pixel-readout', t('核对像素和显示色'), t('在画面上按住 Alt 单击。这里会留下坐标、通道值和色块。色块反映调节后的显示效果。')],
    ['.lane-rail', t('拖动预览调整顺序'), t('拖到缩略图中央交换位置，拖到边缘插入。打开只读分享时也能临时重排，刷新即可恢复。')],
    ['.compare-exports', t('带走当前画面'), t('点「导出 PNG」保存当前布局和视野。想让同学继续缩放查看，有分享权限时可点分享图标生成链接。')],
  );
  return list;
}

const scene = ({view,video}:Context) => view==='pick'?'pick':video?'video':'image';
const clamp = (n:number, lo:number, hi:number) => Math.max(lo, Math.min(hi,n));

// The ring sits above the app. The cutout passes input through to the real control.
function place(overlay:HTMLElement, card:HTMLElement, target:HTMLElement) {
  const w=innerWidth, h=innerHeight, gap=15, pad=10;
  const cw=card.offsetWidth, ch=card.offsetHeight;
  const rect=target.getBoundingClientRect();
  let x=rect.left, y=rect.top, right=rect.right, bottom=rect.bottom;
  for (let p=target.parentElement; p; p=p.parentElement) {
    const style=getComputedStyle(p), bounds=p.getBoundingClientRect();
    if (style.overflowX!=='visible') { x=Math.max(x,bounds.left); right=Math.min(right,bounds.right); }
    if (style.overflowY!=='visible') { y=Math.max(y,bounds.top); bottom=Math.min(bottom,bounds.bottom); }
  }
  x=clamp(x-5,3,w-4); y=clamp(y-5,3,h-4);
  right=clamp(right+5,x+1,w-3); bottom=clamp(bottom+5,y+1,h-3);
  const space=pad+gap;
  let side:string, left=(x+right-cw)/2, top=(y+bottom-ch)/2;
  if (h-bottom>=ch+space) { side='below'; top=bottom+gap; }
  else if (y>=ch+space) { side='above'; top=y-ch-gap; }
  else if (w-right>=cw+space) { side='right'; left=right+gap; }
  else if (x>=cw+space) { side='left'; left=x-cw-gap; }
  else {
    // On a full-height canvas keep the usable part lit and leave room for the hint.
    side='below'; top=h-ch-pad; bottom=Math.max(y+1,top-gap);
  }
  left=clamp(left,pad,w-cw-pad); top=clamp(top,pad,h-ch-pad);
  for(const [key,value] of Object.entries({x,y,right,bottom,left,top,
    arrowX:clamp((x+right)/2-left,18,cw-18),arrowY:clamp((y+bottom)/2-top,18,ch-18)}))
    overlay.style.setProperty('--'+key,value+'px');
  card.dataset.side=side;
}

export function startTour(app:HTMLElement, context:()=>Context) {
  if(document.querySelector('.wc-tour'))return;
  const overlay=document.createElement('div');
  overlay.className='wc-tour';
  overlay.innerHTML=`
    <div class="tour-shade"></div><div class="tour-ring"></div>
    <section class="tour-card" role="dialog" aria-labelledby="tour-title" aria-describedby="tour-hint">
      <header><span class="tour-section"></span><span class="tour-count"></span>
        <button class="tour-close" type="button" aria-label="${t('关闭')}">×</button></header>
      <div aria-live="polite" aria-atomic="true"><h2 id="tour-title"></h2><p id="tour-hint"></p></div>
      <footer><button type="button" class="tour-prev">${t('上一步')}</button><button type="button" class="tour-next primary"></button></footer>
    </section>`;
  const card=overlay.querySelector<HTMLElement>('.tour-card')!;
  const next=card.querySelector<HTMLButtonElement>('.tour-next')!;
  const prev=card.querySelector<HTMLButtonElement>('.tour-prev')!;
  const controller=new AbortController(), signal=controller.signal;
  let page='', index=0, frame=0, target:HTMLElement|undefined, current:Step|undefined;
  let all:Step[]=[];
  const schedule=()=>{ if (!frame) frame=requestAnimationFrame(()=>{frame=0;refresh();}); };
  const resize=new ResizeObserver(schedule);
  const changes=new MutationObserver(()=>{
    const c=context();
    if(!target?.isConnected || scene(c)!==page || app.querySelector('.dialog-backdrop, .immersive'))schedule();
  });

  function close(restore=true) {
    changes.disconnect();resize.disconnect();controller.abort();cancelAnimationFrame(frame);
    overlay.remove();
    if(restore)app.querySelector<HTMLElement>('.tour-launch')?.focus({preventScroll:true});
  }
  function refresh(move=0) {
    if (!app.querySelector('.tour-launch') || app.querySelector('.dialog-backdrop, .immersive'))return close(false);
    const c=context();
    if(page!==scene(c)) {
      page=scene(c);index=0;all=steps(c);
      card.querySelector('.tour-section')!.textContent=c.view==='pick'?t('选择素材'):c.video?t('视频对比'):t('图像对比');
    }
    // Toolbars are replaced after selection, paging and media loads. Resolve fresh nodes.
    const visible=all.flatMap(step=>{
      const node=Array.from(app.querySelectorAll<HTMLElement>(step[0])).find(el=>el.offsetWidth&&el.offsetHeight);
      return node?[{step,node}]:[];
    });
    if(!visible.length)return close();
    const active=visible.findIndex(item=>item.step===current);
    index=clamp((active<0?index:active)+move,0,visible.length-1);
    const {step,node}=visible[index];
    if(current!==step) {
      current=step;
      overlay.classList.toggle('tour-sampling',node.matches('.pixel-readout'));
      card.querySelector('#tour-title')!.textContent=step[1];
      card.querySelector('#tour-hint')!.textContent=step[2];
      next.focus({preventScroll:true});
    }
    card.querySelector('.tour-count')!.textContent=`${index+1} / ${visible.length}`;
    prev.disabled=index===0;
    next.textContent=index===visible.length-1?t('完成'):t('下一步');
    next.onclick=()=>{if(index+1===visible.length)close();else refresh(1);};
    if(target!==node) {
      target=node;resize.disconnect();resize.observe(node);resize.observe(card);
      node.scrollIntoView({block:'nearest',inline:'nearest'});
    }
    place(overlay,card,node);
  }
  prev.onclick=()=>{if(index)refresh(-1);};
  overlay.querySelector<HTMLElement>('.tour-shade')!.onclick=()=>close();
  card.querySelector<HTMLButtonElement>('.tour-close')!.onclick=()=>close();
  window.addEventListener('keydown',e=>{
    if(e.isComposing)return;
    if(e.key==='Tab' && target){
      const tabbable='button:enabled,input:enabled,select:enabled,[tabindex="0"]';
      const items=[...card.querySelectorAll<HTMLElement>(tabbable),
        ...(target.matches(tabbable)?[target]:Array.from(target.querySelectorAll<HTMLElement>(tabbable)))]
        .filter(el=>el.offsetWidth&&el.offsetHeight);
      const i=items.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      items[(i+(e.shiftKey?-1:1)+items.length)%items.length]?.focus();
      return;
    }
    if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();close();return;}
    if(!card.contains(e.target as Node))return;
    e.stopImmediatePropagation();
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault();(e.key==='ArrowLeft'?prev:next).click();
    }
  },{capture:true,signal});
  app.addEventListener('pointerdown',e=>{
    if(overlay.classList.contains('tour-sampling')&&!(e.target as Element).closest('.canvas-wrap,.pixel-readout'))close(false);
  },{capture:true,signal});
  window.addEventListener('resize',schedule,{signal});
  document.addEventListener('scroll',schedule,{capture:true,passive:true,signal});
  document.body.append(overlay);
  changes.observe(app,{subtree:true,childList:true});
  refresh();
}
