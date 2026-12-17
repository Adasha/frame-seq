# frame-seq
A declarative, framework-agnostic element for nested image sequences.

Early alpha.

Not a lot of demo stuff yet, but there is my [basic test suite](http://lab.adasha.com/frame-seq).

This component provides a drop-in HTML element that doesn't require building. For a pure JS alternative, see [fast-image-sequence](https://github.com/mediamonks/fast-image-sequence)

## Features

### Current
* playback of any nested elements in sequence
* numbered image sequences from a filename pattern
* playback direction control
* autoplay
* looping
* pingpong playback
* fps control
* playback events
* frame sorting
* buffering of upcoming frames
* fitting frames of different sizes to one size

### TBD before v1 ([milestone](https://github.com/Adasha/frame-seq/milestone/1))
- improved test suite ([#25](https://github.com/Adasha/frame-seq/issues/25))
- improved documentation ([#26](https://github.com/Adasha/frame-seq/issues/26))


### Post v1 ([milestone](https://github.com/Adasha/frame-seq/milestone/2))
- onion skinning ([#14](https://github.com/Adasha/frame-seq/issues/14))
- sprite sheets ([#16](https://github.com/Adasha/frame-seq/issues/16))
- video frames ([#17](https://github.com/Adasha/frame-seq/issues/17))




## Usage

To use, embed JS file in `dist` and add the `<frame-seq>` element to your HTML. Any elements nested inside will be played back in order of the HTML, unless `data-sorting` is set. Frames stay in the page DOM (they are projected through a slot), so they can be styled with ordinary CSS and added or removed at any time.


```HTML
<frame-seq>
    <img src="imgseq01.jpg" ... >
    <img src="imgseq02.jpg" ... >
    <img src="imgseq03.jpg" ... >
    <img src="imgseq04.jpg" ... >
    <img src="imgseq05.jpg" ... >
    <img src="imgseq06.jpg" ... >
    <img src="imgseq07.jpg" ... >
    <img src="imgseq08.jpg" ... >
    <img src="imgseq09.jpg" ... >
    <img src="imgseq10.jpg" ... >
</frame-seq>
```



For a numbered image sequence, you can give a filename pattern instead of listing every frame. This plays `walk/walk0001.png` to `walk/walk0008.png`:

```HTML
<frame-seq src="walk/walk[0001-0008].png"></frame-seq>
```

The range includes both ends. Numbers are zero-padded if either end is (`[01-10]` gives `01`, `02`… but `[1-10]` gives `1`, `2`…), and can count down (`[8-1]`).

These images are created inside the element's shadow DOM, so style them with `::part(frame)`:

```css
frame-seq::part(frame) { border-radius: 8px; }
```

They have empty `alt` text. If the animation conveys something, describe it on the element itself: `<frame-seq role="img" aria-label="A person walking" ... >`.



### Attributes

- `src` - A filename pattern containing one number range, up to 10,000 frames. Its images are used instead of any nested elements. If the pattern isn't valid, a warning is logged and the nested elements are used.
- `fps` - Playback speed (frames-per-second). Default 15; invalid or non-positive values fall back to the default.
- `autoplay` - Boolean: Begin playback as soon as element is rendered.
- `reverse` - Boolean: Playback is in opposite direction.
- `pingpong` - Boolean: Playback turns around at the end and returns to where it started. Plays there and back once, or continuously with `loop`. Combine with `reverse` to start from the last frame.
- `loop` - Boolean: Playback automatically loops (regardless of direction).
- `width`, `height` - The size of the element, in pixels (`320`) or as a percentage (`50%`). Frames are scaled to fit. See [Frame sizes](#frame-sizes).
- `fit` - How images are scaled to the element's size: `contain` (default), `cover`, `fill`, `none` or `scale-down`, as in CSS [`object-fit`](https://developer.mozilla.org/en-US/docs/Web/CSS/object-fit).
- `preload` - Boolean: Decodes all frames before playback starts. With `autoplay`, playback begins once the frames are ready.
- `buffer` - How many upcoming frames to decode ahead during playback. Default 10; `0` turns buffering off, and invalid values fall back to the default. See [Buffering](#buffering).
- `data-sorting` - The order of the frames:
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



### Buffering

During playback, the next few frames are decoded before they are needed. If the next frame still isn't ready, playback holds on the current frame until the whole buffer is, then carries on without skipping any frames. On a slow connection this gives one longer wait instead of constant stuttering, but it means playback can take longer than `duration`.

Set `buffer="0"` to keep to time regardless, showing frames whether or not they have loaded. Use `preload` to wait for every frame before starting.

Frames with `loading="lazy"` are switched to `eager` as they enter the buffer, because browsers don't load lazy images while they are hidden.



### Properties

All attributes are also expressed as properties (`data-sorting` as the standard `dataset.sorting`). Additional properties are:

- `currentFrame` - The current playhead position (starting at 1).
- `totalFrames` - The total number of frames in the animation (read-only).
- `duration` - The total running time of the animation, based on the current FPS (read-only). With `pingpong` this covers the trip there and back.
- `playing` - Boolean: Whether the animation is currently playing (read-only).
- `paused` - Boolean: Whether the animation is currently paused (read-only).
- `loaded` - Boolean: Whether preloading has finished (read-only). Always `false` unless `preload` is set.
- `stopped` - Boolean: Whether the animation is currently stopped (read-only).
- `buffering` - Boolean: Whether playback is waiting for upcoming frames (read-only). `playing` stays `true` meanwhile.
- `state` - `'playing'`, `'paused'` or `'stopped'` (read-only).



### Methods

These methods will almost certainly be thinned out in a future version.

- `play()` - Plays from the current frame, as with `<video>`. At the end, starts again from the beginning. Does nothing during playback.
- `pause()`
- `stop()` - Stops and returns to the beginning. Call `stop()` then `play()` to restart.
- `gotoAndPlay(frame)` - Plays on from the given frame. Unlike `play()`, doesn't start again if that is the end.
- `gotoAndPause(frame)`
- `nextFrame()`
- `prevFrame()`



### Events

- `play` - When playback starts or resumes.
- `pause` - When playback pauses, including when it reaches the end.
- `stop` - When playback is stopped.
- `loop` - Each time playback returns to its starting frame and begins again (only with `loop`).
- `ended` - When playback reaches the end by itself, just after `pause`. Never fires with `loop`.
- `buffering` - When playback has to wait for upcoming frames.
- `buffered` - When those frames are ready and playback carries on. Doesn't fire if playback is paused or stopped during the wait.
- `stateChanged` - After `play()`, `pause()` or `stop()`, or when any attribute is modified.
- `enterFrame` - At the beginning of each redraw.
- `loaded` - When preloading has finished (only fires with `preload`).

`play`, `pause` and `stop` only fire when the state actually changes, so calling `play()` during playback doesn't fire another `play` event. Events don't bubble.

```js
const seq = document.querySelector('frame-seq');
seq.addEventListener('ended', () => console.log('finished'));
```




## Player controls (experimental)

For an animation with controls, use `dist/HTMLFrameSeqPlayerElement.js` instead and wrap the element in a `<frame-seq-player>`. The file includes `<frame-seq>`, so you only need the one script.

```HTML
<frame-seq-player>
    <frame-seq src="walk/walk[0001-0008].png" width="320" height="320" loop></frame-seq>
</frame-seq-player>
```

This adds play/pause, stop, previous and next frame, a scrubber, a frame counter and a loop toggle.

Add the `advanced` attribute for a second row of controls, intended for animators: first and last frame, reverse, ping-pong and frame rate.

```HTML
<frame-seq-player advanced> ... </frame-seq-player>
```

All settings stay on the `<frame-seq>`, which you can still control from your own scripts. It must be a direct child of the player.

Controls take on the surrounding text colour. Set `--frame-seq-accent` to change the scrubber's colour, or style the parts: `controls`, `button`, `scrubber`, `counter`, `advanced` (the second row) and `fps`. If the `<frame-seq>` has a percentage width, give the player a width too.

This is an early version for evaluation, and may change or be removed.



## Development

Requires Node 20+ (see `.nvmrc`).

```sh
npm install
npm run dev     # serve the repo with live-built dist at http://localhost:8000/tests/suite.html (or player.html)
npm test        # unit tests (Vitest + jsdom)
npm run lint    # ESLint
npm run build   # write both elements to dist/, each with a minified build and source map
npm run docs    # generate API docs into docs/
```

`dist/` is committed so the element can be used straight from the repo; CI fails if it is out of date with `src/`.
