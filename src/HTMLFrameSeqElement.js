/**
 * Event dispatched by `<frame-seq>` when its playback state changes, or when
 * playback loops, reaches its end, or waits for frames to load.
 * @extends Event
 */
class PlaybackEvent extends Event
{
    static PLAY = 'play';
    static PAUSE = 'pause';
    static STOP = 'stop';
    static LOOP = 'loop';
    static ENDED = 'ended';
    static BUFFERING = 'buffering';
    static BUFFERED = 'buffered';

    static STATE_CHANGED = 'stateChanged';
}



/** @typedef {'stopped' | 'playing' | 'paused'} PlaybackState */

/** The event announcing a change to each state. */
const STATE_EVENTS = {
    playing: PlaybackEvent.PLAY,
    paused: PlaybackEvent.PAUSE,
    stopped: PlaybackEvent.STOP
};

const DEFAULT_FPS = 15;
const DEFAULT_BUFFER = 10;
// A gap longer than this between animation frames (e.g. a backgrounded tab)
// resumes with a single step rather than jumping ahead to catch up.
const MAX_FRAME_GAP_MS = 250;

/** @typedef {'default' | 'frame' | 'reverse'} FrameSorting */

const SORTINGS = ['default', 'frame', 'reverse'];
// Compares digits within names by value, so frame2 comes before frame10.
const FILENAME_ORDER = new Intl.Collator('en', { numeric: true });

/** @typedef {'contain' | 'cover' | 'fill' | 'none' | 'scale-down'} FrameFit */

const FITS = ['contain', 'cover', 'fill', 'none', 'scale-down'];

const DEFAULT_ONION_FRAMES = 1;

// Overlays are placed over the current frame, which alone decides the layout. They are above
// it so that they show even over opaque images.
// Most of this is !important so that page styles for the frames can't move the overlays.
// Only the current frame may have the anchor name: Safari freezes if hidden frames have it too.
// Browsers without anchor positioning need the element to be a grid, which can change its
// layout, and their overlays don't follow a current frame that the page has centred.
const ONION_STYLES = `
    :host { position: relative; isolation: isolate; }
    ::slotted([data-frame-seq-onion][inert]), [part~=frame][data-frame-seq-onion][inert] {
        position: absolute !important;
        z-index: 1 !important;
        pointer-events: none !important;
    }
    /* :where() lets the element's own 'fit' take over. */
    ::slotted(:where([data-frame-seq-onion])), :where([part~=frame][data-frame-seq-onion]) { object-fit: contain; }
    @supports (top: anchor(top)) {
        ::slotted([data-frame-seq-onion-anchor]), [part~=frame][data-frame-seq-onion-anchor] {
            anchor-name: --frame-seq-current;
        }
        ::slotted([data-frame-seq-onion][inert]), [part~=frame][data-frame-seq-onion][inert] {
            position-anchor: --frame-seq-current !important;
            inset: auto !important;
            top: anchor(top) !important;
            left: anchor(left) !important;
            box-sizing: border-box !important;
            width: anchor-size(width) !important; height: anchor-size(height) !important;
            min-width: 0 !important; min-height: 0 !important;
            max-width: none !important; max-height: none !important;
            margin: 0 !important;
        }
    }
    @supports not (top: anchor(top)) {
        :host { display: inline-grid; overflow: clip; }
        :host([hidden]) { display: none; }
        ::slotted([data-frame-seq-onion][inert]), [part~=frame][data-frame-seq-onion][inert] {
            inset: 0 !important;
            grid-area: 1 / 1 / 2 / 2 !important;
        }
    }`;

/**
 * Styles that fade the overlays. Each has a strength, from 1 for the nearest down to almost 0,
 * so the fade stretches over however many there are. By default the more there are, the fainter
 * they all are: opaque overlays with opacities adding up to 1.1 (ln 3) leave about a third of
 * the current frame showing through.
 * @param {number} before The most overlays there can be before the current frame.
 * @param {number} after The most there can be after it.
 * @returns {string}
 */
function getOnionFadeStyles(before, after)
{
    const sides = Math.sign(before) + Math.sign(after);
    const getRule = (fade, strength) => {
        // Close to the sum of the strengths, which CSS can't add up itself. Exact for a fade of 1.
        const total = `(${before + after} / (${fade} + 1) + ${sides / 2})`;
        return `::slotted([data-frame-seq-onion][inert]), [part~=frame][data-frame-seq-onion][inert] {
            opacity: calc(var(--frame-seq-onion-opacity, min(0.25, 1.1 / ${total})) * ${strength}) !important;
        }`;
    };
    const strength = 'var(--frame-seq-onion-strength, 1)';
    const fade = 'max(0, var(--frame-seq-onion-fade, 1))';
    return `${getRule(1, strength)}
        @supports (opacity: pow(1, 1)) { ${getRule(fade, `pow(${strength}, ${fade})`)} }`;
}

