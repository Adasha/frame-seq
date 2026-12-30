# frame-seq
v1.1.0

A declarative, framework-agnostic element for nested image sequences.

See the [examples](https://lab.adasha.com/components/frame-seq/).

This component provides a drop-in HTML element that doesn't require building. For a pure JS alternative, see [fast-image-sequence](https://github.com/mediamonks/fast-image-sequence)

## Features

* plays any nested elements in sequence, or a numbered image sequence from a [filename pattern](docs/frames.md#filename-patterns)
* takes [evenly spaced frames from a video](docs/frames.md#video-frames)
* direction, looping, ping-pong and frame rate
* [buffering](docs/frames.md#buffering) and preloading
* [fits frames](docs/frames.md#frame-sizes) of different sizes to one size
* [sorts frames](docs/frames.md#frame-order) by filename
* [onion skinning](docs/onion-skinning.md) to compare adjacent frames
* methods and events for controlling it from your own scripts
* optional [player controls](docs/player.md), with an advanced mode for animators

[Planned](https://github.com/Adasha/frame-seq/milestone/2): sprite sheets ([#16](https://github.com/Adasha/frame-seq/issues/16)) and blend modes and tinting for onion skinning ([#41](https://github.com/Adasha/frame-seq/issues/41)).



## Getting started

Download a file from [`dist`](dist) and add it to your page:

```HTML
<script src="HTMLFrameSeqElement.min.js"></script>
```

| File | Contains |
|---|---|
| `HTMLFrameSeqElement.min.js` | `<frame-seq>`, without any controls |
| `HTMLFrameSeqPlayerElement.min.js` | `<frame-seq>` and `<frame-seq-player>`, which adds [controls](docs/player.md) |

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

Set how the animation plays with attributes, such as `fps`, `loop`, `pingpong`, `width` and `height`. Control it from your own scripts with methods, properties and events:

```js
const seq = document.querySelector('frame-seq');
seq.addEventListener('ended', () => console.log('finished'));
seq.play();
```

The [reference](docs/reference.md) lists them all.



### Player controls

To add controls, include the player's file instead and wrap the animation in a `<frame-seq-player>`:

```HTML
<frame-seq-player>
    <frame-seq src="walk/walk[0001-0008].png" width="320" height="320" loop></frame-seq>
</frame-seq-player>
```

Add the `advanced` attribute for a second row of controls for animators. See [Player controls](docs/player.md).



### Accessibility

If the animation conveys something, describe it on the element itself, and leave the `alt` text of the frames empty. Images created from a filename pattern already have empty `alt` text.

```HTML
<frame-seq role="img" aria-label="A person walking" src="walk/walk[0001-0008].png"></frame-seq>
```

If it plays automatically for more than five seconds alongside other content, give people a way to pause it, such as the [player controls](docs/player.md).

`autoplay` doesn't take account of the system's reduced motion setting. To respect it, pause the animation yourself:

```js
if(matchMedia('(prefers-reduced-motion: reduce)').matches)
{
    document.querySelectorAll('frame-seq').forEach(seq => seq.pause());
}
```



## Documentation

- [Frames](docs/frames.md) - nested frames, filename patterns, video frames, order, sizes and buffering
- [Onion skinning](docs/onion-skinning.md) - comparing adjacent frames, and styling the overlays
- [Player controls](docs/player.md) - the basic and advanced controls, and styling them
- [Reference](docs/reference.md) - every attribute, property, method and event



## Development

Requires Node 20+ (see `.nvmrc`).

```sh
npm install
npm run dev     # serve the repo with live-built dist at http://localhost:8000/tests/suite.html
npm test        # unit tests (Vitest + jsdom)
npm run lint    # ESLint
npm run build   # write both elements to dist/, each with a minified build and source map
npm run docs    # generate API docs from the source into docs/api/
```

`dist/` is committed so the element can be used straight from the repo; CI fails if it is out of date with `src/`.



## Licence

[Mozilla Public License 2.0](LICENSE)
