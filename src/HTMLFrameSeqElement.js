/**
 * Playback event dispatched by `<frame-seq>`.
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

const STATE_EVENTS = {
    playing: PlaybackEvent.PLAY,
    paused: PlaybackEvent.PAUSE,
    stopped: PlaybackEvent.STOP
};

const DEFAULT_FPS = 15;
const DEFAULT_BUFFER = 10;
// After a longer gap (e.g. a backgrounded tab), playback resumes without catching up.
const MAX_FRAME_GAP_MS = 250;

/** @typedef {'default' | 'frame' | 'reverse'} FrameSorting */

const SORTINGS = ['default', 'frame', 'reverse'];
// Numeric, so frame2 comes before frame10.
const FILENAME_ORDER = new Intl.Collator('en', { numeric: true });

/** @typedef {'contain' | 'cover' | 'fill' | 'none' | 'scale-down'} FrameFit */

const FITS = ['contain', 'cover', 'fill', 'none', 'scale-down'];

const DEFAULT_ONION_FRAMES = 1;

/** @typedef {'light' | 'dark'} OnionBackground */

// How overlays combine for each kind of background. The paper is the colour that vanishes when
// blended, and the tint is drawn over it with the opposite blend mode, colouring only the lines.
const ONION_BACKGROUNDS = {
    light: { paper: '#fff', blend: 'multiply', tint: '#000', tintBlend: 'screen' },
    dark: { paper: '#000', blend: 'screen', tint: '#fff', tintBlend: 'multiply' }
};

