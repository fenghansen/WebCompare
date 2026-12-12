type CachedImage = { key: string; width: number; height: number; used: number };

export function imageHistoryEnabled(personal: boolean, profile: string) {
  return personal || profile === 'intranet';
}

export function adjacentImagePage(index: number, direction: -1 | 1, pages: number) {
  const neighbor = index + direction;
  return neighbor >= 0 && neighbor < pages ? neighbor : undefined;
}

export function canPrefetchImage(asset: { path: string; name: string } | undefined, allowHiddenPath = false, warmRaw = false) {
  return !!asset && (!!asset.path || allowHiddenPath) && !asset.path.startsWith('ssh://') &&
    (warmRaw || [asset.path, asset.name].some(value => /\.(png|jpe?g|webp)$/i.test(value)));
}

export function trimImageHistory(images: Iterable<CachedImage>, pinned: ReadonlySet<string>, budget: number) {
  let bytes = 0;
  const idle = [];
  for (const image of images) {
    if (pinned.has(image.key)) continue;
    const size = image.width * image.height * 4;
    bytes += size;
    idle.push({ key: image.key, bytes: size, used: image.used });
  }
  const evicted: string[] = [];
  if (bytes > budget) {
    idle.sort((a, b) => a.used - b.used);
    for (const image of idle) {
      if (bytes <= budget) break;
      bytes -= image.bytes;
      evicted.push(image.key);
    }
  }
  return { bytes, evicted };
}
