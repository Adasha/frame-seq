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



## Video frames

To take eight evenly spaced frames from a short video, append `[8]` to its URL:

```HTML
<frame-seq src="walk.webm[8]" fps="4" preload autoplay loop></frame-seq>
```

The count divides the whole clip into equal intervals. Each frame is taken from the middle of its interval. For a two-second clip the example samples at 0.125, 0.375, …, 1.875 seconds. Changing `fps` changes the playback speed without sampling again. There is no audio.

The frames are canvases, styled with `::part(frame)`. They work with seeking, reverse playback and onion skins just like the images from a filename pattern. They are kept in memory for replay. If their combined size would exceed 32 × 1024 × 1024 pixels, they are scaled down proportionally.

Use a finite video that the browser can decode and seek through. For hosted files the server may need to support byte ranges. If the video can't be sampled, the element logs a warning and uses its nested frames.

Sampling starts when the element is connected. With `preload`, the `loaded` event and autoplay wait for all the samples. Otherwise playback buffers until they are ready, unless you set `buffer="0"`, in which case you may see blank frames.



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
