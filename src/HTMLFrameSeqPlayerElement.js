import './HTMLFrameSeqElement.js';



const STYLES = `
    :host {
        display: inline-flex;
        flex-direction: column;
        max-width: 100%;
    }
    :host([hidden]) { display: none; }
    ::slotted(frame-seq) { align-self: center; }

    [part=controls] {
        display: grid;
        gap: 4px;
        padding: 4px;
        font: 0.8125rem/1 system-ui, sans-serif;
        background: color-mix(in srgb, currentColor 10%, transparent);
    }
    .row {
        display: flex;
        align-items: center;
        gap: 2px;
    }
    [part=advanced] { flex-wrap: wrap; }
    /* Buttons that stay on the same line when the row wraps. */
    .group { display: flex; flex: none; gap: 2px; }
    [part=advanced][hidden] { display: none; }
    button {
        display: grid;
        place-items: center;
        flex: none;
        min-width: 32px;
        min-height: 32px;
        padding: 0;
        border: 0;
        border-radius: 4px;
        background: none;
        color: inherit;
        font: inherit;
        cursor: pointer;
    }
    button[aria-pressed=true] {
        background: color-mix(in srgb, currentColor 20%, transparent);
        box-shadow: inset 0 0 0 1px currentColor;
    }
    button.text { padding-inline: 8px; }
    button:disabled { opacity: 0.4; cursor: default; }
    @media (hover: hover) {
        button:not(:disabled):hover { background: color-mix(in srgb, currentColor 20%, transparent); }
    }
    @media (pointer: coarse) {
        button { min-width: 44px; min-height: 44px; }
    }
    :is(button, input):focus-visible { outline: 2px solid currentColor; outline-offset: 1px; }
    svg { width: 20px; height: 20px; fill: currentColor; }

    [part=scrubber] {
        flex: 1;
        width: 0;
        min-width: 48px;
        margin: 0 6px;
        accent-color: var(--frame-seq-accent, auto);
    }
    label { margin-inline-start: auto; padding-inline: 4px; }
    [part=fps] {
        box-sizing: border-box;
        width: 4.5em;
        min-height: 28px;
        margin-inline-end: 4px;
        font: inherit;
    }
    output {
        flex: none;
        padding-inline: 4px;
        font-variant-numeric: tabular-nums;
        text-align: end;
    }
    .buffering output { opacity: 0.5; }`;

// Drawn on a 24x24 grid.
const ICONS = {
    play: 'M7 4v16l13-8z',
    pause: 'M6 4h4v16H6zM14 4h4v16h-4z',
    stop: 'M5 5h14v14H5z',
    // The bar is behind the arrow to step, as in editing software, and in front of it to skip to an end.
    prev: 'M13 5v14l-9-7zM16 5h3v14h-3z',
    next: 'M11 5v14l9-7zM5 5h3v14H5z',
    first: 'M5 5h3v14H5zM20 5v14l-10-7z',
    last: 'M16 5h3v14h-3zM4 5v14l10-7z',
    loop: 'M7 7h10v3l4-4-4-4v3H5v6h2zM17 17H7v-3l-4 4 4 4v-3h12v-6h-2z',
};



/**
 * Adds player controls to the <frame-seq> nested directly inside it.
 *
 * The 'advanced' attribute adds a second row of controls, intended for animators.
 *
 * Only uses the public API of <frame-seq>, which keeps all the playback settings and state.
 */
class HTMLFrameSeqPlayerElement extends HTMLElement
{
    static observedAttributes = ['advanced'];

    /** The <frame-seq> being controlled, if there is one. */
    #seq = null;
    /** Removes the listeners on the current <frame-seq>. */
    #unbind = null;
    /** While the scrubber is dragged during playback: ends the hold. */
    #hold = null;

    #controls;
    #playButton;
    #scrubber;
    #counter;
    #advancedRow;
    #fpsInput;
    /** The frame rate last written to the input, so that updates don't overwrite typing. */
    #shownFps = null;
    /** Toggle buttons, by the <frame-seq> property they control. */
    #toggles = new Map();
    /** How many frames each onion skinning button shows when turned on: as many as were last shown. */
    #onionCounts = { onionBefore: 1, onionAfter: 1 };



