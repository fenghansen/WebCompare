# 更新记录 / Changelog

## 0.1.2

### 更新内容

- **多路连续播放。** 并排时，各路按原片呈现时间戳和各格的帧偏移同步。起播前以约 1 秒为目标预缓冲压缩码流。短时断流后，各路从最后一个共同呈现的帧重新缓冲并续播。
- **精确停帧。** 暂停时，各路恢复到最后一个共同呈现帧的原分辨率画面，可继续逐帧检查、取色、截图或计算差分。
- **浏览器要求。** 视频比较需要支持 WebCodecs 的浏览器，通过 HTTPS 或环回地址访问。连续播放还要求浏览器支持视频帧回调和素材编码，各路时间轴在应用偏移后能够对齐。差分模式或连续播放条件不足时，沿用逐帧解码。

### Changes

- **Continuous playback.** Side-by-side clips stay aligned using their presentation timestamps and per-tile frame offsets. Playback targets about one second of compressed video in the buffer before starting. After a brief interruption, the clips buffer again and resume from the last frame they displayed together.
- **Accurate pauses.** Pausing restores the full-resolution images for the last frame the clips displayed together. You can then step through frames, read pixel values, take a snapshot, or compute differences.
- **Browser requirements.** Video comparison needs WebCodecs over HTTPS or a loopback address. Continuous playback also requires browser video frame callbacks, support for the clip codecs, and timelines that align after offsets are applied. Difference mode and setups that cannot use continuous playback use frame-by-frame decoding.