// Lays frames out in a box of the element's own size. Used only when it has one.
// Page styles beat :host and ::slotted, so a page can still set its own size, display or
// object-fit. The frame sizes are !important because common resets such as
// img { max-width: 100%; height: auto } would otherwise break the fit.
const BOX_STYLES = `
    :host { display: inline-grid; grid-template: 100% / 100%; min-height: 0; overflow: clip; }
    :host([hidden]) { display: none; }
    ::slotted(:is(img, video, canvas, svg)), [part~=frame] {
        display: block;
        width: 100% !important; height: 100% !important;
        min-width: 0 !important; min-height: 0 !important;
        max-width: none !important; max-height: none !important;
    }`;

/**
 * Convert a 'width' or 'height' attribute to a CSS length.
 * @param {string | null} value Pixels (`320` or `320px`) or a percentage (`50%`).
 * @returns {string} Empty if missing or invalid.
 */
function parseDimension(value)
{
    const [, number, unit] = value?.trim().match(/^(\d+(?:\.\d+)?|\.\d+)(px|%)?$/i) ?? [];
    return number ? number + (unit ?? 'px') : '';
}

// Guards against a mistyped range creating enough images to freeze the page.
const MAX_SRC_FRAMES = 10000;

/**
 * Expand a pattern such as `walk[0001-0008].png` into one URL per frame.
 * Numbers are zero-padded if either end of the range is, and may count down.
 * @param {string} pattern
 * @returns {string[] | null} Null unless the pattern has exactly one usable range.
 */
function expandSrc(pattern)
{
    const ranges = [...pattern.matchAll(/\[(\d+)-(\d+)\]/g)];
    if(ranges.length !== 1)
    {
        return null;
    }
    const [range, first, last] = ranges[0];
    const start = Number(first);
    const count = Math.abs(Number(last) - start) + 1;
    if(count > MAX_SRC_FRAMES)
    {
        return null;
    }
    const before = pattern.slice(0, ranges[0].index);
    const after = pattern.slice(ranges[0].index + range.length);
    const padded = [first, last].some(end => end.length > 1 && end.startsWith('0'));
    const digits = padded ? Math.max(first.length, last.length) : 0;
    const step = Number(last) < start ? -1 : 1;
    return Array.from({ length: count }, (_, i) =>
        before + String(start + i * step).padStart(digits, '0') + after);
}

/**
 * The image filename that places a frame in a numbered sequence.
 * @param {Element} frame An image, or an element containing one.
 * @returns {string} Empty if there is no filename to sort by.
 */
