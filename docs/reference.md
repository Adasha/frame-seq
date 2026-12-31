# Reference

[← Back to the README](../README.md)

The attributes, properties, methods and events of `<frame-seq>`. For `<frame-seq-player>`, see [Player controls](player.md).



## Attributes

Boolean attributes are off unless present.

| Attribute | Default | Description |
|---|---|---|
| `src` | | A filename pattern containing one number range, or the URL of a sprite sheet or video, up to 10,000 frames. Its images are used instead of any nested elements. If it isn't valid, a warning is logged and the nested elements are used. See [Filename patterns](frames.md#filename-patterns), [Sprite sheets](frames.md#sprite-sheets) and [Video](frames.md#video). |
| `sheet-columns`, `sheet-rows` | `1` | The grid of a sprite sheet. Setting either one makes `src` a sheet. |
| `sheet-gap`, `sheet-margin` | `0` | The space between the cells of a sprite sheet and around its edge, in image pixels. |
| `video-fps` | | How many frames to take from each second of a video. Setting this or `video-frames` makes `src` a video. Also the default for `fps`. See [Video](frames.md#video). |
| `video-frames` | | How many evenly spaced frames to take from a video. Overrides `video-fps`. |
| `video-start`, `video-end` | start, end | The part of the video to use, in seconds. |
| `frame-start`, `frame-end` | first, last | The first and last frames of `src` to use, starting from 1. See [Choosing frames](frames.md#choosing-frames). |
| `frame-step` | `1` | Use every nth frame of `src`. |
| `fps` | `15` | Playback speed (frames-per-second). Defaults to `video-fps` if that is in use. Invalid or non-positive values fall back to the default. |
| `autoplay` | off | Boolean: Begin playback as soon as element is rendered, unless your script has already played, paused or stopped it. |
| `reverse` | off | Boolean: Playback is in opposite direction. |
| `pingpong` | off | Boolean: Playback turns around at the end and returns to where it started. Plays there and back once, or continuously with `loop`. Combine with `reverse` to start from the last frame. |
| `loop` | off | Boolean: Playback automatically loops (regardless of direction). |
| `onion-before`, `onion-after` | `0` | How many of the previous or next frames to show as faded overlays. Without a value they show one, as do invalid values. See [Onion skinning](onion-skinning.md). |
| `onion-loop` | off | Boolean: With `loop`, overlays carry on past either end from the other. Has no effect with `pingpong`. See [Looping](onion-skinning.md#looping). |
| `onion-background` | | What the frames are drawn on, `light` or `dark`, so that overlays only show their lines and can be tinted. Other values log a warning and have no effect. See [Backgrounds and tinting](onion-skinning.md#backgrounds-and-tinting). |
| `width`, `height` | | The size of the element, in pixels (`320`) or as a percentage (`50%`). Frames are scaled to fit. Without either, each frame keeps its own size. See [Frame sizes](frames.md#frame-sizes). |
| `fit` | `contain` | How images are scaled to the element's size: `contain`, `cover`, `fill`, `none` or `scale-down`, as in CSS [`object-fit`](https://developer.mozilla.org/en-US/docs/Web/CSS/object-fit). |
| `preload` | off | Boolean: Decodes all frames before playback starts. With `autoplay`, playback begins once the frames are ready. |
| `buffer` | `10` | How many upcoming frames to decode ahead during playback. `0` turns buffering off, and invalid values fall back to the default. See [Buffering](frames.md#buffering). |
| `data-sorting` | `default` | The order of the frames: `default`, `frame` or `reverse`. See [Frame order](frames.md#frame-order). |



## Properties

All attributes are also expressed as properties. Those with a hyphen are in camel case, such as `onionBefore` and `sheetColumns`. Use `dataset.sorting` for `data-sorting`. Additional properties are:

| Property | Type | Read-only | Description |
|---|---|---|---|
| `currentFrame` | number | No | The current playhead position (starting at 1). |
| `totalFrames` | number | Yes | The total number of frames in the animation. |
| `duration` | number | Yes | The total running time of the animation in seconds, based on the current FPS. With `pingpong` this covers the trip there and back. |
| `playing` | boolean | Yes | Whether the animation is currently playing. |
| `paused` | boolean | Yes | Whether the animation is currently paused. |
| `loaded` | boolean | Yes | Whether preloading has finished. Always `false` unless `preload` is set. |
| `stopped` | boolean | Yes | Whether the animation is currently stopped. |
| `buffering` | boolean | Yes | Whether playback is waiting for upcoming frames. `playing` stays `true` meanwhile. |
| `state` | string | Yes | `'playing'`, `'paused'` or `'stopped'`. |



## Methods

| Method | Description |
|---|---|
| `play()` | Plays from the current frame, as with `<video>`. At the end, starts again from the beginning. Does nothing during playback. |
| `pause()` | Pauses on the current frame. |
| `stop()` | Stops and returns to the beginning. Call `stop()` then `play()` to restart. |
| `gotoAndPlay(frame)` | Plays on from the given frame. Unlike `play()`, doesn't start again if that is the end. |
| `gotoAndPause(frame)` | Goes to the given frame and pauses there. |
| `nextFrame()`, `prevFrame()` | Moves by one frame, stopping at either end. Doesn't pause playback. |



## Events

| Event | Description |
|---|---|
| `play` | When playback starts or resumes. |
| `pause` | When playback pauses, including when it reaches the end. |
| `stop` | When playback is stopped. |
| `loop` | Each time playback returns to its starting frame and begins again (only with `loop`). |
| `ended` | When playback reaches the end by itself, just after `pause`. Never fires with `loop`. |
| `buffering` | When playback has to wait for upcoming frames. |
| `buffered` | When those frames are ready and playback carries on. Doesn't fire if playback is paused or stopped during the wait. |
| `stateChanged` | After `play()`, `pause()` or `stop()`, or when any attribute is modified. |
| `enterFrame` | At the beginning of each redraw. |
| `loaded` | When preloading has finished (only fires with `preload`). |

`play`, `pause` and `stop` only fire when the state actually changes, so calling `play()` during playback doesn't fire another `play` event. Events don't bubble.

```js
const seq = document.querySelector('frame-seq');
seq.addEventListener('ended', () => console.log('finished'));
```
