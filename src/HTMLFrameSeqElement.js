/**
 * Event dispatched by `<frame-seq>` when its playback state changes, or when
 * playback loops or reaches its end.
 * @extends Event
 */
class PlaybackEvent extends Event
{
    static PLAY = 'play';
    static PAUSE = 'pause';
    static STOP = 'stop';
    static LOOP = 'loop';
    static ENDED = 'ended';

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
// A gap longer than this between animation frames (e.g. a backgrounded tab)
// resumes with a single step rather than jumping ahead to catch up.
const MAX_FRAME_GAP_MS = 250;

/** @typedef {'default' | 'frame' | 'reverse'} FrameSorting */

const SORTINGS = ['default', 'frame', 'reverse'];
// Compares digits within names by value, so frame2 comes before frame10.
const FILENAME_ORDER = new Intl.Collator('en', { numeric: true });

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
 * @fires PlaybackEvent#stateChanged
 * @fires Event#enterFrame
 * @fires Event#loaded
 */
class HTMLFrameSeqElement extends HTMLElement
{
    static observedAttributes = ['autoplay', 'data-sorting', 'firstframe', 'fps', 'height', 'loop', 'pingpong', 'preload', 'reverse', 'src', 'width'];

    #slot;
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
    #loaded = false;
    #preloading = null;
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

    get width()
    {
        return this.getAttribute('width');
    }

    set width(value)
    {
        this.setAttribute('width', value);
    }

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
     * Begin playback from the first frame, or the last frame if 'reverse' is set.
     */
    play()
    {
        this.#returning = false;
        this.#seek(this.#startFrame);
        this.#startPlayback();
        this.#setState('playing');
    }

    /**
     * Pause playback at the current frame.
     */
    pause()
    {
        this.#stopPlayback();
        this.#setState('paused');
    }

    /**
     * Resume playback from the current frame.
     */
    resume()
    {
        this.#startPlayback();
        this.#setState('playing');
    }

    /**
     * Stop playback and return to the first frame, or the last frame if 'reverse' is set.
     */
    stop()
    {
        this.#stopPlayback();
        this.#returning = false;
        this.#seek(this.#startFrame);
        this.#setState('stopped');
    }

    /**
     * Go to a specific frame and resume playback from there.
     * @param {number} frame
     */
    gotoAndPlay(frame)
    {
        this.currentFrame = frame;
        this.resume();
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
        this.#seek(this.#currentFrame + 1);
    }

    /**
     * Go back one frame.
     */
    prevFrame()
    {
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

        if(this.preload)
        {
            this.#preloadFrames().then(() => {
                if(this.isConnected)
                {
                    this.#start();
                }
            });
        }
        else
        {
            this.#start();
        }
        // Show a single frame straight away rather than every frame until the next animation frame.
        this.#render();
    }

    disconnectedCallback()
    {
        this.#stopPlayback();
        this.#cancelRender();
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
        else if(name === 'pingpong')
        {
            this.#returning = false;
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

    /** The direction of travel: 1 is forwards, -1 is backwards. */
    get #step()
    {
        return this.reverse !== this.#returning ? -1 : 1;
    }

    #start()
    {
        if(this.autoplay)
        {
            this.play();
        }
        else
        {
            this.stop();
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
                const images = this.#frames.flatMap(frame =>
                    frame instanceof HTMLImageElement ? [frame] : [...frame.querySelectorAll('img')]);
                await Promise.allSettled(images.map(img => img.decode()));
            }
            while(srcFrames !== this.#srcFrames); // 'src' changed meanwhile: load the new images too.
            this.#loaded = true;
            this.dispatchEvent(new Event('loaded'));
        })();
        return this.#preloading;
    }

    #startPlayback()
    {
        this.#stopPlayback();
        this.#lastFrameTime = performance.now();
        this.#elapsed = 0;
        this.#playbackRequest = requestAnimationFrame(this.#onAnimationFrame);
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
            this.#elapsed -= interval;
            this.#tick();
        }
        if(this.#currentFrame !== frameBefore)
        {
            // Render in this animation frame rather than queueing for the next.
            this.#render();
        }
    };

    /** Advance one step in the playback direction, handling the end of the sequence. */
    #tick()
    {
        const step = this.#step;
        const next = this.#currentFrame + step;
        let looped = false;

        if(next >= 1 && next <= this.totalFrames)
        {
            this.#seek(next);
        }
        else if(this.pingpong && this.totalFrames > 1 && (this.loop || !this.#returning))
        {
            // Turn around without showing the end frame twice.
            looped = this.#returning;
            this.#returning = !this.#returning;
            this.#seek(this.#currentFrame - step);
        }
        else if(this.loop)
        {
            this.#seek(step > 0 ? 1 : this.totalFrames);
            looped = this.totalFrames > 0;
        }
        else
        {
            this.#returning = false;
            this.pause();
            this.#emit(PlaybackEvent.ENDED);
            return;
        }

        // A looping pingpong trip is complete as soon as it is back at its start.
        if(this.#returning && this.loop && this.#currentFrame === this.#startFrame)
        {
            this.#returning = false;
            looped = true;
        }
        if(looped)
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

    #render()
    {
        this.#cancelRender();

        const frames = this.#frames;
        if(frames.length === 0)
        {
            return;
        }

        this.dispatchEvent(new Event('enterFrame'));

        const current = this.#currentFrame - 1;
        frames.forEach((frame, i) => {
            frame.style.display = i === current ? '' : 'none';
        });
    }
}



// Defined last: connectedCallback can run synchronously here and needs everything above.
if(!customElements.get('frame-seq'))
{
    customElements.define('frame-seq', HTMLFrameSeqElement);
}
