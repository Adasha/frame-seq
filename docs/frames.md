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

To play a single image containing a grid of equally sized frames, append `[columnsxrows]` to its URL:

```HTML
<frame-seq src="walk.png[4x2]" fps="12" autoplay loop></frame-seq>
```

This loads `walk.png` once and plays eight frames, left to right across the top row, then across the bottom row. A 400 × 160 image gives eight 100 × 80 frames. Use a sheet without margins or gaps, with dimensions that divide evenly by the grid size.

Each cell becomes a canvas in the shadow DOM. Style the frames with `::part(frame)`, just as for filename patterns. The grid gives the frame count immediately, and `preload` waits for the shared image.



## Frame order

`data-sorting` sets the order of the frames:

- `default` - The order of the HTML. Also used if the value is missing or unknown.
- `frame` - By image filename, comparing numbers by value (`walk2.png` comes before `walk10.png`). Folders and query strings are ignored. A frame that isn't an image uses the first `<img>` inside it; frames without a filename go last.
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

Frames with `loading="lazy"` are switched to `eager` as they enter the buffer, because browsers don't load lazy images while they are hidden.