// Places overlays over the current frame, using !important so page styles can't move them.
// Only the current frame may have the anchor name: Safari freezes if hidden frames have it too.
// The grid fallback can change the element's layout, and assumes the frame isn't centred.
const ONION_STYLES = `
    :host { position: relative; isolation: isolate; }
    ::slotted([data-frame-seq-onion][inert]), [part~=frame][data-frame-seq-onion][inert] {
        position: absolute !important;
        z-index: 1 !important;
        pointer-events: none !important;
    }
    /* :where() lets 'fit' override this. */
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
 * Styles that fade overlays with distance. The default opacities add up to at most about
 * 1.1 (ln 3), which leaves a third of the current frame showing through. They are doubled
 * when blending with a background, as only the lines then cover anything.
 * @param {number} before Maximum overlays before the current frame.
 * @param {number} after Maximum overlays after it.
 * @param {OnionBackground | null} background
 * @returns {string}
 */
function getOnionFadeStyles(before, after, background)
{
    const [nearest, sum] = background ? [0.5, 2.2] : [0.25, 1.1];
    const sides = Math.sign(before) + Math.sign(after);
    const getRule = (fade, strength) => {
        // Approximates the sum of the strengths. Exact for a fade of 1.
        const total = `(${before + after} / (${fade} + 1) + ${sides / 2})`;
        return `::slotted([data-frame-seq-onion][inert]), [part~=frame][data-frame-seq-onion][inert] {
            opacity: calc(var(--frame-seq-onion-opacity, min(${nearest}, ${sum} / ${total})) * ${strength}) !important;
        }`;
    };
    const strength = 'var(--frame-seq-onion-strength, 1)';
    const fade = 'max(0, var(--frame-seq-onion-fade, 1))';
    return `${getRule(1, strength)}
        @supports (opacity: pow(1, 1)) { ${getRule(fade, `pow(${strength}, ${fade})`)} }`;
}

/**
 * Styles for the groups that blend and tint each side's overlays. A group covers the current
 * frame, and its overlays fill it. The element isn't isolated, so that the paper also vanishes
 * where the current frame is transparent, and nothing has a z-index that could escape it.
 * @param {OnionBackground} background
 * @returns {string}
 */
function getOnionGroupStyles(background)
{
    const { paper, blend, tint, tintBlend } = ONION_BACKGROUNDS[background];
    return `
    :host { isolation: auto; }
    .onion {
        position: absolute; inset: 0;
        mix-blend-mode: ${blend};
        background: ${paper};
        forced-color-adjust: none;
        pointer-events: none;
    }
    .onion::after {
        content: ''; position: absolute; inset: 0; z-index: 2;
        mix-blend-mode: ${tintBlend};
    }
    .onion.before::after { background-color: var(--frame-seq-onion-tint-before, ${tint}); }
    .onion.after::after { background-color: var(--frame-seq-onion-tint-after, ${tint}); }
    .onion ::slotted([data-frame-seq-onion][inert]), .onion [part~=frame][data-frame-seq-onion][inert] {
        inset: 0 !important;
        box-sizing: border-box !important;
        width: 100% !important; height: 100% !important;
        min-width: 0 !important; min-height: 0 !important;
        max-width: none !important; max-height: none !important;
        margin: 0 !important;
        mix-blend-mode: ${blend};
    }
    @supports (top: anchor(top)) {
        .onion {
            position-anchor: --frame-seq-current;
            inset: auto; top: anchor(top); left: anchor(left);
            width: anchor-size(width); height: anchor-size(height);
        }
    }
    @supports not (top: anchor(top)) {
        .onion { grid-area: 1 / 1 / 2 / 2; }
    }`;
}

// Fits frames to the element's own size, which page styles can override. Frame sizes are
// !important because resets such as img { max-width: 100%; height: auto } would break the fit.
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

// Stops a mistyped range from freezing the page.
const MAX_SRC_FRAMES = 10000;

// The lowest value of each attribute that goes with 'src'.
const SRC_NUMBERS = {
    'frame-end': 1,
    'frame-start': 1,
    'frame-step': 1,
    'sheet-columns': 1,
    'sheet-gap': 0,
    'sheet-margin': 0,
    'sheet-rows': 1,
    'video-end': 0,
    'video-fps': 0.01,
    'video-frames': 1,
    'video-start': 0
};

// Those that don't need to be whole numbers.
const SRC_DECIMALS = ['video-end', 'video-fps', 'video-start'];

/**
 * Split the shorthand for a sprite sheet, e.g. `walk.png[4x2]` or `walk.png[4x2, 5-8]`, or for
 * a number of video frames, e.g. `walk.mp4[8]`, from the end of a `src`.
 * @param {string} src
 * @returns {{ pattern: string, columns?: number, rows?: number, start?: number, end?: number, videoFrames?: number }}
 */
function parseSrc(src)
{
    const [, url, frames] = src.match(/^(.+)\[\s*(\d+)\s*\]\s*$/) ?? [];
    if(Number(frames))
    {
        return { pattern: url, videoFrames: Number(frames) };
    }
    const match = src.match(/^(.+)\[\s*(\d+)\s*x\s*(\d+)\s*(?:,\s*(\d+)\s*-\s*(\d+)\s*)?\]\s*$/i);
    if(!match)
    {
        return { pattern: src };
    }
    const [columns, rows, start, end] = match.slice(2).map(number => number && Number(number));
    return { pattern: match[1], columns, rows, start, end };
}

/**
 * Expand a pattern such as `walk[0001-0008].png` into one URL per frame.
 * Ranges may be zero-padded and may count down.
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
 * Choose every nth frame of a range, which may count down.
 * @param {number} total How many frames there are.
 * @param {number} start Starting at 1. Limited to the frames there are, as is the end.
 * @param {number} end
 * @param {number} step
 * @returns {number[]} Indices, starting at 0.
 */
function selectFrames(total, start, end, step)
{
    const [first, last] = [start, end].map(frame => Math.min(Math.max(1, frame), total));
    const distance = last - first;
    return Array.from({ length: Math.floor(Math.abs(distance) / step) + 1 }, (_, i) =>
        first - 1 + i * step * (distance < 0 ? -1 : 1));
}

/**
 * How a sprite sheet is divided. Sizes are in image pixels.
 * @typedef {{ columns: number, rows: number, gap: number, margin: number }} SheetGrid
 */

/**
 * The canvases that show a cell of a sprite sheet, with where to find it.
 * @type {WeakMap<Element, { sheet: HTMLImageElement, grid: SheetGrid, index: number }>}
 */
const sheetCells = new WeakMap();

/**
 * The size of a sheet's cells, which aren't whole pixels if the grid doesn't fit.
 * @param {HTMLImageElement} sheet
 * @param {SheetGrid} grid
 * @returns {{ width: number, height: number }}
 */
function getCellSize(sheet, { columns, rows, gap, margin })
{
    return {
        width: (sheet.naturalWidth - margin * 2 - gap * (columns - 1)) / columns,
        height: (sheet.naturalHeight - margin * 2 - gap * (rows - 1)) / rows
    };
}

/**
 * Draw a canvas's cell, unless it is already drawn or its sheet hasn't loaded.
 * @param {HTMLCanvasElement} canvas
 */
function drawCell(canvas)
{
    const { sheet, grid, index } = sheetCells.get(canvas);
    if(canvas.width || !sheet.complete || !sheet.naturalWidth)
    {
        return;
    }
    const size = getCellSize(sheet, grid);
    const width = Math.floor(size.width);
    const height = Math.floor(size.height);
    if(width < 1 || height < 1)
    {
        return;
    }
    const x = grid.margin + (index % grid.columns) * (width + grid.gap);
    const y = grid.margin + Math.floor(index / grid.columns) * (height + grid.gap);
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').drawImage(sheet, x, y, width, height, 0, 0, width, height);
}

/**
 * Empty a canvas and free its memory.
 * @param {HTMLCanvasElement} canvas
 */
function clearCell(canvas)
{
    if(canvas.width)
    {
        canvas.width = canvas.height = 0;
    }
}

/**
 * Which frames to take from a video, with times in seconds. Has either `frames` or `fps`.
 * @typedef {{ frames: number | null, fps: number | null, start: number, end: number | null }} VideoSettings
 */

// The most pixels each element keeps from a video, about 256 MB.
const MAX_VIDEO_PIXELS = 64 * 1024 * 1024;
// Browsers disagree on which frame shows at the exact time that one replaces another.
const VIDEO_TIME_OFFSET = 0.001;
const VIDEO_DATA_MS = 1500;
// How long a seek can go without any progress. Doubles with each attempt.
const VIDEO_STALL_MS = 3000;
const MAX_VIDEO_ATTEMPTS = 4;
// How long after a seek to wait for its picture. The browser doesn't announce one it is already showing.
const VIDEO_PICTURE_MS = 100;

/**
 * Work out how many frames to take from a video, and when. Each is from the middle of its interval.
 * @param {VideoSettings} settings If `end` is before `start`, the frames count down.
 * @param {number} [duration]
 * @returns {{ count: number, getTime: (index: number) => number }} The count is infinite if it
 *     depends on the duration and that isn't known.
 */
function getVideoTimes({ frames, fps, start, end }, duration = Infinity)
{
    let from = Math.min(start, duration);
    let to = Math.min(end ?? Infinity, duration);
    if(from === to)
    {
        [from, to] = [0, duration];
    }
    const length = Math.abs(to - from);
    const interval = frames ? length / frames : 1 / fps;
    return {
        count: frames ?? Math.max(1, Math.ceil(length * fps - 0.5)),
        getTime: index => from + Math.min((index + 0.5) * interval, length) * (to < from ? -1 : 1) + VIDEO_TIME_OFFSET
    };
}

/** Draws pictures from a video, one at a time. Never plays it. */
class VideoReader
{
    #url;
    // The whole file, if the server can't send parts of it.
    #blobUrl = null;
    #video = null;
    // Stops waiting when the video is closed.
    #controller = null;
    // The time of the last picture the browser announced.
    #pictureTime = 0;
    // Whether it has announced any but the first, and how many seeks have gone by without one.
    #hasMoved = false;
    #missed = 0;

    /** @param {string} url */
    constructor(url)
    {
        this.#url = url;
    }

    /**
     * Load the video, unless it is already open.
     * @returns {Promise<{ duration: number, width: number, height: number }>}
     */
    async open()
    {
        if(!this.#video)
        {
            await this.#load(this.#blobUrl ?? this.#url);
            if(!this.#isSeekable && !this.#blobUrl)
            {
                const { signal } = this.#controller;
                const response = await fetch(this.#url, { signal });
                const blob = await response.blob();
                signal.throwIfAborted();
                this.close();
                this.#blobUrl = URL.createObjectURL(blob);
                await this.#load(this.#blobUrl);
            }
            if(!this.#isSeekable)
            {
                throw new Error('The browser can\'t seek in it.');
            }
        }
        const { duration, videoWidth: width, videoHeight: height } = this.#video;
        return { duration, width, height };
    }

    /**
     * Draw the picture at a given time, setting the canvas to its size.
     * @param {HTMLCanvasElement} canvas
     * @param {number} time
     */
    async draw(canvas, time)
    {
        for(let attempt = 0; attempt < MAX_VIDEO_ATTEMPTS; attempt++)
        {
            await this.open();
            if(await this.#seek(time, VIDEO_STALL_MS * 2 ** attempt))
            {
                canvas.width = this.#video.videoWidth;
                canvas.height = this.#video.videoHeight;
                canvas.getContext('2d').drawImage(this.#video, 0, 0);
                return;
            }
            // Safari sometimes gets stuck. A new video element recovers.
            this.close();
        }
        throw new Error('Seeking took too long.');
    }

    /** Free the video. It opens again when needed. */
    close()
    {
        if(this.#video)
        {
            this.#controller.abort();
            this.#video.removeAttribute('src');
            this.#video.load();
            this.#video = null;
        }
    }

    /** Free everything, for good. */
    dispose()
    {
        this.close();
        if(this.#blobUrl)
        {
            URL.revokeObjectURL(this.#blobUrl);
        }
    }

    /** Without byte ranges from the server, seeking may do nothing, without an error. */
    get #isSeekable()
    {
        const { seekable, duration } = this.#video;
        return seekable.length > 0 && seekable.end(seekable.length - 1) >= duration * 0.95;
    }

    /** @param {string} url */
    async #load(url)
    {
        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.preload = 'auto';
        this.#video = video;
        this.#controller = new AbortController();
        this.#pictureTime = 0;
        video.src = url;
        await this.#waitFor('loadedmetadata');
        if(video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA)
        {
            // Seeking any sooner can get stuck in Safari. Carries on without, as iOS may hold back the data.
            await this.#waitFor('loadeddata', VIDEO_DATA_MS);
        }
        if(video.duration === Infinity)
        {
            // Recordings may not say how long they are. Seeking past the end finds out.
            video.currentTime = 1e7;
            await this.#waitFor('durationchange', VIDEO_STALL_MS);
            if(video.seeking)
            {
                await this.#waitFor('seeked', VIDEO_STALL_MS);
            }
        }
        if(!(video.duration > 0 && video.duration < Infinity) || !video.videoWidth || !video.videoHeight)
        {
            throw new Error('It has no pictures, or no end.');
        }
    }

    /**
     * Wait for a video event. Rejects if the video fails or is closed.
     * @param {string} type
     * @param {number} [limit] In milliseconds, starting again whenever more of the video arrives.
     * @returns {Promise<boolean>} False if it took too long.
     */
    #waitFor(type, limit = Infinity)
    {
        const video = this.#video;
        const { signal } = this.#controller;
        return new Promise((resolve, reject) => {
            const listeners = new AbortController();
            let timer;
            const finish = (settle, value) => {
                clearTimeout(timer);
                listeners.abort();
                settle(value);
            };
            const restart = () => {
                clearTimeout(timer);
                if(limit < Infinity)
                {
                    timer = setTimeout(finish, limit, resolve, false);
                }
            };
            const listen = (target, name, listener) => target.addEventListener(name, listener, { signal: listeners.signal });
            listen(video, type, () => finish(resolve, true));
            listen(video, 'progress', restart);
            listen(video, 'error', () => finish(reject, new Error(video.error?.message || 'It could not be loaded or decoded.')));
            listen(signal, 'abort', () => finish(reject, signal.reason));
            restart();
        });
    }

    /**
     * Seek, and wait for the new picture. Safari may finish seeking while it still has the old one.
     * @param {number} time
     * @param {number} limit
     * @returns {Promise<boolean>} False if it got stuck.
     */
    async #seek(time, limit)
    {
        const video = this.#video;
        const { signal } = this.#controller;
        let request;
        let onPicture;
        const picture = new Promise(resolve => { onPicture = resolve; });
        const listen = () => {
            request = video.requestVideoFrameCallback?.((now, { mediaTime }) => {
                // The announcement may be for an earlier seek.
                const isNew = mediaTime !== this.#pictureTime && mediaTime <= time && mediaTime > time - 0.25;
                this.#pictureTime = mediaTime;
                this.#hasMoved ||= mediaTime > 0;
                if(isNew)
                {
                    onPicture();
                }
                else
                {
                    listen();
                }
            });
        };
        listen();
        video.currentTime = time;
        const finished = await this.#waitFor('seeked', limit);
        if(finished)
        {
            await Promise.race([picture, new Promise(resolve => setTimeout(resolve, VIDEO_PICTURE_MS))]);
            this.#checkMoving();
        }
        if(request)
        {
            video.cancelVideoFrameCallback(request);
        }
        signal.throwIfAborted();
        return finished;
    }

    /** Firefox can't seek in a WebM without an index, but doesn't say so. */
    #checkMoving()
    {
        const canTell = this.#video?.requestVideoFrameCallback && !document.hidden;
        if(canTell && !this.#hasMoved && ++this.#missed === 3)
        {
            console.warn(`frame-seq: the video "${this.#url}" seems to be stuck on its first frame. If it is a recording, it may need converting to add an index.`);
        }
    }
}

/**
 * The frames of a video, each on its own canvas. They are drawn when they are asked for, and kept
 * until memory runs short.
 */
class VideoFrames
{
    /** @type {HTMLCanvasElement[]} Empty until it is known how many there are. */
    frames = [];
    /** How many can be kept at once. */
    capacity = Infinity;
    #url;
    #reader;
    /** @type {VideoSettings} */
    #settings;
    #select;
    #handlers;
    // When to take each frame from the video.
    #times = new Map();
    #drawn = new Set();
    // The frames asked for, most urgent first.
    #queue = [];
    #active = false;
    #running = false;
    #loaded = false;
    // Whether the video failed after some frames were drawn.
    #failed = false;
    #disposed = false;
    #preload = null;

    /**
     * @param {string} url
     * @param {VideoSettings} settings
     * @param {(total: number) => number[]} select Chooses which of the frames to use.
     * @param {object} handlers
     * @param {() => void} handlers.onLoad Called when the video has loaded, with any new `frames` in place.
     * @param {(error: Error) => void} handlers.onFail Called if there will be no frames.
     * @param {() => Iterable<Element>} handlers.getUpcoming The frames in the order they will be shown.
     */
    constructor(url, settings, select, handlers)
    {
        this.#url = url;
        this.#reader = new VideoReader(url);
        this.#settings = settings;
        this.#select = select;
        this.#handlers = handlers;
        this.#createFrames();
    }

    /** The speed that plays the frames at the video's own pace, or null if they are evenly spaced. */
    get fps()
    {
        return this.#settings.fps;
    }

    /** @param {Element} frame */
    isDrawn(frame)
    {
        return this.#drawn.has(frame);
    }

    /**
     * Whether there is no need to wait for a frame.
     * @param {Element} frame
     */
    isReady(frame)
    {
        return this.#failed || this.#drawn.has(frame);
    }

    /**
     * Replace the frames being asked for.
     * @param {HTMLCanvasElement[]} frames Most urgent first.
     */
    request(frames)
    {
        this.#queue = frames;
        this.#run();
    }

    /** Whether every frame is being asked for. */
    get preloading()
    {
        return this.#preload !== null;
    }

    /**
     * Wait for as many frames as can be kept.
     * @returns {Promise<void>} Also resolves if the video fails or is replaced.
     */
    async preload()
    {
        if(!this.#preload)
        {
            let finish;
            const finished = new Promise(resolve => { finish = resolve; });
            this.#preload = { finished, finish };
        }
        this.#checkPreload();
        await this.#preload?.finished;
    }

    /**
     * Load the video when needed, or free it. Keeps the frames.
     * @param {boolean} active
     */
    setActive(active)
    {
        this.#active = active;
        if(active)
        {
            this.#run();
        }
        else
        {
            this.#reader.close();
        }
    }

    dispose()
    {
        this.#disposed = true;
        this.#active = false;
        this.#reader.dispose();
        this.#checkPreload();
    }

    /** @param {number} [duration] */
    #createFrames(duration)
    {
        const { count, getTime } = getVideoTimes(this.#settings, duration);
        if(count === Infinity || (duration === undefined && count > MAX_SRC_FRAMES))
        {
            // The video may turn out to be shorter.
            return;
        }
        if(count > MAX_SRC_FRAMES)
        {
            throw new Error(`It has more than ${MAX_SRC_FRAMES} frames at this video-fps.`);
        }
        const chosen = this.#select(count);
        if(chosen.length !== this.frames.length)
        {
            this.frames = chosen.map(() => {
                const canvas = document.createElement('canvas');
                canvas.width = canvas.height = 0;
                return canvas;
            });
        }
        this.#times = new Map(this.frames.map((frame, i) => [frame, getTime(chosen[i])]));
    }

    /** Draw the frames asked for, one at a time. */
    async #run()
    {
        if(this.#running || !this.#active || this.#failed)
        {
            return;
        }
        this.#running = true;
        // Scripts can only set attributes one at a time.
        await null;
        try
        {
            while(this.#active && await this.#drawNext());
        }
        catch(error)
        {
            // Closing the video also ends up here.
            if(this.#active && error.name !== 'AbortError')
            {
                this.#fail(error);
            }
        }
        this.#running = false;
        if(this.#active && (!this.#loaded || this.#queue.some(frame => !this.#drawn.has(frame))))
        {
            // Asked for since.
            this.#run();
        }
    }

    /** @returns {Promise<boolean>} Whether there may be more to do. */
    async #drawNext()
    {
        if(!this.#loaded)
        {
            const { duration, width, height } = await this.#reader.open();
            if(!this.#active)
            {
                return false;
            }
            this.#loaded = true;
            this.capacity = Math.max(1, Math.floor(MAX_VIDEO_PIXELS / (width * height)));
            this.#createFrames(duration);
            this.#handlers.onLoad();
            return true;
        }
        const frame = this.#queue.find(frame => !this.#drawn.has(frame));
        if(!frame)
        {
            return false;
        }
        this.#makeRoom();
        await this.#reader.draw(frame, this.#times.get(frame));
        if(!this.#disposed)
        {
            this.#drawn.add(frame);
            this.#checkPreload();
            if(this.#drawn.size === this.frames.length)
            {
                this.#reader.close();
            }
        }
        return true;
    }

    /** Free the frames that won't be shown for longest, if there is no memory for another. */
    #makeRoom()
    {
        if(this.#drawn.size < this.capacity)
        {
            return;
        }
        const order = new Map([...this.#handlers.getUpcoming()].map((frame, i) => [frame, i]));
        const getOrder = frame => order.get(frame) ?? Infinity;
        const spare = [...this.#drawn]
            .filter(frame => !this.#queue.includes(frame))
            .sort((a, b) => getOrder(a) === getOrder(b) ? 0 : getOrder(b) - getOrder(a));
        for(const frame of spare.slice(0, this.#drawn.size - this.capacity + 1))
        {
            this.#drawn.delete(frame);
            clearCell(frame);
        }
    }

    #checkPreload()
    {
        const isLoaded = this.#loaded && this.#drawn.size >= Math.min(this.frames.length, this.capacity);
        if(this.#preload && (isLoaded || this.#failed || this.#disposed))
        {
            this.#preload.finish();
            this.#preload = null;
        }
    }

    /** @param {Error} error */
    #fail(error)
    {
        if(!this.#drawn.size)
        {
            this.#handlers.onFail(error);
            return;
        }
        this.#failed = true;
        this.#reader.dispose();
        this.#checkPreload();
        console.warn(`frame-seq: could not take any more frames from the video "${this.#url}". ${error.message}`);
    }
}

/**
 * The filename of a frame's first image, for sorting.
 * @param {Element} frame An image, an element containing one, or a cell of a sheet.
 * @returns {string} Empty if there is none.
 */
function getFrameFilename(frame)
{
    const src = getFrameImages(frame)[0]?.getAttribute('src')?.trim() ?? '';
    return /^(data|blob):/i.test(src) ? '' : src.split(/[?#]/)[0].split('/').pop();
}



/**
 * The images that must be ready before a frame can be shown.
 * @param {Element} frame
 * @returns {HTMLImageElement[]}
 */
function getFrameImages(frame)
{
    const cell = sheetCells.get(frame);
    if(cell)
    {
        return [cell.sheet];
    }
    return frame instanceof HTMLImageElement ? [frame] : [...frame.querySelectorAll('img')];
}

/** Images that have been decoded, or have failed to. */
const decodedImages = new WeakSet();

/**
 * Load and decode an image. Never rejects, even if the image is broken.
 * @param {HTMLImageElement} img
 * @returns {Promise<void>}
 */
async function decodeImage(img)
{
    if(img.loading === 'lazy')
    {
        // Hidden lazy images never load.
        img.loading = 'eager';
    }
    try
    {
        await img.decode();
    }
    catch
    {
        // Broken, or its source changed: isImageReady() handles both.
    }
    decodedImages.add(img);
}

/**
 * Whether an image can be shown without a delay. Broken images count as ready.
 * @param {HTMLImageElement} img
 * @returns {boolean}
 */
function isImageReady(img)
{
    // decode() is missing in e.g. jsdom.
    return !img.decode || (img.complete && decodedImages.has(img));
}



/**
 * Flipbook-style playback of its child elements, one per frame, or of a numbered
 * image sequence, sprite sheet or video given by the `src` attribute.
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
    static observedAttributes = ['autoplay', 'buffer', 'data-sorting', 'firstframe', 'fit', 'fps', 'height', 'loop', 'onion-after', 'onion-background', 'onion-before', 'onion-loop', 'pingpong', 'preload', 'reverse', 'src', 'width', ...Object.keys(SRC_NUMBERS)];

    #slot;
    // Containers for blended overlays, each with a slot for nested frames.
    #onionGroups = { before: null, after: null };
    // The frames in them.
    #groupedFrames = new Set();
    // The nested frames at the last slot change, or null before the first.
    #slottedFrames = null;
    #boxStyles = new CSSStyleSheet();
    // Maximum overlays on each side of the current frame, and the background they blend with.
    #onionReach = { before: 0, after: 0, background: null };
    // Overlay frames, and whether each was already inert.
    #onionFrames = new Map();
    // The current frame, while overlays are attached to it.
    #onionAnchor = null;
    #currentFrame = 1;
    /** @type {PlaybackState} */
    #state = 'stopped';
    // Whether a pingpong trip is on its way back.
    #returning = false;
    #playbackRequest = null;
    #lastFrameTime = 0;
    #elapsed = 0;
    #renderRequest = null;
    #initialised = false;
    // False once playback has been controlled, as with <video>.
    #canAutoplay = true;
    // Whether the playhead is at the start, wherever 'reverse' or the frames put it.
    #atStart = true;
    #loaded = false;
    #preloading = null;
    #buffering = false;
    // Upcoming images already sent for decoding.
    #bufferedImages = new Set();
    // Cached filename sort, and the entries it was made from.
    #sortedFrames = [];
    #sortedFrom = [];
    // Images or canvases created from 'src', or null to use the child elements.
    #srcFrames = null;
    // The settings they were made from, or null without a 'src'.
    #srcKey = null;
    // The sprite sheets in use, by URL.
    #sheets = new Map();
    /** @type {VideoFrames | null} The frames of the video in use. */
    #video = null;
    // The video frame that was last current.
    #lastVideoFrame = null;



    constructor()
    {
        super();

        // Children and attributes may not exist yet.
        const shadow = this.attachShadow({ mode: 'open' });
        this.#slot = document.createElement('slot');
        shadow.addEventListener('slotchange', () => this.#onSlotChange());
        shadow.append(this.#slot);
        for(const side of Object.keys(this.#onionGroups))
        {
            const group = document.createElement('div');
            group.className = `onion ${side}`;
            group.hidden = true;
            const slot = document.createElement('slot');
            slot.name = `frame-seq-onion-${side}`;
            group.append(slot);
            shadow.append(group);
            this.#onionGroups[side] = group;
        }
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
        return (this.#srcFrames ?? this.#getSlottedFrames()).length;
    }

    /**
     * Playback speed in frames per second. If missing or invalid, defaults to `videoFps` if
     * that is in use, or otherwise 15.
     * @type {number}
     */
    get fps()
    {
        const fps = Number(this.getAttribute('fps'));
        return Number.isFinite(fps) && fps > 0 ? fps : this.#video?.fps ?? DEFAULT_FPS;
    }

    set fps(value)
    {
        this.setAttribute('fps', value);
    }

    /**
     * The number of upcoming frames to decode during playback, or 0 for no buffering.
     * Defaults to 10 if missing or invalid.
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
     * The pattern for a numbered image sequence, e.g. `walk[0001-0008].png`, or the URL of a
     * sprite sheet, with its grid in `sheetColumns` and `sheetRows` or as in `walk.png[4x2]`, or
     * the URL of a video, with `videoFps`, or `videoFrames` or as in `walk.mp4[8]`.
     * While it is valid, its frames are used instead of the child elements.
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

    /**
     * The number of columns in a sprite sheet. Setting this or `sheetRows` makes `src` a sheet.
     * @type {number}
     */
    get sheetColumns()
    {
        return this.#getSrcSettings().columns;
    }

    set sheetColumns(value)
    {
        this.setAttribute('sheet-columns', value);
    }

    /**
     * The number of rows in a sprite sheet.
     * @type {number}
     */
    get sheetRows()
    {
        return this.#getSrcSettings().rows;
    }

    set sheetRows(value)
    {
        this.setAttribute('sheet-rows', value);
    }

    /**
     * The space between the cells of a sprite sheet, in image pixels.
     * @type {number}
     */
    get sheetGap()
    {
        return this.#getSrcSettings().gap;
    }

    set sheetGap(value)
    {
        this.setAttribute('sheet-gap', value);
    }

    /**
     * The space around the edge of a sprite sheet, in image pixels.
     * @type {number}
     */
    get sheetMargin()
    {
        return this.#getSrcSettings().margin;
    }

    set sheetMargin(value)
    {
        this.setAttribute('sheet-margin', value);
    }

    /**
     * How many frames to take from each second of a video, or null. Setting this or `videoFrames`
     * makes `src` a video. Has no effect with `videoFrames`.
     * @type {number | null}
     */
    get videoFps()
    {
        return this.#getSrcSettings().videoFps;
    }

    set videoFps(value)
    {
        this.#setOptional('video-fps', value);
    }

    /**
     * How many evenly spaced frames to take from a video, or null.
     * @type {number | null}
     */
    get videoFrames()
    {
        return this.#getSrcSettings().videoFrames;
    }

    set videoFrames(value)
    {
        this.#setOptional('video-frames', value);
    }

    /**
     * Where to start taking frames from a video, in seconds.
     * @type {number}
     */
    get videoStart()
    {
        return this.#getSrcSettings().videoStart;
    }

    set videoStart(value)
    {
        this.setAttribute('video-start', value);
    }

    /**
     * Where to stop taking frames from a video, in seconds, or null for its end. If it is before
     * `videoStart`, the frames count down.
     * @type {number | null}
     */
    get videoEnd()
    {
        return this.#getSrcSettings().videoEnd;
    }

    set videoEnd(value)
    {
        this.#setOptional('video-end', value);
    }

    /**
     * The first frame of `src` to use, starting at 1. Frames are then renumbered from 1.
     * @type {number}
     */
    get frameStart()
    {
        return this.#getSrcSettings().start;
    }

    set frameStart(value)
    {
        this.setAttribute('frame-start', value);
    }

    /**
     * The last frame of `src` to use, or null for all of them. If it is before `frameStart`,
     * the frames count down.
     * @type {number | null}
     */
    get frameEnd()
    {
        return this.#getSrcSettings().end;
    }

    set frameEnd(value)
    {
        this.#setOptional('frame-end', value);
    }

    /**
     * Use every nth frame of `src`.
     * @type {number}
     */
    get frameStep()
    {
        return this.#getSrcSettings().step;
    }

    set frameStep(value)
    {
        this.setAttribute('frame-step', value);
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
     * How many preceding frames to show as faded overlays. A bare or invalid attribute means one.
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
     * How many following frames to show as faded overlays. A bare or invalid attribute means one.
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

    /**
     * Whether overlays carry on past either end from the other, while 'loop' is set. Has no
     * effect with 'pingpong', as playback then turns around instead of jumping between the ends.
     * @type {boolean}
     */
    get onionLoop()
    {
        return this.hasAttribute('onion-loop');
    }

    set onionLoop(value)
    {
        this.toggleAttribute('onion-loop', Boolean(value));
    }

    /**
     * What the frames are drawn on, so that overlays can be blended and tinted: 'light' for dark
     * lines on a light or transparent background, or 'dark' for the opposite. Null if missing or
     * invalid, for plain overlays.
     * @type {OnionBackground | null}
     */
    get onionBackground()
    {
        const background = this.getAttribute('onion-background')?.trim().toLowerCase();
        return Object.hasOwn(ONION_BACKGROUNDS, background) ? background : null;
    }

    set onionBackground(value)
    {
        this.#setOptional('onion-background', value);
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
     * Whether to play to the end and back, once or continuously if 'loop' is set.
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
     * Play from the current frame, or start again if playback is at its end.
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
            // The start isn't known until there are frames.
            this.#atStart &&= this.#isAwaitingFrames;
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
     * Go to a specific frame and play. Unlike play(), doesn't start again from the end.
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
        this.#video?.setActive(true);
        if(this.#initialised)
        {
            // Re-inserted, e.g. moved in the DOM.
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
        // Render now, or every frame would show until the next animation frame.
        this.#render();
    }

    disconnectedCallback()
    {
        this.#stopPlayback();
        this.#cancelRender();
        this.#clearOnionFrames();
        this.#groupOnionFrames();
        queueMicrotask(() => {
            // Not if it has only moved in the DOM.
            if(!this.isConnected)
            {
                this.#video?.setActive(false);
            }
        });
    }

    attributeChangedCallback(name, oldValue, newValue)
    {
        if(name === 'fps')
        {
            if(newValue !== null && !(Number(newValue) > 0))
            {
                console.warn(`frame-seq: invalid fps "${newValue}". Using ${this.fps}.`);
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
        else if(name === 'onion-background')
        {
            if(newValue !== null && !this.onionBackground)
            {
                console.warn(`frame-seq: unknown onion-background "${newValue}". Use "light" or "dark".`);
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
        else if(name === 'src')
        {
            this.#applySrc();
        }
        else if(Object.hasOwn(SRC_NUMBERS, name))
        {
            if(newValue !== null && this.#getSrcNumber(name) === null)
            {
                console.warn(`frame-seq: invalid ${name} "${newValue}". Use a ${SRC_DECIMALS.includes(name) ? '' : 'whole '}number, at least ${SRC_NUMBERS[name]}.`);
            }
            this.#applySrc();
        }

        if(this.isConnected && (name === 'onion-loop' || (this.onionLoop && (name === 'loop' || name === 'pingpong'))))
        {
            this.#requestRender();
        }
        // 'preload' and 'autoplay' are applied on connection; the rest are read on demand.
        this.#emitStateChanged();
    }



    // INTERNALS

    /**
     * Set an attribute, or remove it if the value is null.
     * @param {string} name
     * @param {*} value
     */
    #setOptional(name, value)
    {
        if(value === null)
        {
            this.removeAttribute(name);
        }
        else
        {
            this.setAttribute(name, value);
        }
    }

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
        return this.#srcFrames ? [...this.#srcFrames] : this.#getSlottedFrames();
    }

    /**
     * The nested frames in page order, including any moved to the slots of the onion groups.
     * @returns {Element[]}
     */
    #getSlottedFrames()
    {
        // Children the page has given another slot aren't assigned to one here.
        return [...this.children].filter(child => child.assignedSlot);
    }

    /** @type {FrameSorting} */
    get #sorting()
    {
        const sorting = this.getAttribute('data-sorting')?.toLowerCase();
        return SORTINGS.includes(sorting) ? sorting : 'default';
    }

    /**
     * Sort frames by image filename. Frames without one go last.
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
     * Update the element's styles. Without a size or 'fit', frames keep their own sizes.
     * A size in pixels also sets the aspect ratio, so a page can use `height: auto`.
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
        const { before, after, background } = this.#onionReach;
        const onion = before || after
            ? ONION_STYLES + getOnionFadeStyles(before, after, background) + (background ? getOnionGroupStyles(background) : '')
            : '';
        this.#boxStyles.replaceSync(onion + box);
    }

    /**
     * @param {string} name A key of SRC_NUMBERS.
     * @returns {number | null} Null if missing or invalid.
     */
    #getSrcNumber(name)
    {
        const value = this.getAttribute(name)?.trim() ?? '';
        const format = SRC_DECIMALS.includes(name) ? /^(\d+\.?\d*|\.\d+)$/ : /^\d+$/;
        return format.test(value) && Number(value) >= SRC_NUMBERS[name] ? Number(value) : null;
    }

    /** What 'src' and the attributes that go with it describe. Attributes override the shorthand. */
    #getSrcSettings()
    {
        const shorthand = parseSrc(this.src ?? '');
        const columns = this.#getSrcNumber('sheet-columns') ?? shorthand.columns;
        const rows = this.#getSrcNumber('sheet-rows') ?? shorthand.rows;
        const videoFps = this.#getSrcNumber('video-fps');
        const videoFrames = this.#getSrcNumber('video-frames') ?? (videoFps ? null : shorthand.videoFrames ?? null);
        return {
            pattern: shorthand.pattern,
            isSheet: (columns ?? rows) !== undefined,
            videoFps,
            videoFrames,
            videoStart: this.#getSrcNumber('video-start') ?? 0,
            videoEnd: this.#getSrcNumber('video-end'),
            columns: columns ?? 1,
            rows: rows ?? 1,
            gap: this.#getSrcNumber('sheet-gap') ?? 0,
            margin: this.#getSrcNumber('sheet-margin') ?? 0,
            start: this.#getSrcNumber('frame-start') ?? shorthand.start ?? 1,
            end: this.#getSrcNumber('frame-end') ?? shorthand.end ?? null,
            step: this.#getSrcNumber('frame-step') ?? 1
        };
    }

    /** Replace the generated frames if 'src', or an attribute that goes with it, has changed. */
    #applySrc()
    {
        const settings = this.#getSrcSettings();
        const key = this.src ? JSON.stringify(settings) : null;
        if(key === this.#srcKey)
        {
            return;
        }
        this.#srcKey = key;

        const oldSheets = this.#sheets;
        this.#sheets = new Map();
        this.#video?.dispose();
        this.#video = null;
        this.#setSrcFrames(key && this.#createSrcFrames(settings, oldSheets));
        if(this.isConnected)
        {
            this.#video?.setActive(true);
        }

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

    /** @param {(HTMLImageElement | HTMLCanvasElement)[] | null} frames Null to use the child elements. */
    #setSrcFrames(frames)
    {
        this.#srcFrames?.forEach(frame => frame.remove());
        this.#srcFrames = frames;
        this.#lastVideoFrame = null;
        frames?.forEach(frame => {
            frame.part = 'frame';
            frame.style.display = 'none';
        });
        this.#slot.style.display = frames ? 'none' : '';
        // Below the overlays, even if the page positions its frames.
        this.#slot.after(...frames ?? []);
    }

    /**
     * @param {object} settings From #getSrcSettings().
     * @param {Map<string, HTMLImageElement>} oldSheets Reused if only the grid has changed.
     * @returns {(HTMLImageElement | HTMLCanvasElement)[] | null} Null if they aren't usable.
     */
    #createSrcFrames({ pattern, isSheet, videoFps, videoFrames, videoStart, videoEnd, start, end, step, ...grid }, oldSheets)
    {
        const hasRange = /\[\d+-\d+\]/.test(pattern);
        if(videoFps || videoFrames)
        {
            if(!isSheet && !hasRange && (videoFrames ?? 1) <= MAX_SRC_FRAMES)
            {
                return this.#createVideoFrames(pattern, { videoFps, videoFrames, videoStart, videoEnd, start, end, step });
            }
            if(isSheet)
            {
                this.#warnAboutSrc(`src "${this.src}" can't be both a sprite sheet and a video. Using it as a sheet.`);
            }
        }
        const urls = isSheet && !hasRange ? [pattern] : expandSrc(pattern);
        const cells = isSheet ? grid.columns * grid.rows : 1;
        const total = (urls?.length ?? 0) * cells;
        const isVideo = !isSheet && (videoFps || videoFrames); // But not a usable one.
        if(!total || total > MAX_SRC_FRAMES || isVideo)
        {
            this.#warnAboutSrc(`src "${this.src}" needs one number range, e.g. "walk[0001-0008].png", the grid of a sprite sheet, e.g. sheet-columns="4" sheet-rows="2", or the frames to take from one video, e.g. video-fps="12", with up to ${MAX_SRC_FRAMES} frames. Using child elements.`);
            return null;
        }
        this.#checkFrameRange(total, start, end);

        return selectFrames(total, start, end ?? total, step).map(i => {
            const url = urls[Math.floor(i / cells)];
            if(!isSheet)
            {
                const img = document.createElement('img');
                img.alt = '';
                img.src = url;
                return img;
            }
            if(!this.#sheets.has(url))
            {
                let sheet = oldSheets.get(url);
                const isBroken = sheet?.complete && !sheet.naturalWidth;
                if(!sheet || isBroken)
                {
                    sheet = new Image();
                    sheet.src = url;
                }
                this.#sheets.set(url, sheet);
                this.#watchSheet(url, sheet, grid);
            }
            const canvas = document.createElement('canvas');
            canvas.width = canvas.height = 0;
            sheetCells.set(canvas, { sheet: this.#sheets.get(url), grid, index: i % cells });
            return canvas;
        });
    }

    /** Warn if 'frame-start' or 'frame-end' is beyond the frames there are. */
    #checkFrameRange(total, start, end)
    {
        if([start, end ?? total].some(frame => frame < 1 || frame > total))
        {
            this.#warnAboutSrc(`the first or last frame to use is out of range, as src "${this.src}" has ${total} frames. Closest value used.`);
        }
    }

    /**
     * Prepare to take frames from a video.
     * @param {string} url
     * @param {object} settings From #getSrcSettings().
     * @returns {HTMLCanvasElement[]} Empty if their number depends on the video.
     */
    #createVideoFrames(url, { videoFps, videoFrames, videoStart, videoEnd, start, end, step })
    {
        if(videoFps && videoFrames)
        {
            this.#warnAboutSrc('video-fps has no effect with video-frames.');
        }
        const settings = {
            frames: videoFrames,
            fps: videoFrames ? null : videoFps,
            start: videoStart,
            end: videoEnd
        };
        let total = 0;
        const select = count => {
            if(count !== total)
            {
                total = count;
                this.#checkFrameRange(count, start, end);
            }
            return selectFrames(count, start, end ?? count, step);
        };
        const video = new VideoFrames(url, settings, select, {
            onLoad: () => this.#onVideoLoad(),
            onFail: error => this.#onVideoFail(url, error),
            getUpcoming: () => this.#getUpcomingFrames()
        });
        this.#video = video;
        return video.frames;
    }

    /** Use the frames of a video that has loaded, if they weren't known already. */
    #onVideoLoad()
    {
        if(this.#srcFrames === this.#video.frames)
        {
            this.#requestVideoFrames();
            return;
        }
        this.#setSrcFrames(this.#video.frames);
        if(this.#atStart)
        {
            this.#seek(this.#startFrame);
            this.#atStart = !this.playing;
        }
        this.#onFramesChanged();
        this.#emitStateChanged();
    }

    /**
     * Use the child elements instead of a video.
     * @param {string} url
     * @param {Error} error
     */
    #onVideoFail(url, error)
    {
        console.warn(`frame-seq: could not take frames from the video "${url}". Using child elements. ${error.message}`);
        this.#video.dispose();
        this.#video = null;
        this.#setSrcFrames(null);
        this.#onFramesChanged();
        this.#emitStateChanged();
    }

    /** Whether the number of frames isn't known yet. */
    get #isAwaitingFrames()
    {
        return this.#video !== null && !this.#video.frames.length;
    }

    /**
     * The video frames that are showing, starting with the current one.
     * @returns {HTMLCanvasElement[]}
     */
    #getVisibleFrames()
    {
        const getDistance = frame => Math.abs(frame.getAttribute('data-frame-seq-onion'));
        const overlays = [...this.#onionFrames.keys()].sort((a, b) => getDistance(a) - getDistance(b));
        return [this.#frames[this.#currentFrame - 1], ...overlays];
    }

    /** Ask for the video frames that are showing, will be soon, or are being preloaded. */
    #requestVideoFrames()
    {
        if(!this.#video || this.#isAwaitingFrames)
        {
            return;
        }
        const visible = this.#getVisibleFrames();
        const frames = new Set(visible);
        if(this.#video.preloading)
        {
            [...this.#getUpcomingFrames(), ...this.#frames].forEach(frame => frames.add(frame));
        }
        else if(this.#playbackRequest !== null)
        {
            // Even without waiting for them, they are better taken early.
            this.#getUpcomingFrames(this.buffer || DEFAULT_BUFFER).forEach(frame => frames.add(frame));
        }
        this.#video.request([...frames].slice(0, Math.max(visible.length + 1, this.#video.capacity)));
    }

    /**
     * Keep showing the last picture until the current video frame has been drawn.
     * @param {HTMLCanvasElement} frame
     */
    #holdVideoPicture(frame)
    {
        const last = this.#lastVideoFrame;
        this.#lastVideoFrame = frame;
        if(!last || last === frame)
        {
            return;
        }
        if(last.width && !this.#video.isDrawn(frame))
        {
            frame.width = last.width;
            frame.height = last.height;
            frame.getContext('2d').drawImage(last, 0, 0);
        }
        if(!this.#video.isDrawn(last))
        {
            clearCell(last);
        }
    }

    /**
     * Log a warning, unless 'src' or an attribute that goes with it changes first. Scripts can
     * only set them one at a time.
     * @param {string} message
     */
    async #warnAboutSrc(message)
    {
        const key = this.#srcKey;
        await null;
        if(key === this.#srcKey)
        {
            console.warn(`frame-seq: ${message}`);
        }
    }

    /**
     * Show a sheet's frames once it has loaded, and warn if anything is wrong with it.
     * @param {string} url
     * @param {HTMLImageElement} sheet
     * @param {SheetGrid} grid
     */
    async #watchSheet(url, sheet, grid)
    {
        const key = this.#srcKey;
        if(!sheet.complete)
        {
            await new Promise(resolve => {
                sheet.addEventListener('load', resolve, { once: true });
                sheet.addEventListener('error', resolve, { once: true });
            });
        }
        await decodeImage(sheet);
        if(key !== this.#srcKey)
        {
            return;
        }
        if(!sheet.naturalWidth)
        {
            console.warn(`frame-seq: could not load the sprite sheet "${url}".`);
            return;
        }
        const { width, height } = getCellSize(sheet, grid);
        if(width < 1 || height < 1 || !Number.isInteger(width) || !Number.isInteger(height))
        {
            console.warn(`frame-seq: the ${sheet.naturalWidth} by ${sheet.naturalHeight} sprite sheet "${url}" doesn't divide evenly into ${grid.columns} columns and ${grid.rows} rows with a gap of ${grid.gap} and a margin of ${grid.margin}.`);
        }
        this.#drawCells();
    }

    /** Draw the frames that are showing, and free the memory of the others. */
    #drawCells()
    {
        if(!this.#sheets.size)
        {
            return;
        }
        for(const frame of this.#srcFrames)
        {
            if(frame.style.display === 'none')
            {
                clearCell(frame);
            }
            else
            {
                drawCell(frame);
            }
        }
    }

    /** Ignores changes made by moving overlays between slots. */
    #onSlotChange()
    {
        const frames = this.#getSlottedFrames();
        if(frames.length !== this.#slottedFrames?.length || frames.some((frame, i) => frame !== this.#slottedFrames[i]))
        {
            this.#slottedFrames = frames;
            this.#onFramesChanged();
        }
    }

    #onFramesChanged()
    {
        this.#seek(this.#currentFrame);
        this.#render();
    }

    /**
     * Decode every image, resolving once all have finished or failed.
     * @returns {Promise<void>}
     */
    #preloadFrames()
    {
        this.#preloading ??= (async () => {
            let srcFrames;
            do
            {
                srcFrames = this.#srcFrames;
                if(this.#video)
                {
                    const preload = this.#video.preload();
                    this.#requestVideoFrames();
                    await preload;
                }
                else
                {
                    await Promise.all([...new Set(this.#frames.flatMap(getFrameImages))].map(decodeImage));
                }
            }
            while(srcFrames !== this.#srcFrames); // 'src' changed meanwhile.
            this.#loaded = true;
            this.dispatchEvent(new Event('loaded'));
        })();
        return this.#preloading;
    }

    /**
     * The upcoming frames, in playback order.
     * @param {number} [count] How many frames to look ahead.
     * @returns {Element[]}
     */
    #getUpcomingFrames(count = Infinity)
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
        return [...upcoming];
    }

    /**
     * The images of the upcoming frames, in playback order.
     * @param {number} count How many frames to look ahead.
     * @returns {HTMLImageElement[]}
     */
    #getUpcomingImages(count)
    {
        return this.#getUpcomingFrames(count).flatMap(getFrameImages);
    }

    /** Start decoding any upcoming images that are not already in the buffer. */
    #fillBuffer()
    {
        if(this.#video)
        {
            this.#requestVideoFrames();
            return;
        }
        const images = new Set(this.#getUpcomingImages(this.buffer));
        for(const img of images)
        {
            // Decoded on each approach, as browsers may discard decoded images.
            if(!this.#bufferedImages.has(img))
            {
                decodeImage(img);
            }
        }
        this.#bufferedImages = images;
    }

    /**
     * Whether playback must wait. Waiting starts when the next frame isn't ready, and
     * lasts until the whole buffer is, to avoid stuttering.
     * @returns {boolean}
     */
    #needsToWait()
    {
        if(this.#isAwaitingFrames)
        {
            return true;
        }
        this.#fillBuffer();
        const count = this.#buffering ? this.buffer : Math.min(1, this.buffer);
        if(this.#video && count)
        {
            // Only as many as can be kept.
            const visible = this.#getVisibleFrames();
            const upcoming = this.#getUpcomingFrames(Math.min(count, Math.max(1, this.#video.capacity - visible.length)));
            return ![visible[0], ...upcoming].every(frame => this.#video.isReady(frame));
        }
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
     * Playback loop. Steps by elapsed time, to keep to the fps at any refresh rate.
     * @param {DOMHighResTimeStamp} now
     */
    #onAnimationFrame = now => {
        // Queued before stepping, so that listeners can cancel or replace this request
        // instead of adding a second loop.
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
                if(!this.#buffering && this.#video)
                {
                    // The current frame may only just have been drawn.
                    this.#elapsed = 0;
                }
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
            // Don't wait for the next animation frame.
            this.#render();
            if(this.#playbackRequest !== null)
            {
                this.#fillBuffer();
            }
        }
    };

    /**
     * Where playback goes after a given position.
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

        // A looping pingpong trip ends as soon as it is back at its start.
        if(returning && this.loop && next === this.#startFrame)
        {
            returning = false;
            looped = true;
        }
        return { frame: next, returning, looped };
    }

    /** Advance one step in the playback direction. */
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

    /** Render once in the next animation frame, however many changes there are. */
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
     * @param {number} strength Up to 1.
     */
    #addOnionFrame(frame, offset, strength)
    {
        this.#onionFrames.set(frame, frame.hasAttribute('inert'));
        frame.setAttribute('data-frame-seq-onion', offset);
        frame.style.setProperty('--frame-seq-onion-strength', strength);
        frame.toggleAttribute('inert', true);
        if(this.#srcFrames)
        {
            // Pages can only style these frames through their parts.
            frame.part.add(offset < 0 ? 'onion-before' : 'onion-after');
        }
    }

    #clearOnionFrames()
    {
        for(const [frame, inert] of this.#onionFrames)
        {
            frame.removeAttribute('data-frame-seq-onion');
            frame.style.removeProperty('--frame-seq-onion-strength');
            frame.toggleAttribute('inert', inert);
            // Leave the page's own parts alone.
            if(frame.getRootNode() === this.shadowRoot)
            {
                frame.part.remove('onion-before', 'onion-after');
            }
        }
        this.#onionFrames.clear();
        this.#onionAnchor?.removeAttribute('data-frame-seq-onion-anchor');
        this.#onionAnchor = null;
    }

    /**
     * Put blended overlays in the group for their side, and return any other frames from them.
     * Only moves the frames that need it.
     * @param {Map<Element, 'before' | 'after'>} [sides] The side each overlay is on.
     */
    #groupOnionFrames(sides = new Map())
    {
        for(const frame of this.#groupedFrames)
        {
            if(sides.has(frame))
            {
                continue;
            }
            this.#groupedFrames.delete(frame);
            if(frame.slot.startsWith('frame-seq-onion-'))
            {
                frame.removeAttribute('slot');
            }
            else if(this.#srcFrames?.includes(frame))
            {
                this.#slot.after(frame);
            }
        }
        for(const [frame, side] of sides)
        {
            const group = this.#onionGroups[side];
            const slot = group.querySelector('slot');
            this.#groupedFrames.add(frame);
            if(this.#srcFrames)
            {
                if(frame.parentNode !== group)
                {
                    group.append(frame);
                }
            }
            else if(frame.slot !== slot.name)
            {
                frame.slot = slot.name;
            }
        }
        const used = new Set(sides.values());
        for(const [side, group] of Object.entries(this.#onionGroups))
        {
            group.hidden = !used.has(side);
        }
    }

    #render()
    {
        this.#cancelRender();

        const frames = this.#frames;
        if(frames.length)
        {
            this.dispatchEvent(new Event('enterFrame'));
        }

        this.#clearOnionFrames();
        // Ignores how near the current frame is to an end, or the opacity would vary during playback.
        const most = this.isConnected ? Math.max(0, frames.length - 1) : 0;
        const before = Math.min(this.onionBefore, most);
        const after = Math.min(this.onionAfter, most);
        const background = before || after ? this.onionBackground : null;
        if(before !== this.#onionReach.before || after !== this.#onionReach.after || background !== this.#onionReach.background)
        {
            this.#onionReach = { before, after, background };
            this.#applySize();
        }

        const total = frames.length;
        const wraps = this.onionLoop && this.loop && !this.pingpong;
        const current = this.#currentFrame - 1;
        if(before || after)
        {
            this.#onionAnchor = frames[current];
            this.#onionAnchor.toggleAttribute('data-frame-seq-onion-anchor', true);
        }
        const sides = new Map();
        frames.forEach((frame, i) => {
            let offset = i - current;
            if(wraps)
            {
                // A frame in reach from both sides goes on the nearer one, or before if equal.
                const ahead = (offset + total) % total;
                const behind = ahead - total;
                offset = ahead <= after && (ahead < -behind || behind < -before) ? ahead : behind;
            }
            const visible = offset >= -before && offset <= after;
            if(visible && offset !== 0)
            {
                const reach = offset < 0 ? before : after;
                this.#addOnionFrame(frame, offset, (reach + 1 - Math.abs(offset)) / reach);
                if(background)
                {
                    sides.set(frame, offset < 0 ? 'before' : 'after');
                }
            }
            frame.style.display = visible ? '' : 'none';
        });
        this.#drawCells();
        if(this.#video && total)
        {
            this.#holdVideoPicture(frames[current]);
            this.#requestVideoFrames();
        }
        this.#groupOnionFrames(sides);
    }
}



// Defined last, as connectedCallback can run synchronously here.
if(!customElements.get('frame-seq'))
{
    customElements.define('frame-seq', HTMLFrameSeqElement);
}