function getFrameFilename(frame)
{
    const img = frame instanceof HTMLImageElement ? frame : frame.querySelector('img');
    const src = img?.getAttribute('src')?.trim() ?? '';
    return /^(data|blob):/i.test(src) ? '' : src.split(/[?#]/)[0].split('/').pop();
}



/**
 * The images that must be ready before a frame can be shown.
 * @param {Element} frame
 * @returns {HTMLImageElement[]}
 */
function getFrameImages(frame)
{
    return frame instanceof HTMLImageElement ? [frame] : [...frame.querySelectorAll('img')];
}

/** Images that have been decoded, or have failed to, at least once. */
const decodedImages = new WeakSet();

/**
 * Load and decode an image. Never rejects: a broken image must not hold up the rest.
 * @param {HTMLImageElement} img
 * @returns {Promise<void>}
 */
async function decodeImage(img)
{
    if(img.loading === 'lazy')
    {
        // Hidden lazy images never load, so decoding one would never finish.
        img.loading = 'eager';
    }
    try
    {
        await img.decode();
    }
    catch
    {
        // Broken, or its source changed. Either way isImageReady() has the answer.
    }
    decodedImages.add(img);
}

/**
 * Whether an image can be shown without a delay. Broken images count as ready, and
 * one whose source has changed is not ready until the new source has loaded.
 * @param {HTMLImageElement} img
 * @returns {boolean}
 */
function isImageReady(img)
{
    // Without decode() (e.g. in jsdom) there is nothing to wait for.
    return !img.decode || (img.complete && decodedImages.has(img));
}



/**
 * Flipbook-style playback of its child elements, one child per frame, or of a
 * numbered image sequence given by the `src` attribute.
 *
 * Child frames stay in the light DOM and are projected through a slot, so they can be
 * styled from the page and added or removed at any time.
 *
 * @author Adam Shailer <adasha76@outlook.com>
 * @extends HTMLElement
 * @fires PlaybackEvent#play
 * @fires PlaybackEvent#pause
 * @fires PlaybackEvent#stop
 * @fires PlaybackEvent#loop
 * @fires PlaybackEvent#ended
 * @fires PlaybackEvent#buffering
 * @fires PlaybackEvent#buffered
 * @fires PlaybackEvent#stateChanged
 * @fires Event#enterFrame
 * @fires Event#loaded
 */
class HTMLFrameSeqElement extends HTMLElement
{
    static observedAttributes = ['autoplay', 'buffer', 'data-sorting', 'firstframe', 'fit', 'fps', 'height', 'loop', 'onion-after', 'onion-before', 'pingpong', 'preload', 'reverse', 'src', 'width'];

    #slot;
    #boxStyles = new CSSStyleSheet();
    // The most overlays there can be on each side of the current frame.
    #onionReach = { before: 0, after: 0 };
    // The frames shown as overlays, and whether each was already inert.
    #onionFrames = new Map();
    // The current frame, while overlays are attached to it.
    #onionAnchor = null;
    #currentFrame = 1;
    /** @type {PlaybackState} */
    #state = 'stopped';
    // Whether a pingpong trip has turned around and is heading back to its start.
    #returning = false;
    #playbackRequest = null;
    #lastFrameTime = 0;
    #elapsed = 0;
    #renderRequest = null;
    #initialised = false;
    // Whether 'autoplay' still applies: not once playback has been controlled, as with <video>.
    #canAutoplay = true;
    // Whether the playhead is waiting at the start, which can move with 'reverse' or the frames.
    #atStart = true;
    #loaded = false;
    #preloading = null;
    // Whether playback is being held until the upcoming frames are ready.
    #buffering = false;
    // Images of the upcoming frames, which have been sent for decoding.
    #bufferedImages = new Set();
    // The last filename sort, reused until the frames or their filenames change.
    #sortedFrames = [];
    #sortedFrom = [];
    // Images created from the 'src' pattern, or null to use the child elements.
    #srcFrames = null;



    constructor()
    {
        super();

        // Constructors must not inspect children or attributes: they may not exist yet.
        const shadow = this.attachShadow({ mode: 'open' });
        this.#slot = document.createElement('slot');
        this.#slot.addEventListener('slotchange', () => this.#onFramesChanged());
        shadow.append(this.#slot);
        shadow.adoptedStyleSheets = [this.#boxStyles];
    }



    // PROPERTIES

    /**
     * The current playhead position, starting at 1.
     * @type {number}
     */
    get currentFrame()
    {
        return this.#currentFrame;
    }

    set currentFrame(value)
    {
        let num = Number(value);
        if(!Number.isFinite(num))
        {
            throw new TypeError('Frame number must be a finite number.');
        }
        if(!Number.isInteger(num))
        {
            console.warn('frame-seq: frame number must be an integer. Fraction discarded.');
            num = Math.floor(num);
        }
        if(num < 1 || num > this.totalFrames)
        {
            console.warn('frame-seq: frame number out of range. Closest value used.');
        }
        this.#atStart = false;
        this.#seek(num);
    }

    /**
     * The number of frames (read-only).
     * @type {number}
     */
    get totalFrames()
    {
        return this.#unsortedFrames.length;
    }

    /**
     * Playback speed in frames per second. Falls back to the default when the
     * attribute is missing or not a positive number.
     * @type {number}
     */
    get fps()
    {
        if(!this.hasAttribute('fps'))
        {
            return DEFAULT_FPS;
        }
        const fps = Number(this.getAttribute('fps'));
        return Number.isFinite(fps) && fps > 0 ? fps : DEFAULT_FPS;
    }

    set fps(value)
    {
        this.setAttribute('fps', value);
    }

    /**
     * The number of upcoming frames to decode during playback. Zero turns buffering
     * off. Falls back to the default when the attribute is missing or invalid.
     * @type {number}
     */
    get buffer()
    {
        // A bare 'buffer' attribute means the default, not zero.
        const value = this.getAttribute('buffer')?.trim();
        const buffer = value ? Number(value) : NaN;
        return Number.isFinite(buffer) && buffer >= 0 ? Math.floor(buffer) : DEFAULT_BUFFER;
    }

    set buffer(value)
    {
        this.setAttribute('buffer', value);
    }

    /**
     * Running time in seconds at the current fps (read-only). With 'pingpong' this
     * covers the trip there and back, or one full cycle if 'loop' is also set.
     * @type {number}
     */
    get duration()
    {
        const total = this.totalFrames;
        // The turning frame is shown once; when looping, so is the starting frame.
        const steps = this.pingpong ? Math.max(total, total * 2 - (this.loop ? 2 : 1)) : total;
        return steps / this.fps;
    }

    /**
     * The pattern for a numbered image sequence, e.g. `walk[0001-0008].png`.
     * While it is valid, its images are used instead of the child elements.
     * @type {string | null}
     */
    get src()
    {
        return this.getAttribute('src');
    }

    set src(value)
    {
        this.setAttribute('src', value);
    }

    get autoplay()
    {
        return this.hasAttribute('autoplay');
    }

    set autoplay(value)
    {
        this.toggleAttribute('autoplay', Boolean(value));
    }

    get loop()
    {
        return this.hasAttribute('loop');
    }

    set loop(value)
    {
        this.toggleAttribute('loop', Boolean(value));
    }

    /**
     * How many of the preceding frames to show as faded overlays. A bare attribute means
     * one, as does an invalid value.
     * @type {number}
     */
    get onionBefore()
    {
        return this.#getOnionFrameCount('onion-before');
    }

    set onionBefore(value)
    {
        this.setAttribute('onion-before', value);
    }

    /**
     * How many of the following frames to show as faded overlays. A bare attribute means
     * one, as does an invalid value.
     * @type {number}
     */
    get onionAfter()
    {
        return this.#getOnionFrameCount('onion-after');
    }

    set onionAfter(value)
    {
        this.setAttribute('onion-after', value);
    }

    get reverse()
    {
        return this.hasAttribute('reverse');
    }

    set reverse(value)
    {
        this.toggleAttribute('reverse', Boolean(value));
    }

    /**
     * Whether playback turns around at the end of the sequence and returns to its
     * start. Plays there and back once, or continuously if 'loop' is set.
     * @type {boolean}
     */
    get pingpong()
    {
        return this.hasAttribute('pingpong');
    }

    set pingpong(value)
    {
        this.toggleAttribute('pingpong', Boolean(value));
    }

    get preload()
    {
        return this.hasAttribute('preload');
    }

    set preload(value)
    {
        this.toggleAttribute('preload', Boolean(value));
    }

    /**
     * How images are scaled to the element's size, as in CSS `object-fit`.
     * @type {FrameFit}
     */
    get fit()
    {
        const fit = this.getAttribute('fit')?.toLowerCase();
        return FITS.includes(fit) ? fit : 'contain';
    }

    set fit(value)
    {
        this.setAttribute('fit', value);
    }

    /**
     * The width of the element, in pixels or as a percentage.
     * @type {string | null}
     */
    get width()
    {
        return this.getAttribute('width');
    }

    set width(value)
    {
        this.setAttribute('width', value);
    }

    /**
     * The height of the element, in pixels or as a percentage.
     * @type {string | null}
     */
    get height()
    {
        return this.getAttribute('height');
    }

    set height(value)
    {
        this.setAttribute('height', value);
    }

    /** Whether preloading has finished (read-only). */
    get loaded()
    {
        return this.#loaded;
    }

    /** Whether playback is waiting for upcoming frames to load (read-only). */
    get buffering()
    {
        return this.#buffering;
    }

    /** @type {PlaybackState} */
    get state()
    {
        return this.#state;
    }

    get playing()
    {
        return this.#state === 'playing';
    }

    get paused()
    {
        return this.#state === 'paused';
    }

    get stopped()
    {
        return this.#state === 'stopped';
    }



    // METHODS

    /**
     * Begin or continue playback from the current frame. If playback is already at its end,
     * start again from the first frame, or the last frame if 'reverse' is set.
     */
    play()
    {
        this.#canAutoplay = false;
        if(!this.playing)
        {
            if(this.#atStart || !this.#getNextPosition({ frame: this.#currentFrame, returning: this.#returning }))
            {
                this.#returning = false;
                this.#seek(this.#startFrame);
            }
            this.#atStart = false;
            this.#startPlayback();
        }
        this.#setState('playing');
    }

    /**
     * Pause playback at the current frame.
     */
    pause()
    {
        this.#canAutoplay = false;
        this.#stopPlayback();
        this.#buffering = false;
        this.#setState('paused');
    }

    /**
     * Stop playback and return to the first frame, or the last frame if 'reverse' is set.
     */
    stop()
    {
        this.#canAutoplay = false;
        this.#stopPlayback();
        this.#buffering = false;
        this.#returning = false;
        this.#atStart = true;
        this.#seek(this.#startFrame);
        this.#setState('stopped');
    }

    /**
     * Go to a specific frame and play on from there. Unlike play(), doesn't start again from the end.
     * @param {number} frame
     */
    gotoAndPlay(frame)
    {
        this.currentFrame = frame;
        this.#canAutoplay = false;
        this.#startPlayback();
        this.#setState('playing');
    }

    /**
     * Go to a specific frame and pause playback.
     * @param {number} frame
     */
    gotoAndPause(frame)
    {
        this.currentFrame = frame;
        this.pause();
    }

    /**
     * Advance by one frame.
     */
    nextFrame()
    {
        this.#atStart = false;
        this.#seek(this.#currentFrame + 1);
    }

    /**
     * Go back one frame.
     */
    prevFrame()
    {
        this.#atStart = false;
        this.#seek(this.#currentFrame - 1);
    }



    // LIFECYCLE

    connectedCallback()
    {
        if(this.#initialised)
        {
            // Re-inserted (e.g. moved in the DOM): carry on where we left off.
            if(this.playing)
            {
                this.#startPlayback();
            }
            this.#render();
            return;
        }
        this.#initialised = true;

        if(this.playing)
        {
            // play() was called before the element was inserted.
            this.#startPlayback();
        }
        else if(this.#atStart)
        {
            this.#seek(this.#startFrame);
        }

        if(this.preload)
        {
            this.#preloadFrames().then(() => {
                if(this.#atStart)
                {
                    this.#seek(this.#startFrame);
                }
                this.#autoplay();
            });
        }
        else
        {
            this.#autoplay();
        }
        // Show a single frame straight away rather than every frame until the next animation frame.
        this.#render();
    }

    disconnectedCallback()
    {
        this.#stopPlayback();
        this.#cancelRender();
        this.#clearOnionFrames();
    }

    attributeChangedCallback(name, oldValue, newValue)
    {
        if(name === 'fps')
        {
            if(newValue !== null && !(Number(newValue) > 0))
            {
                console.warn(`frame-seq: invalid fps "${newValue}". Using ${DEFAULT_FPS}.`);
            }
            if(this.playing)
            {
                this.#startPlayback();
            }
        }
        else if(name === 'buffer')
        {
            if(newValue?.trim() && !(Number.isFinite(Number(newValue)) && Number(newValue) >= 0))
            {
                console.warn(`frame-seq: invalid buffer "${newValue}". Using ${DEFAULT_BUFFER}.`);
            }
        }
        else if(name === 'pingpong')
        {
            this.#returning = false;
        }
        else if(name === 'onion-before' || name === 'onion-after')
        {
            if(newValue?.trim() && !(Number.isFinite(Number(newValue)) && Number(newValue) >= 0))
            {
                console.warn(`frame-seq: invalid ${name} "${newValue}". Using ${DEFAULT_ONION_FRAMES}.`);
            }
            if(this.isConnected)
            {
                this.#requestRender();
            }
        }
        else if(name === 'data-sorting')
        {
            if(newValue !== null && !SORTINGS.includes(newValue.toLowerCase()))
            {
                console.warn(`frame-seq: unknown data-sorting "${newValue}". Using "default".`);
            }
            if(this.#initialised)
            {
                this.#requestRender();
            }
        }
        else if(name === 'width' || name === 'height')
        {
            if(newValue !== null && !parseDimension(newValue))
            {
                console.warn(`frame-seq: invalid ${name} "${newValue}". Use pixels or a percentage, e.g. "320" or "50%".`);
            }
            this.#applySize();
        }
        else if(name === 'fit')
        {
            if(newValue !== null && !FITS.includes(newValue.toLowerCase()))
            {
                console.warn(`frame-seq: unknown fit "${newValue}". Using "contain".`);
            }
            this.#applySize();
        }
        else if(name === 'src' && newValue !== oldValue)
        {
            this.#applySrc(newValue);
        }
        // 'preload' and 'autoplay' are applied on connection; the rest are read on demand.
        this.#emitStateChanged();
    }



    // INTERNALS

    /**
     * The frames in playback order.
     * @type {Element[]}
     */
    get #frames()
    {
        const frames = this.#unsortedFrames;
        switch(this.#sorting)
        {
            case 'frame': return this.#sortByFilename(frames);
            case 'reverse': return frames.reverse();
            default: return frames;
        }
    }

    /** @type {Element[]} A new array, safe to reorder. */
    get #unsortedFrames()
    {
        return this.#srcFrames ? [...this.#srcFrames] : this.#slot.assignedElements();
    }

    /** @type {FrameSorting} */
    get #sorting()
    {
        const sorting = this.getAttribute('data-sorting')?.toLowerCase();
        return SORTINGS.includes(sorting) ? sorting : 'default';
    }

    /**
     * Order frames by the numbers in their image filenames. Frames without a filename
     * go last, and ties keep their child order.
     * @param {Element[]} frames
     * @returns {Element[]}
     */
    #sortByFilename(frames)
    {
        const entries = frames.map(frame => ({ frame, name: getFrameFilename(frame) }));
        const unchanged = entries.length === this.#sortedFrom.length
            && entries.every(({ frame, name }, i) =>
                frame === this.#sortedFrom[i].frame && name === this.#sortedFrom[i].name);
        if(!unchanged)
        {
            this.#sortedFrom = entries;
            this.#sortedFrames = [...entries]
                .sort((a, b) => !a.name - !b.name || FILENAME_ORDER.compare(a.name, b.name))
                .map(({ frame }) => frame);
        }
        return this.#sortedFrames;
    }

    get #startFrame()
    {
        return this.reverse ? this.totalFrames : 1;
    }

    #autoplay()
    {
        if(this.autoplay && this.#canAutoplay && this.isConnected)
        {
            this.play();
        }
    }

    /**
     * Move the playhead, clamped to the available frames, and schedule a redraw.
     * @param {number} frame
     */
    #seek(frame)
    {
        this.#currentFrame = Math.min(Math.max(1, frame), Math.max(1, this.totalFrames));
        this.#requestRender();
    }

    #setState(state)
    {
        const changed = state !== this.#state;
        this.#state = state;
        if(changed)
        {
            this.#emit(STATE_EVENTS[state]);
        }
        this.#emitStateChanged();
    }

    #emit(type)
    {
        this.dispatchEvent(new PlaybackEvent(type));
    }

    #emitStateChanged()
    {
        this.#emit(PlaybackEvent.STATE_CHANGED);
    }

    /**
     * Size the element and fit its frames to it. Without a size or a 'fit' there is
     * no box to fit frames to, so they keep their own sizes. A size in pixels also sets
     * the proportions, as on an <img>, so a page can scale it with `height: auto`.
     */
    #applySize()
    {
        const width = parseDimension(this.width);
        const height = parseDimension(this.height);
        const ratio = [width, height].every(size => /px$/i.test(size))
            ? `aspect-ratio: ${parseFloat(width)} / ${parseFloat(height)};`
            : '';
        const box = !width && !height && !this.hasAttribute('fit') ? '' : `${BOX_STYLES}
            :host { ${width && `width: ${width};`} ${height && `height: ${height};`} ${ratio} }
            ::slotted(*), [part~=frame] { object-fit: ${this.fit}; }`;
        const { before, after } = this.#onionReach;
        this.#boxStyles.replaceSync(before || after ? ONION_STYLES + getOnionFadeStyles(before, after) + box : box);
    }

    /**
     * Replace the generated images with those for a new 'src' pattern.
     * @param {string | null} src
     */
    #applySrc(src)
    {
        const urls = src ? expandSrc(src) : null;
        if(src && !urls)
        {
            console.warn(`frame-seq: src "${src}" needs one number range of up to ${MAX_SRC_FRAMES} frames, e.g. "walk[0001-0008].png". Using child elements.`);
        }

        this.#srcFrames?.forEach(img => img.remove());
        this.#srcFrames = urls?.map(url => {
            const img = document.createElement('img');
            img.alt = '';
            img.part = 'frame';
            img.style.display = 'none';
            img.src = url;
            return img;
        }) ?? null;
        this.#slot.style.display = urls ? 'none' : '';
        this.shadowRoot.append(...this.#srcFrames ?? []);

        if(this.#loaded)
        {
            this.#loaded = false;
            this.#preloading = null;
            if(this.preload)
            {
                this.#preloadFrames();
            }
        }
        if(this.#initialised)
        {
            this.#onFramesChanged();
        }
    }

    #onFramesChanged()
    {
        this.#seek(this.#currentFrame);
        this.#render();
    }

    /**
     * Decode every image in the frames so playback does not stall on first showing.
     * Resolves once all have been decoded (or failed to decode).
     * @returns {Promise<void>}
     */
    #preloadFrames()
    {
        this.#preloading ??= (async () => {
            let srcFrames;
            do
            {
                srcFrames = this.#srcFrames;
                await Promise.all(this.#frames.flatMap(getFrameImages).map(decodeImage));
            }
            while(srcFrames !== this.#srcFrames); // 'src' changed meanwhile: load the new images too.
            this.#loaded = true;
            this.dispatchEvent(new Event('loaded'));
        })();
        return this.#preloading;
    }

    /**
     * The images of the upcoming frames, in the order playback will reach them.
     * @param {number} count How many frames to look ahead.
     * @returns {HTMLImageElement[]}
     */
    #getUpcomingImages(count)
    {
        const frames = this.#frames;
        const upcoming = new Set();
        let position = { frame: this.#currentFrame, returning: this.#returning };
        // Two passes cover every frame, even when pingponging.
        for(let i = Math.min(count, frames.length * 2); i > 0; i--)
        {
            position = this.#getNextPosition(position);
            if(!position)
            {
                break;
            }
            upcoming.add(frames[position.frame - 1]);
        }
        return [...upcoming].flatMap(getFrameImages);
    }

    /** Start decoding any upcoming images that are not already in the buffer. */
    #fillBuffer()
    {
        const images = new Set(this.#getUpcomingImages(this.buffer));
        for(const img of images)
        {
            // Decoded again on each approach, as browsers may discard decoded images.
            if(!this.#bufferedImages.has(img))
            {
                decodeImage(img);
            }
        }
        this.#bufferedImages = images;
    }

    /**
     * Whether playback must wait. It only starts waiting if the very next frame isn't
     * ready, but then refills the whole buffer rather than stuttering on frame by frame.
     * @returns {boolean}
     */
    #needsToWait()
    {
        this.#fillBuffer();
        const count = this.#buffering ? this.buffer : Math.min(1, this.buffer);
        return !this.#getUpcomingImages(count).every(isImageReady);
    }

    #startPlayback()
    {
        this.#stopPlayback();
        this.#lastFrameTime = performance.now();
        this.#elapsed = 0;
        this.#playbackRequest = requestAnimationFrame(this.#onAnimationFrame);
        this.#fillBuffer();
    }

    #stopPlayback()
    {
        if(this.#playbackRequest !== null)
        {
            cancelAnimationFrame(this.#playbackRequest);
            this.#playbackRequest = null;
        }
    }

    /**
     * Playback loop: accumulate real elapsed time and step once per frame interval,
     * so playback keeps to the fps regardless of display refresh rate.
     * @param {DOMHighResTimeStamp} now
     */
    #onAnimationFrame = now => {
        // Queued before stepping, so that listeners which pause, restart or remove the
        // element cancel or replace this request instead of adding a second loop.
        this.#playbackRequest = requestAnimationFrame(this.#onAnimationFrame);

        const interval = 1000 / this.fps;
        let delta = Math.max(0, now - this.#lastFrameTime);
        if(delta > Math.max(interval, MAX_FRAME_GAP_MS))
        {
            delta = interval;
        }
        this.#lastFrameTime = now;
        this.#elapsed += delta;

        const frameBefore = this.#currentFrame;
        while(this.#elapsed >= interval && this.#playbackRequest !== null)
        {
            if(this.#needsToWait() !== this.#buffering)
            {
                this.#buffering = !this.#buffering;
                this.#emit(this.#buffering ? PlaybackEvent.BUFFERING : PlaybackEvent.BUFFERED);
                continue; // Listeners may have paused or restarted playback.
            }
            if(this.#buffering)
            {
                // Step as soon as the frames are ready, without catching up.
                this.#elapsed = interval;
                break;
            }
            this.#elapsed -= interval;
            this.#tick();
        }
        if(this.#currentFrame !== frameBefore)
        {
            // Render in this animation frame rather than queueing for the next.
            this.#render();
            if(this.#playbackRequest !== null)
            {
                this.#fillBuffer();
            }
        }
    };

    /**
     * Where playback goes after a given position, allowing for direction, looping and
     * turning around.
     * @param {{ frame: number, returning: boolean }} position
     * @returns {{ frame: number, returning: boolean, looped: boolean } | null}
     *     Null at the end of the sequence.
     */
    #getNextPosition({ frame, returning })
    {
        const total = this.totalFrames;
        const step = this.reverse !== returning ? -1 : 1;
        let next = frame + step;
        let looped = false;

        if(next < 1 || next > total)
        {
            if(this.pingpong && total > 1 && (this.loop || !returning))
            {
                // Turn around without showing the end frame twice.
                looped = returning;
                returning = !returning;
                next = frame - step;
            }
            else if(this.loop)
            {
                next = step > 0 ? 1 : total;
                looped = total > 0;
            }
            else
            {
                return null;
            }
        }

        // A looping pingpong trip is complete as soon as it is back at its start.
        if(returning && this.loop && next === this.#startFrame)
        {
            returning = false;
            looped = true;
        }
        return { frame: next, returning, looped };
    }

    /** Advance one step in the playback direction, handling the end of the sequence. */
    #tick()
    {
        const next = this.#getNextPosition({ frame: this.#currentFrame, returning: this.#returning });
        if(!next)
        {
            this.#returning = false;
            this.pause();
            this.#emit(PlaybackEvent.ENDED);
            return;
        }

        this.#returning = next.returning;
        this.#seek(next.frame);
        if(next.looped)
        {
            this.#emit(PlaybackEvent.LOOP);
        }
    }

    /** Coalesce redraws so several changes within one frame render once. */
    #requestRender()
    {
        this.#renderRequest ??= requestAnimationFrame(() => {
            this.#renderRequest = null;
            this.#render();
        });
    }

    #cancelRender()
    {
        if(this.#renderRequest !== null)
        {
            cancelAnimationFrame(this.#renderRequest);
            this.#renderRequest = null;
        }
    }

    /**
     * @param {'onion-before' | 'onion-after'} name
     * @returns {number}
     */
    #getOnionFrameCount(name)
    {
        if(!this.hasAttribute(name))
        {
            return 0;
        }
        const value = this.getAttribute(name).trim();
        const count = value ? Number(value) : NaN;
        return Number.isFinite(count) && count >= 0 ? Math.floor(count) : DEFAULT_ONION_FRAMES;
    }

    /**
     * Turn a frame into an overlay.
     * @param {HTMLElement | SVGElement} frame
     * @param {number} offset Its position relative to the current frame, e.g. -2.
     * @param {number} strength How strongly to show it, up to 1.
     */
    #addOnionFrame(frame, offset, strength)
    {
        this.#onionFrames.set(frame, frame.hasAttribute('inert'));
        frame.setAttribute('data-frame-seq-onion', offset);
        frame.style.setProperty('--frame-seq-onion-strength', strength);
        frame.toggleAttribute('inert', true);
        if(this.#srcFrames)
        {
            // Pages can only reach these images through their parts.
            frame.part.add(offset < 0 ? 'onion-before' : 'onion-after');
        }
    }

    #clearOnionFrames()
    {
        // An overlay may have been removed or replaced by a new src pattern.
        for(const [frame, inert] of this.#onionFrames)
        {
            frame.removeAttribute('data-frame-seq-onion');
            frame.style.removeProperty('--frame-seq-onion-strength');
            frame.toggleAttribute('inert', inert);
            // Nested frames may have parts of their own, which are left alone.
            if(frame.getRootNode() === this.shadowRoot)
            {
                frame.part.remove('onion-before', 'onion-after');
            }
        }
        this.#onionFrames.clear();
        this.#onionAnchor?.removeAttribute('data-frame-seq-onion-anchor');
        this.#onionAnchor = null;
    }

    #render()
    {
        this.#cancelRender();

        const frames = this.#frames;
        if(frames.length)
        {
            this.dispatchEvent(new Event('enterFrame'));
        }

        // Change the layout and the visible frames in the same redraw.
        this.#clearOnionFrames();
        // Not limited by how near the current frame is to an end, or the overlays would get
        // stronger and weaker during playback.
        const most = this.isConnected ? Math.max(0, frames.length - 1) : 0;
        const before = Math.min(this.onionBefore, most);
        const after = Math.min(this.onionAfter, most);
        if(before !== this.#onionReach.before || after !== this.#onionReach.after)
        {
            this.#onionReach = { before, after };
            this.#applySize();
        }

        const current = this.#currentFrame - 1;
        if(before || after)
        {
            this.#onionAnchor = frames[current];
            this.#onionAnchor.toggleAttribute('data-frame-seq-onion-anchor', true);
        }
        frames.forEach((frame, i) => {
            const offset = i - current;
            const visible = offset >= -before && offset <= after;
            if(visible && offset !== 0)
            {
                const reach = offset < 0 ? before : after;
                this.#addOnionFrame(frame, offset, (reach + 1 - Math.abs(offset)) / reach);
            }
            frame.style.display = visible ? '' : 'none';
        });
    }
}



// Defined last: connectedCallback can run synchronously here and needs everything above.
if(!customElements.get('frame-seq'))
{
    customElements.define('frame-seq', HTMLFrameSeqElement);
}
