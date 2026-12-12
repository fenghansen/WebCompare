import { api } from './api';
import { t } from './i18n.js';

const reserve = 512 * 1024 ** 2;
type Sample = { available: number | null; spent: number; time: number };
let sample: Sample | undefined;
let reading: Promise<Sample> | undefined;
let inFlightBytes = 0;

export class MediaMemoryError extends Error {
  constructor(message=t('可用物理内存不足，继续处理将低于 512 MiB 预留。释放内存后重试。')) {
    super(message);
  }
}

function sampleMemory(force = false): Promise<Sample> {
  if (reading) return reading;
  if (!force && sample && performance.now() - sample.time < (sample.available === null ? 10000 : 250)) {
    return Promise.resolve(sample);
  }
  reading = api.personalMemory().then(({ available_bytes }) => {
    sample = { available: available_bytes, time: performance.now(), spent: 0 };
    return sample;
  }).finally(() => { reading = undefined; });
  return reading;
}

function deviceBytes(gib: number | undefined) {
  // Remote clients cannot use the host's available RAM. Browser estimates are coarse.
  return (gib && Number.isFinite(gib) && gib > 0 ? gib : 4) * 1024 ** 3;
}

export function videoHistoryBudget(personal: boolean, deviceGiB?: number) {
  if (personal && sample?.available != null) {
    return Math.max(0, sample.available - sample.spent - inFlightBytes - reserve) / 8;
  }
  return deviceBytes(deviceGiB) / 8;
}

export const cloudVideoPixels = 24 * 1024 ** 2;

/** One decision per campus page. Account for the RGBA sources and timestamp sort,
 * leaving room for other decoder surfaces, differences, display gains and the OS. */
export class CampusVideoBudget {
  private estimates = new Map<string, number>();
  private accepted = false;
  constructor(private deviceGiB?: number) {}

  check(id: string, pixels: number, frames: number, automaticPoster = false) {
    if (this.accepted) return;
    this.estimates.set(id, 4 * pixels + 2 * Float64Array.BYTES_PER_ELEMENT * frames);
    const bytes = [...this.estimates.values()].reduce((sum, value) => sum + value, 0);
    if (bytes <= deviceBytes(this.deviceGiB) / 16) return;
    // Scrolling past a large file must neither open a dialog nor decode it silently.
    if (automaticPoster) throw new Error(t('视频较大，已跳过封面。打开比较时可尝试加载。'));
    const mib = Math.ceil(bytes / 1024 ** 2);
    if (!confirm(t`已读取的视频原帧和索引预计需要至少 ${mib} MiB，解码和差分还需额外内存。设备可能卡顿或关闭页面。仍要尝试加载这一页吗？`)) {
      throw new MediaMemoryError(t('已取消加载。可减少布局格数，或点击播放重试。'));
    }
    this.accepted = true;
  }
}

export async function refreshVideoMemory() {
  if (sample?.available == null) return false;
  return (await sampleMemory()).available !== null;
}

export async function checkMediaMemory(bytes = 0, reclaim?: () => boolean): Promise<void> {
  let current = await sampleMemory();
  const insufficient = (s: Sample) => s.available !== null && s.available - s.spent - inFlightBytes - bytes < reserve;
  // Fetched once per burst. Re-read before refusing on estimates for already completed work.
  if (insufficient(current) && current.spent > 0) current = await sampleMemory(true);
  // Concurrent differences share one history and must both await the post-eviction reading.
  if (insufficient(current) && (reading || reclaim?.())) current = await sampleMemory(true);
  if (insufficient(current)) throw new MediaMemoryError();
}

export async function withMediaMemory<T>(bytes: number, allocate: () => Promise<T>, reclaim?: () => boolean): Promise<T> {
  // Two decoders can start before their native allocations appear in MemAvailable.
  inFlightBytes += bytes;
  try {
    await checkMediaMemory(0, reclaim);
    const result = await allocate();
    if (sample && sample.available !== null) sample.spent += bytes;
    return result;
  } finally {
    inFlightBytes -= bytes;
  }
}
