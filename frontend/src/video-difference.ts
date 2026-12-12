type Source = ImageBitmap | VideoFrame;

function opaqueFrame(source: Source) {
  return 'format' in source && (source.format === 'I420' || source.format === 'NV12');
}

/** Difference of the displayed 8-bit RGB values, before any display gain. */
export function videoDifference(left: Source, right: Source, width: number, height: number) {
  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(left, 0, 0, width, height);
  if (opaqueFrame(left) && opaqueFrame(right)) {
    // Quantize each YUV source separately, just like the two getImageData calls below.
    ctx.globalCompositeOperation = 'difference';
    if (ctx.globalCompositeOperation === 'difference') {
      const first = canvas.transferToImageBitmap();
      try {
        ctx.globalCompositeOperation = 'source-over';
        ctx.drawImage(right, 0, 0, width, height);
        ctx.globalCompositeOperation = 'difference';
        ctx.drawImage(first, 0, 0);
        return canvas.transferToImageBitmap();
      } finally {
        first.close();
      }
    }
  }

  const first = ctx.getImageData(0, 0, width, height);
  // Read each source independently. Blending a transparent right frame over the
  // left one would make |A - B| depend on which frame was the reference.
  ctx.clearRect(0, 0, width, height);
  ctx.drawImage(right, 0, 0, width, height);
  const a = first.data, b = ctx.getImageData(0, 0, width, height).data;
  for (let i = 0; i < a.length; i += 4) {
    a[i] = Math.abs(a[i] - b[i]);
    a[i + 1] = Math.abs(a[i + 1] - b[i + 1]);
    a[i + 2] = Math.abs(a[i + 2] - b[i + 2]);
    a[i + 3] = 255;
  }
  ctx.putImageData(first, 0, 0);
  return canvas.transferToImageBitmap();
}
