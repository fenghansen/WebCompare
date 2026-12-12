type Frame = {
  key: string;
  width: number;
  height: number;
  videoFrame?: number;
  reducedVideo?: boolean;
};

type Group = Map<string, number>;
type Difference = { key: string; width: number; height: number; used: number; videoInputs?: string[] };
type Gain = { canvas: { width: number; height: number }; used: number; videoDiffKey?: string };

export function videoDiffKey(a: string, b: string) {
  // Each full-frame key already includes its slot, revision, share and actual frame index.
  return JSON.stringify(['diff', ...[a, b].sort()]);
}

/** Recent complete manual steps. The viewer owns and closes the actual bitmaps. */
export class VideoHistory {
  private groups: Group[] = [];
  readonly frames = new Set<string>();
  readonly differences = new Set<string>();
  readonly gains = new Set<string>();

  clear() {
    this.groups = [];
    this.frames.clear();
    this.differences.clear();
    this.gains.clear();
  }

  step(displayed: ReadonlyMap<string, Frame>, incoming: ReadonlyMap<string, Frame>, lanes: number) {
    if (displayed.size !== lanes || incoming.size !== lanes) return this.clear();
    const displaced: Group = new Map();
    for (const [lane, old] of displayed) {
      const next = incoming.get(lane);
      if (old.videoFrame === undefined || next?.videoFrame === undefined ||
          old.reducedVideo || next.reducedVideo ||
          Math.abs(old.videoFrame - next.videoFrame) > 1) return this.clear();
      if (old.key !== next.key) displaced.set(old.key, old.width * old.height * 4);
    }
    if (!displaced.size) return;
    // Reversing a step makes some history entries active again. Count each key only once.
    for (const group of this.groups) {
      for (const {key} of incoming.values()) group.delete(key);
    }
    this.groups = [displaced, ...this.groups.filter(group => group.size)];
  }

  /** Spend the budget in recency order. Finish one step (sources, differences,
   * then gains) before admitting the next older set of source frames. */
  fit(budget: number, pinned: ReadonlySet<string> = new Set(),
      idle: Difference[] = [], effects: [string, Gain][] = []) {
    this.frames.clear();
    this.differences.clear();
    this.gains.clear();
    // A difference becomes usable when both of its inputs have been retained.
    // Step 0 holds inactive variants of the currently displayed frame.
    const stepFor = new Map<string, number>();
    for (const key of pinned) stepFor.set(key, 0);
    this.groups.forEach((group, index) => {
      for (const key of group.keys()) stepFor.set(key, index + 1);
    });
    const layers = Array.from({length: this.groups.length + 1}, () => ({
      diffs: [] as Difference[], gains: [] as [string, Gain][],
    }));
    for (const diff of idle) {
      if (!diff.videoInputs) continue;
      const [a,b] = diff.videoInputs.map(key => stepFor.get(key));
      if (a === undefined || b === undefined) continue;
      const rank = Math.max(a,b);
      stepFor.set(diff.key, rank);
      layers[rank].diffs.push(diff);
    }
    for (const pair of effects) {
      const source = pair[1].videoDiffKey;
      const rank = source ? stepFor.get(source) : undefined;
      if (rank !== undefined) layers[rank].gains.push(pair);
    }
    const variants = new Set<string>();
    for (const [index, layer] of layers.entries()) {
      if (index) {
        const group = this.groups[index - 1];
        let bytes = 0;
        for (const size of group.values()) bytes += size;
        if (bytes > budget) {
          this.groups.length = index - 1;
          break;
        }
        for (const key of group.keys()) this.frames.add(key);
        budget -= bytes;
      }
      for (const diff of layer.diffs.sort((a,b) => b.used - a.used)) {
        const bytes = diff.width * diff.height * 4;
        if (bytes > budget) continue;
        this.differences.add(diff.key);
        budget -= bytes;
      }
      for (const [key, gain] of layer.gains.sort((a,b) => b[1].used - a[1].used)) {
        const source = gain.videoDiffKey!;
        if (variants.has(source) || (!pinned.has(source) && !this.differences.has(source))) continue;
        const bytes = gain.canvas.width * gain.canvas.height * 4;
        if (bytes > budget) continue;
        variants.add(source);
        this.gains.add(key);
        budget -= bytes;
      }
    }
    return budget;
  }
}
