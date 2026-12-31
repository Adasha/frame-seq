# Frames

[← Back to the README](../README.md)

How to supply the frames of an animation, and how they are ordered, sized and loaded.



## Nested frames

Frames can be any elements, not just images. They play in the order of the HTML, unless `data-sorting` is set. They stay in the page DOM (they are projected through a slot), so you can style them with ordinary CSS, and add or remove them at any time.



## Filename patterns

For a numbered image sequence, set `src` to a filename pattern. This plays `walk/walk0001.png` to `walk/walk0008.png`:

```HTML
<frame-seq src="walk/walk[0001-0008].png"></frame-seq>
```

The range includes both ends. Numbers are zero-padded if either end is (`[01-10]` gives `01`, `02`… but `[1-10]` gives `1`, `2`…), and can count down (`[8-1]`).

These images are created inside the element's shadow DOM, so style them with `::part(frame)`:

```css
frame-seq::part(frame) { border-radius: 8px; }
```



## Sprite sheets

To play the cells of a single image, set `src` to its URL and give the size of its grid. This plays the eight cells of a sheet with four columns and two rows:

```HTML
<frame-seq src="walk.png" sheet-columns="4" sheet-rows="2"></frame-seq>
```

Cells are read from left to right, starting with the top row. They must all be the same size, which is worked out from the size of the image. `sheet-columns` and `sheet-rows` both default to 1, so a sheet with a single row only needs `sheet-columns`.

If there is space between the cells or around the edge, add `sheet-gap` and `sheet-margin`, in image pixels:

```HTML
<frame-seq src="walk.png" sheet-columns="4" sheet-rows="2" sheet-gap="2" sheet-margin="1"></frame-seq>
```

A warning is logged if the image doesn't load, or doesn't divide evenly into the grid.

To carry on over several sheets, use a filename pattern. Every sheet has the same grid:

```HTML
<frame-seq src="walk[1-3].png" sheet-columns="4" sheet-rows="2"></frame-seq>
```

Frames are drawn to canvases, so style them with `::part(frame)`, as for filename patterns. For pixel art, set `image-rendering: pixelated` on the element to keep the edges sharp when it is scaled up.

### Shorthand

You can put the grid at the end of `src` instead, as columns x rows, with the [range of cells](#choosing-frames) to use if you don't want them all:

```HTML
<frame-seq src="walk.png[4x2]"></frame-seq>
<frame-seq src="walk.png[4x2, 5-8]"></frame-seq>
```

If you use both, the attributes override the shorthand.



## Choosing frames

To use only some of the frames from a filename pattern or sprite sheet, set any of:

- `frame-start` - The first frame to use.
- `frame-end` - The last frame to use. If it is before `frame-start`, the frames count down.
- `frame-step` - Use every nth frame, e.g. `2` for every other one.

This leaves out the empty cell at the end of a sheet of seven frames:

```HTML
<frame-seq src="walk.png" sheet-columns="4" sheet-rows="2" frame-end="7"></frame-seq>
```

If each row of a sheet has a different action, this plays the second row:

```HTML
<frame-seq src="actions.png" sheet-columns="4" sheet-rows="3" frame-start="5" frame-end="8"></frame-seq>
```

The frames you choose are renumbered from 1, so `currentFrame` starts at 1 whatever `frame-start` is. `frame-step` doesn't change `fps`, so to keep the original speed, divide `fps` by the step.

These attributes have no effect on nested frames.



## Frame order

`data-sorting` sets the order of the frames:

- `default` - The order of the HTML. Also used if the value is missing or unknown.
- `frame` - By image filename, comparing numbers by value (`walk2.png` comes before `walk10.png`). Folders and query strings are ignored. A frame that isn't an image uses the first `<img>` inside it; frames without a filename go last. The cells of a sprite sheet stay in order.
- `reverse` - The reverse order of the HTML. Unlike the `reverse` attribute, this changes the frame numbers rather than the playback direction, so using both plays in HTML order.



## Frame sizes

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



## Buffering

During playback, the next few frames are decoded before they are needed. If the next frame still isn't ready, playback holds on the current frame until the whole buffer is, then carries on without skipping any frames. On a slow connection this gives one longer wait instead of constant stuttering, but it means playback can take longer than `duration`.

Set `buffer="0"` to keep to time regardless, showing frames whether or not they have loaded. Use `preload` to wait for every frame before starting.

The frames of a sprite sheet are all ready once the sheet has loaded.

Frames with `loading="lazy"` are switched to `eager` as they enter the buffer, because browsers don't load lazy images while they are hidden.
