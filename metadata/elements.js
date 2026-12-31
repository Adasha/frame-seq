/**
 * Describes the elements and their attributes for editors. `build.js` writes this to `dist/` in
 * the formats they read. The tests fail if an observed attribute is missing from here or from
 * the docs.
 *
 * @typedef {object} AttributeInfo
 * @property {string} description Markdown, for people writing HTML. Leave out the default.
 * @property {'string' | 'number' | 'boolean' | 'enum'} type
 * @property {Record<string, string>} [values] The allowed values of an enum, each with a description.
 * @property {string} [default] The value used without the attribute. Leave out for booleans.
 * @property {boolean} [bare] Whether the attribute also works without a value. Always true for booleans.
 * @property {string} docs The section that describes it, in the docs folder.
 *
 * @typedef {object} ElementInfo
 * @property {string} description
 * @property {string} className
 * @property {string} module The file in `dist/` that defines the element.
 * @property {string} docs
 * @property {Record<string, AttributeInfo>} attributes
 */

/** @type {Record<string, ElementInfo>} */
export const ELEMENTS = {
    'frame-seq': {
        description: 'Plays images or other elements in sequence, like a flipbook. The frames are nested inside it or come from `src`.',
        className: 'HTMLFrameSeqElement',
        module: 'HTMLFrameSeqElement.js',
        docs: 'reference.md',
        attributes: {
            'src': {
                description: 'Where the frames come from, instead of nested elements: a numbered image sequence such as `walk[0001-0008].png`, or the URL of a sprite sheet or video. For a sheet, also set `sheet-columns` or `sheet-rows`. For a video, also set `video-fps` or `video-frames`.',
                type: 'string',
                docs: 'frames.md#filename-patterns'
            },
            'sheet-columns': {
                description: 'The number of columns in a sprite sheet. Setting this or `sheet-rows` makes `src` a sheet.',
                type: 'number',
                default: '1',
                docs: 'frames.md#sprite-sheets'
            },
            'sheet-rows': {
                description: 'The number of rows in a sprite sheet. Setting this or `sheet-columns` makes `src` a sheet.',
                type: 'number',
                default: '1',
                docs: 'frames.md#sprite-sheets'
            },
            'sheet-gap': {
                description: 'The space between the cells of a sprite sheet, in image pixels.',
                type: 'number',
                default: '0',
                docs: 'frames.md#sprite-sheets'
            },
            'sheet-margin': {
                description: 'The space around the edge of a sprite sheet, in image pixels.',
                type: 'number',
                default: '0',
                docs: 'frames.md#sprite-sheets'
            },
            'video-fps': {
                description: 'How many frames to take from each second of a video. Setting this or `video-frames` makes `src` a video. Also the default for `fps`.',
                type: 'number',
                docs: 'frames.md#video'
            },
            'video-frames': {
                description: 'How many evenly spaced frames to take from a video. Setting this or `video-fps` makes `src` a video. Overrides `video-fps`.',
                type: 'number',
                docs: 'frames.md#video'
            },
            'video-start': {
                description: 'Where to start taking frames from a video, in seconds.',
                type: 'number',
                default: '0',
                docs: 'frames.md#video'
            },
            'video-end': {
                description: 'Where to stop taking frames from a video, in seconds. Uses the rest of the video if not set. If it is before `video-start`, the frames count down.',
                type: 'number',
                docs: 'frames.md#video'
            },
            'frame-start': {
                description: 'The first frame of `src` to use, starting from 1. Has no effect on nested frames.',
                type: 'number',
                default: '1',
                docs: 'frames.md#choosing-frames'
            },
            'frame-end': {
                description: 'The last frame of `src` to use. Uses all the rest if not set. If it is before `frame-start`, the frames count down. Has no effect on nested frames.',
                type: 'number',
                docs: 'frames.md#choosing-frames'
            },
            'frame-step': {
                description: 'Use every nth frame of `src`, such as `2` for every other one. Has no effect on nested frames.',
                type: 'number',
                default: '1',
                docs: 'frames.md#choosing-frames'
            },
            'fps': {
                description: 'Playback speed, in frames per second. For a video, defaults to `video-fps` if that is in use.',
                type: 'number',
                default: '15',
                docs: 'reference.md#attributes'
            },
            'autoplay': {
                description: 'Starts playing as soon as the element is on the page.',
                type: 'boolean',
                docs: 'reference.md#attributes'
            },
            'reverse': {
                description: 'Plays in the opposite direction.',
                type: 'boolean',
                docs: 'reference.md#attributes'
            },
            'pingpong': {
                description: 'Turns around at the end and plays back to the start, once or continuously with `loop`.',
                type: 'boolean',
                docs: 'reference.md#attributes'
            },
            'loop': {
                description: 'Repeats the animation continuously.',
                type: 'boolean',
                docs: 'reference.md#attributes'
            },
            'onion-before': {
                description: 'Onion skinning: how many of the previous frames to show as faded overlays. Without a value, shows one.',
                type: 'number',
                default: '0',
                bare: true,
                docs: 'onion-skinning.md'
            },
            'onion-after': {
                description: 'Onion skinning: how many of the next frames to show as faded overlays. Without a value, shows one.',
                type: 'number',
                default: '0',
                bare: true,
                docs: 'onion-skinning.md'
            },
            'onion-loop': {
                description: 'Onion skinning: carries the overlays on past either end from the other. Only has an effect with `loop`, and not with `pingpong`.',
                type: 'boolean',
                docs: 'onion-skinning.md#looping'
            },
            'onion-background': {
                description: 'Onion skinning: what the frames are drawn on, so that overlays only show their lines and can be tinted.',
                type: 'enum',
                values: {
                    'light': 'For dark lines on a white, pale or transparent background.',
                    'dark': 'For light lines on a black, dark or transparent background.'
                },
                docs: 'onion-skinning.md#backgrounds-and-tinting'
            },
            'width': {
                description: 'The width of the element, in pixels (`320`) or as a percentage (`50%`). Frames are scaled to fit.',
                type: 'string',
                docs: 'frames.md#frame-sizes'
            },
            'height': {
                description: 'The height of the element, in pixels (`240`) or as a percentage (`50%`). Frames are scaled to fit.',
                type: 'string',
                docs: 'frames.md#frame-sizes'
            },
            'fit': {
                description: 'How images are scaled to the element\'s size, as in CSS `object-fit`.',
                type: 'enum',
                values: {
                    'contain': 'Fits the whole image inside the element, keeping its proportions.',
                    'cover': 'Fills the element, keeping the image\'s proportions and cropping what doesn\'t fit.',
                    'fill': 'Stretches the image to fill the element.',
                    'none': 'Keeps the image at its own size.',
                    'scale-down': 'As `contain`, but never enlarges the image.'
                },
                default: 'contain',
                docs: 'frames.md#frame-sizes'
            },
            'preload': {
                description: 'Decodes all the frames before playback starts.',
                type: 'boolean',
                docs: 'frames.md#buffering'
            },
            'buffer': {
                description: 'How many upcoming frames to decode ahead during playback. `0` turns buffering off.',
                type: 'number',
                default: '10',
                docs: 'frames.md#buffering'
            },
            'data-sorting': {
                description: 'The order of the frames.',
                type: 'enum',
                values: {
                    'default': 'The order of the HTML.',
                    'frame': 'By image filename, comparing numbers by value.',
                    'reverse': 'The reverse order of the HTML.'
                },
                default: 'default',
                docs: 'frames.md#frame-order'
            }
        }
    },
    'frame-seq-player': {
        description: 'Adds player controls to the `<frame-seq>` directly inside it.',
        className: 'HTMLFrameSeqPlayerElement',
        module: 'HTMLFrameSeqPlayerElement.js',
        docs: 'player.md',
        attributes: {
            'advanced': {
                description: 'Adds a second row of controls for animators, with first and last frame, reverse, ping-pong, onion skinning and frame rate.',
                type: 'boolean',
                docs: 'player.md#advanced-mode'
            }
        }
    }
};