    constructor()
    {
        super();

        const shadow = this.attachShadow({ mode: 'open' });
        const styles = new CSSStyleSheet();
        styles.replaceSync(STYLES);
        shadow.adoptedStyleSheets = [styles];

        const slot = document.createElement('slot');
        slot.addEventListener('slotchange', () => this.#bind());

        this.#controls = document.createElement('div');
        this.#controls.part = 'controls';
        this.#controls.setAttribute('role', 'group');
        this.#controls.setAttribute('aria-label', 'Animation controls');

        this.#playButton = this.#createButton('play', 'Play', () => this.#togglePlayback());
        const stopButton = this.#createButton('stop', 'Stop', () => this.#seq.stop());
        const prevButton = this.#createButton('prev', 'Previous frame', () => this.#step(-1));
        const nextButton = this.#createButton('next', 'Next frame', () => this.#step(1));
        const loopButton = this.#createButton('loop', 'Loop', () => this.#toggle('loop'));
        this.#toggles.set('loop', loopButton);

        this.#scrubber = document.createElement('input');
        this.#scrubber.type = 'range';
        this.#scrubber.min = '1';
        this.#scrubber.part = 'scrubber';
        this.#scrubber.setAttribute('aria-label', 'Frame');
        this.#scrubber.addEventListener('input', () => this.#scrub());
        this.#scrubber.addEventListener('change', () => this.#release());

        // aria-live is off so that playback isn't announced frame by frame.
        this.#counter = document.createElement('output');
        this.#counter.part = 'counter';
        this.#counter.setAttribute('aria-live', 'off');

        const row = document.createElement('div');
        row.className = 'row';
        row.append(this.#playButton, stopButton, prevButton, nextButton, this.#scrubber, this.#counter, loopButton);

        const onionButtons = document.createElement('div');
        onionButtons.className = 'group';
        onionButtons.append(
            this.#createTextToggle('onionBefore', 'Onion before', 'onion-before'),
            this.#createTextToggle('onionAfter', 'Onion after', 'onion-after'),
        );

        this.#advancedRow = document.createElement('div');
        this.#advancedRow.className = 'row';
        this.#advancedRow.part = 'advanced';
        this.#advancedRow.hidden = true;
        this.#advancedRow.append(
            this.#createButton('first', 'First frame', () => this.#seq.gotoAndPause(1)),
            this.#createButton('last', 'Last frame', () => this.#seq.gotoAndPause(this.#seq.totalFrames)),
            this.#createTextToggle('reverse', 'Reverse'),
            this.#createTextToggle('pingpong', 'Ping-pong'),
            onionButtons,
            this.#createFpsField(),
        );

        this.#controls.append(row, this.#advancedRow);
        shadow.append(slot, this.#controls);
    }



    // PROPERTIES

    /** Whether to show the advanced controls. */
    get advanced()
    {
        return this.hasAttribute('advanced');
    }

    set advanced(value)
    {
        this.toggleAttribute('advanced', !!value);
    }



    // LIFECYCLE

    attributeChangedCallback()
    {
        this.#advancedRow.hidden = !this.advanced;
    }

    connectedCallback()
    {
        this.#bind();
    }

    disconnectedCallback()
    {
        this.#release();
        this.#unbind?.();
        this.#unbind = null;
        this.#seq = null;
    }



    // INTERNAL

    #createButton(icon, label, onClick)
    {
        const button = document.createElement('button');
        button.type = 'button';
        button.part = `button ${icon}-button`;
        button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path/></svg>';
        this.#label(button, icon, label);
        button.addEventListener('click', onClick);
        return button;
    }

    #createTextToggle(property, label, part = property)
    {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'text';
        button.part = `button ${part}-button`;
        button.textContent = label;
        button.addEventListener('click', () => this.#toggle(property));
        this.#toggles.set(property, button);
        return button;
    }

    #createFpsField()
    {
        this.#fpsInput = document.createElement('input');
        this.#fpsInput.type = 'number';
        this.#fpsInput.min = '1';
        this.#fpsInput.step = 'any';
        this.#fpsInput.part = 'fps';
        this.#fpsInput.setAttribute('aria-label', 'Frames per second (fps)');
        this.#fpsInput.addEventListener('change', () => this.#setFps());

        const label = document.createElement('label');
        label.append(this.#fpsInput, 'fps');
        return label;
    }

    #label(button, icon, label)
    {
        if(button.title === label)
        {
            return;
        }
        button.querySelector('path').setAttribute('d', ICONS[icon]);
        button.setAttribute('aria-label', label);
        button.title = label;
    }

    /** Follow whichever <frame-seq> is currently nested inside. */
    #bind()
    {
        const seq = this.isConnected ? this.querySelector(':scope > frame-seq') : null;
        if(seq !== this.#seq)
        {
            this.#release();
            this.#unbind?.();
            this.#unbind = null;
            this.#seq = seq;
            this.#onionCounts = { onionBefore: 1, onionAfter: 1 };

            if(seq)
            {
                // 'stateChanged' also covers attributes, and 'enterFrame' covers seeking and changes to the frames.
                const listeners = new AbortController();
                for(const type of ['stateChanged', 'enterFrame', 'buffering', 'buffered'])
                {
                    seq.addEventListener(type, () => this.#update(), { signal: listeners.signal });
                }
                this.#unbind = () => listeners.abort();
            }
        }
        this.#update();
    }

    #togglePlayback()
    {
        const seq = this.#seq;
        if(seq.playing)
        {
            seq.pause();
        }
        else
        {
            seq.play();
        }
    }

    #toggle(property)
    {
        const on = !this.#seq[property];
        this.#seq[property] = property in this.#onionCounts ? (on ? this.#onionCounts[property] : 0) : on;
    }

    #setFps()
    {
        const fps = this.#fpsInput.valueAsNumber;
        // Show the actual rate again if what was typed can't be used.
        this.#shownFps = null;
        if(fps > 0)
        {
            this.#seq.fps = fps;
        }
        this.#update();
    }

    /** Step through the frames, which pauses playback. */
    #step(offset)
    {
        this.#seq.pause();
        if(offset > 0)
        {
            this.#seq.nextFrame();
        }
        else
        {
            this.#seq.prevFrame();
        }
    }

    /** Seek to the scrubber's position, holding playback until it is let go. */
    #scrub()
    {
        const seq = this.#seq;
        // Read before pausing, which updates the scrubber to the current frame.
        const frame = this.#scrubber.value;
        if(seq.playing)
        {
            const listeners = new AbortController();
            this.#hold = listeners;
            // 'change' doesn't fire if the scrubber is let go where it started, so watch the pointer too.
            for(const type of ['pointerup', 'pointercancel'])
            {
                window.addEventListener(type, () => this.#release(), { signal: listeners.signal });
            }
            seq.pause();
        }
        seq.currentFrame = frame;
        this.#update();
    }

    #release()
    {
        if(this.#hold)
        {
            this.#hold.abort();
            this.#hold = null;
            // Not play(), which would start again if let go at the end.
            this.#seq.gotoAndPlay(this.#seq.currentFrame);
        }
    }

    #update()
    {
        const seq = this.#seq;
        const total = seq?.totalFrames ?? 0;
        const current = total ? seq.currentFrame : 0;

        for(const control of this.#controls.querySelectorAll('button, input'))
        {
            control.disabled = total === 0;
        }

        // The pause caused by scrubbing is temporary, so don't show it.
        const playing = !!seq?.playing || this.#hold !== null;
        this.#label(this.#playButton, playing ? 'pause' : 'play', playing ? 'Pause' : 'Play');
        for(const [property, button] of this.#toggles)
        {
            button.setAttribute('aria-pressed', String(!!seq?.[property]));
        }
        for(const property of Object.keys(this.#onionCounts))
        {
            this.#onionCounts[property] = seq?.[property] || this.#onionCounts[property];
        }
        const fps = seq?.fps ?? '';
        if(fps !== this.#shownFps)
        {
            this.#shownFps = fps;
            this.#fpsInput.value = String(fps);
        }
        this.#controls.classList.toggle('buffering', !!seq?.buffering);

        this.#scrubber.max = String(Math.max(1, total));
        this.#scrubber.value = String(current);
        this.#scrubber.setAttribute('aria-valuetext', `Frame ${current} of ${total}`);

        // Reserve room for the longest number, so the scrubber doesn't change size during playback.
        this.#counter.style.minWidth = `${String(total).length * 2 + 3}ch`;
        this.#counter.value = `${current} / ${total}`;
    }
}



if(!customElements.get('frame-seq-player'))
{
    customElements.define('frame-seq-player', HTMLFrameSeqPlayerElement);
}
