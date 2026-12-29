# Onion skinning

[← Back to the README](../README.md)

Use `onion-before` and `onion-after` to compare the current frame with its neighbours as you step through an animation. Give each the number of frames to show, or leave out the value to show one.

```HTML
<frame-seq src="walk/walk[0001-0008].png" onion-before="2" onion-after></frame-seq>
```

On frame 4 this shows frames 2, 3 and 5 over it. You can show as many frames as you like. They fade evenly with distance, and get fainter overall as you show more, so that the current frame stays visible.



## Opacity and fade

To control how strongly the overlays show, set these in CSS:

| Property | Default | Description |
|---|---|---|
| `--frame-seq-onion-opacity` | up to `0.25`, less with more frames | The opacity of the nearest frames. |
| `--frame-seq-onion-fade` | `1` | How quickly frames fade with distance. `0` shows them all equally, and higher numbers fade faster. |

For example, this leaves a strong, even trail:

```HTML
<frame-seq src="walk/walk[0001-0008].png" onion-before="7" style="--frame-seq-onion-opacity: 0.4; --frame-seq-onion-fade: 0"></frame-seq>
```



## Layout and order

Only the current frame affects the layout and receives input. The overlays take its position and size, and images are scaled to fit that without being stretched, unless `fit` says otherwise.

The overlays follow the [frame order](frames.md#frame-order), regardless of playback direction. They stop at the first and last frames, unless you set `onion-loop`.



## Looping

Add `onion-loop` to a looping animation to carry the overlays on past either end, so you can check that the loop joins up:

```HTML
<frame-seq src="walk/walk[0001-0008].png" loop onion-loop onion-before="2" onion-after></frame-seq>
```

On frame 1 this shows frames 7, 8 and 2. Frames 7 and 8 count as before the current frame, and are [styled](#styling-the-overlays) that way.

Each frame only shows once. If it is in reach on both sides, it goes on the nearer side, or before the current frame if they are equal.

`onion-loop` has no effect without `loop`, or with `pingpong`, which turns around at the ends instead of jumping between them.



## Styling the overlays

You can style the overlays on each side separately. How to select them depends on where the frames come from:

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



## Browser support

Onion skinning uses CSS anchor positioning. In browsers without it, turning onion skinning on can change the layout of an element with no size set, and the overlays don't line up if you centre the frames with CSS or they differ in size.
