# frame-seq
A declarative, framework-agnostic element for nested image sequences.

See the [examples](https://lab.adasha.com/components/frame-seq/).

This component provides a drop-in HTML element that doesn't require building. For a pure JS alternative, see [fast-image-sequence](https://github.com/mediamonks/fast-image-sequence)

## Features

* plays any nested elements in sequence, or a numbered image sequence from a filename pattern
* direction, looping, ping-pong and frame rate
* buffering and preloading
* fits frames of different sizes to one size
* sorts frames by filename
* [onion skinning](#onion-skinning) to compare adjacent frames
* methods and events for controlling it from your own scripts
* optional [player controls](#player-controls), with an advanced mode for animators

[Planned](https://github.com/Adasha/frame-seq/milestone/2): sprite sheets ([#16](https://github.com/Adasha/frame-seq/issues/16)), video frames ([#17](https://github.com/Adasha/frame-seq/issues/17)), and blend modes and tinting for onion skinning ([#41](https://github.com/Adasha/frame-seq/issues/41)).



## Getting started

Download a file from [`dist`](dist) and add it to your page:

```HTML
<script src="HTMLFrameSeqElement.min.js"></script>
```

| File | Contains |
|---|---|
| `HTMLFrameSeqElement.min.js` | `<frame-seq>`, without any controls |
| `HTMLFrameSeqPlayerElement.min.js` | `<frame-seq>` and `<frame-seq-player>`, which adds [controls](#player-controls) |

Each also has an unminified version, without `.min`.

Or, if you use a bundler, install it from npm and import the one you need. Import it in the browser only, not during server rendering.

```sh
npm install frame-seq
```

```js
import 'frame-seq';        // <frame-seq>
import 'frame-seq/player'; // <frame-seq> and <frame-seq-player>
```

Then nest your frames inside a `<frame-seq>`:

```HTML
<frame-seq fps="12" autoplay loop>
    <img src="walk/walk0001.png" alt="">
    <img src="walk/walk0002.png" alt="">
    <img src="walk/walk0003.png" alt="">
    <img src="walk/walk0004.png" alt="">
</frame-seq>
```

Or, for a numbered image sequence, give a filename pattern. This plays `walk/walk0001.png` to `walk/walk0008.png`:

```HTML
<frame-seq src="walk/walk[0001-0008].png" fps="12" autoplay loop></frame-seq>
```



## Usage

### Nested frames

Frames can be any elements, not just images. They play in the order of the HTML, unless `data-sorting` is set. They stay in the page DOM (they are projected through a slot), so you can style them with ordinary CSS, and add or remove them at any time.



### Filename patterns

The range includes both ends. Numbers are zero-padded if either end is (`[01-10]` gives `01`, `02`… but `[1-10]` gives `1`, `2`…), and can count down (`[8-1]`).

These images are created inside the element's shadow DOM, so style them with `::part(frame)`:

```css
frame-seq::part(frame) { border-radius: 8px; }
```



### Accessibility

If the animation conveys something, describe it on the element itself, and leave the `alt` text of the frames empty. Images created from a filename pattern already have empty `alt` text.

```HTML
<frame-seq role="img" aria-label="A person walking" src="walk/walk[0001-0008].png"></frame-seq>
```

If it plays automatically for more than five seconds alongside other content, give people a way to pause it, such as the [player controls](#player-controls).

`autoplay` doesn't take account of the system's reduced motion setting. To respect it, pause the animation yourself:

```js
if(matchMedia('(prefers-reduced-motion: reduce)').matches)
{
    document.querySelectorAll('frame-seq').forEach(seq => seq.pause());
}
```



### Attributes

Boolean attributes are off unless present.

| Attribute | Default | Description |
|---|---|---|
| `src` | | A filename pattern containing one number range, up to 10,000 frames. Its images are used instead of any nested elements. If the pattern isn't valid, a warning is logged and the nested elements are used. See [Filename patterns](#filename-patterns). |
| `fps` | `15` | Playback speed (frames-per-second). Invalid or non-positive values fall back to the default. |
| `autoplay` | off | Boolean: Begin playback as soon as element is rendered, unless your script has already played, paused or stopped it. |
| `reverse` | off | Boolean: Playback is in opposite direction. |
| `pingpong` | off | Boolean: Playback turns around at the end and returns to where it started. Plays there and back once, or continuously with `loop`. Combine with `reverse` to start from the last frame. |
| `loop` | off | Boolean: Playback automatically loops (regardless of direction). |
| `onion-before`, `onion-after` | `0` | How many of the previous or next frames to show as faded overlays. Without a value they show one, as do invalid values. See [Onion skinning](#onion-skinning). |
| `width`, `height` | | The size of the element, in pixels (`320`) or as a percentage (`50%`). Frames are scaled to fit. Without either, each frame keeps its own size. See [Frame sizes](#frame-sizes). |
| `fit` | `contain` | How images are scaled to the element's size: `contain`, `cover`, `fill`, `none` or `scale-down`, as in CSS [`object-fit`](https://developer.mozilla.org/en-US/docs/Web/CSS/object-fit). |
| `preload` | off | Boolean: Decodes all frames before playback starts. With `autoplay`, playback begins once the frames are ready. |
| `buffer` | `10` | How many upcoming frames to decode ahead during playback. `0` turns buffering off, and invalid values fall back to the default. See [Buffering](#buffering). |
| `data-sorting` | `default` | The order of the frames: `default`, `frame` or `reverse`. See [Frame order](#frame-order). |



### Frame order

`data-sorting` sets the order of the frames:

- `default` - The order of the HTML. Also used if the value is missing or unknown.
- `frame` - By image filename, comparing numbers by value (`walk2.png` comes before `walk10.png`). Folders and query strings are ignored. A frame that isn't an image uses the first `<img>` inside it; frames without a filename go last.
- `reverse` - The reverse order of the HTML. Unlike the `reverse` attribute, this changes the frame numbers rather than the playback direction, so using both plays in HTML order.



### Frame sizes

By default each frame keeps its own size, so if they differ the element changes size during playback. To keep it steady, set both `width` and `height`:

```HTML
<frame-seq src="walk/walk[0001-0008].png" width="320" height="240" fit="cover"></frame-seq>
```

If both are in pixels they also set the element's proportions, as on an `<img>`, so you can make it shrink on narrow screens with CSS:

```css
frame-seq { max-width: 100%; height: auto; }
```

With only one of them, the other follows each frame's proportions, so the element still changes size if those differ.

You can size the element with CSS instead. Include `fit`, so that frames are scaled to it:

```HTML
<frame-seq src="walk/walk[0001-0008].png" fit="contain" style="width: 100%; aspect-ratio: 4 / 3"></frame-seq>
```

Once the element has a size or a `fit`:

- `<img>`, `<video>`, `<canvas>` and `<svg>` frames fill the element, overriding their own width and height. SVGs scale by their `preserveAspectRatio` rather than `fit`. To position images within the element, use CSS `object-position`.
- Other frames, such as a `<div>` or `<picture>`, are given the space but their contents aren't scaled. Style any images inside them yourself.
- Anything that overflows is clipped.



### Onion skinning

Use `onion-before` and `onion-after` to compare the current frame with its neighbours as you step through an animation. Give each the number of frames to show, or leave out the value to show one.

```HTML
<frame-seq src="walk/walk[0001-0008].png" onion-before="2" onion-after></frame-seq>
```

On frame 4 this shows frames 2, 3 and 5 over it. You can show as many frames as you like. They fade evenly with distance, and get fainter overall as you show more, so that the current frame stays visible.

To control this yourself, set these in CSS:

| Property | Default | Description |
|---|---|---|
| `--frame-seq-onion-opacity` | up to `0.25`, less with more frames | The opacity of the nearest frames. |
| `--frame-seq-onion-fade` | `1` | How quickly frames fade with distance. `0` shows them all equally, and higher numbers fade faster. |

For example, this leaves a strong, even trail:

```HTML
<frame-seq src="walk/walk[0001-0008].png" onion-before="7" style="--frame-seq-onion-opacity: 0.4; --frame-seq-onion-fade: 0"></frame-seq>
```

Only the current frame affects the layout and receives input. The overlays take its position and size, and images are scaled to fit that without being stretched, unless `fit` says otherwise.

The overlays follow the [frame order](#frame-order), regardless of playback direction. They stop at the first and last frames, even when looping.

You can also style the overlays themselves, on each side separately. How to select them depends on where the frames come from:

| Overlays | Filename pattern | Nested frames |
|---|---|---|
| Before | `frame-seq::part(onion-before)` | `frame-seq > [data-frame-seq-onion^="-"]` |
| After | `frame-seq::part(onion-after)` | `frame-seq > [data-frame-seq-onion]:not([data-frame-seq-onion^="-"])` |

The attribute's value is the frame's position relative to the current one, such as `-2` or `1`.

For example, dark drawings on white paper are clearer if they are multiplied, because the white no longer covers the current frame. This also makes the earlier frames stronger than the later ones:

```css
frame-seq::part(onion-before) { mix-blend-mode: multiply; --frame-seq-onion-opacity: 0.5; }
frame-seq::part(onion-after) { mix-blend-mode: multiply; --frame-seq-onion-opacity: 0.2; }
```

Overlays blend with the other frames, but not with the page behind the element.

This uses CSS anchor positioning. In browsers without it, turning onion skinning on can change the layout of an element with no size set, and the overlays don't line up if you centre the frames with CSS or they differ in size.



### Buffering

During playback, the next few frames are decoded before they are needed. If the next frame still isn't ready, playback holds on the current frame until the whole buffer is, then carries on without skipping any frames. On a slow connection this gives one longer wait instead of constant stuttering, but it means playback can take longer than `duration`.

Set `buffer="0"` to keep to time regardless, showing frames whether or not they have loaded. Use `preload` to wait for every frame before starting.

Frames with `loading="lazy"` are switched to `eager` as they enter the buffer, because browsers don't load lazy images while they are hidden.



### Properties

All attributes are also expressed as properties. Use `onionBefore` and `onionAfter` for the onion skinning settings and `dataset.sorting` for `data-sorting`. Additional properties are:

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



### Methods

| Method | Description |
|---|---|
| `play()` | Plays from the current frame, as with `<video>`. At the end, starts again from the beginning. Does nothing during playback. |
| `pause()` | Pauses on the current frame. |
| `stop()` | Stops and returns to the beginning. Call `stop()` then `play()` to restart. |
| `gotoAndPlay(frame)` | Plays on from the given frame. Unlike `play()`, doesn't start again if that is the end. |
| `gotoAndPause(frame)` | Goes to the given frame and pauses there. |
| `nextFrame()`, `prevFrame()` | Moves by one frame, stopping at either end. Doesn't pause playback. |



### Events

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




## Player controls

For an animation with controls, wrap it in a `<frame-seq-player>`. This needs the player's file, which includes `<frame-seq>`, so you only need the one script. See [Getting started](#getting-started).

```HTML
<frame-seq-player>
    <frame-seq src="walk/walk[0001-0008].png" width="320" height="320" loop></frame-seq>
</frame-seq-player>
```

This adds play/pause, stop, previous and next frame, a scrubber, a frame counter and a loop toggle.

Add the `advanced` attribute for a second row of controls for animators. It includes first and last frame, reverse, ping-pong, [onion skinning](#onion-skinning) and frame rate. The onion skinning buttons show one frame, or as many as you have set on the `<frame-seq>`. It is also a property, `player.advanced`.

```HTML
<frame-seq-player advanced> ... </frame-seq-player>
```

All settings stay on the `<frame-seq>`, which you can still control from your own scripts. It must be a direct child of the player.

Controls take on the surrounding text colour. Set `--frame-seq-accent` to change the scrubber's colour, or style the parts: `controls`, `button`, `scrubber`, `counter`, `advanced` (the second row) and `fps`. If the `<frame-seq>` has a percentage width, give the player a width too.



## Development

Requires Node 20+ (see `.nvmrc`).

```sh
npm install
npm run dev     # serve the repo with live-built dist at http://localhost:8000/tests/suite.html
npm test        # unit tests (Vitest + jsdom)
npm run lint    # ESLint
npm run build   # write both elements to dist/, each with a minified build and source map
npm run docs    # generate API docs into docs/
```

`dist/` is committed so the element can be used straight from the repo; CI fails if it is out of date with `src/`.



## Licence

[Mozilla Public License 2.0](LICENSE)
