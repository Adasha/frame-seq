# Player controls

[← Back to the README](../README.md)

For an animation with controls, wrap it in a `<frame-seq-player>`. This needs the player's file, which includes `<frame-seq>`, so you only need the one script. See [Getting started](../README.md#getting-started).

```HTML
<frame-seq-player>
    <frame-seq src="walk/walk[0001-0008].png" width="320" height="320" loop></frame-seq>
</frame-seq-player>
```

This adds play/pause, stop, previous and next frame, a scrubber, a frame counter and a loop toggle.



## Advanced mode

Add the `advanced` attribute for a second row of controls for animators. It includes first and last frame, reverse, ping-pong, [onion skinning](onion-skinning.md) and frame rate. Onion before and Onion after show one frame, or as many as you have set on the `<frame-seq>`. Onion loop [continues them past the ends](onion-skinning.md#looping), and is only available while looping without ping-pong. The attribute is also a property, `player.advanced`.

```HTML
<frame-seq-player advanced> ... </frame-seq-player>
```



## Settings and scripting

All settings stay on the `<frame-seq>`, which you can still control from your own scripts. It must be a direct child of the player.



## Styling

Controls take on the surrounding text colour. Set `--frame-seq-accent` to change the scrubber's colour, or style the parts: `controls`, `button`, `scrubber`, `counter`, `advanced` (the second row) and `fps`. If the `<frame-seq>` has a percentage width, give the player a width too.
