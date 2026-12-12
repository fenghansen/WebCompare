# 更新记录 / Changelog

## 未发布 / Unreleased

- 工作台新增「操作引导」。跟着高亮区域选图、调节单格、取色和对齐视频帧，随时可以退出。
- **Take a tour** highlights the controls for picking files, adjusting one tile, sampling colors, and aligning video frames. Press Esc to exit at any time.

## 0.1.3

### 更新内容

- **多路播放与差分。** 并排播放时，各路按帧偏移对齐后再一起起播。差分播放逐帧预览，计算跟不上时放慢速度。暂停和单步恢复原分辨率，回看时复用已缓存的差分结果。
- **缓存与大图。** 个人版和内网模式按设备内存保留近期画面，空闲时沿翻页方向预读一页图片。内网服务器按可用资源调整大图处理上限，单文件上传受剩余配额和磁盘空间约束。
- **调节与取色。** 双击一格可单独调节曝光、伽马和差分增益，按 Esc 返回全局调节。滑条旁可直接输入数值。Alt + 单击取色，右下角同时显示坐标、通道值和颜色预览。
- **拖动排序。** 拖到缩略图中央交换位置，拖到边缘插入。只读分享也能临时调整顺序，刷新后恢复。

### Changes

- **Playback and differences.** Side-by-side videos align to their frame offsets before starting together. Difference previews slow down to show every frame when processing falls behind. Pausing or stepping restores full resolution. Revisiting a frame reuses cached differences when available.
- **Caching and large images.** Personal and intranet modes adapt the history size to device memory and preload one page of images in the browsing direction when idle. Intranet servers size image limits to available resources and allow uploads within the remaining quota and disk space.
- **Adjustments and color sampling.** Double-click a tile to adjust its exposure, gamma or difference gain. Press Esc to return to global controls. Enter values beside the sliders. Alt-click to see coordinates, channel values and a color swatch.
- **Reordering.** Drop on the center of a thumbnail to swap or on its edge to insert. You can reorder a read-only share locally. Reloading restores the original order.

## 0.1.2

### 更新内容

- **多路连续播放。** 并排时，各路按原片呈现时间戳和各格的帧偏移同步。起播前以约 1 秒为目标预缓冲压缩码流。短时断流后，各路从最后一个共同呈现的帧重新缓冲并续播。
- **精确停帧。** 暂停时，各路恢复到最后一个共同呈现帧的原分辨率画面，可继续逐帧检查、取色、截图或计算差分。
- **浏览器要求。** 视频比较需要支持 WebCodecs 的浏览器，通过 HTTPS 或环回地址访问。连续播放还要求浏览器支持视频帧回调和素材编码，各路时间轴在应用偏移后能够对齐。差分模式或连续播放条件不足时，沿用逐帧解码。

### Changes

- **Continuous playback.** Side-by-side clips stay aligned using their presentation timestamps and per-tile frame offsets. Playback targets about one second of compressed video in the buffer before starting. After a brief interruption, the clips buffer again and resume from the last frame they displayed together.
- **Accurate pauses.** Pausing restores the full-resolution images for the last frame the clips displayed together. You can then step through frames, read pixel values, take a snapshot, or compute differences.
- **Browser requirements.** Video comparison needs WebCodecs over HTTPS or a loopback address. Continuous playback also requires browser video frame callbacks, support for the clip codecs, and timelines that align after offsets are applied. Difference mode and setups that cannot use continuous playback use frame-by-frame decoding.
