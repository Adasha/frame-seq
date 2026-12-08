import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

beforeAll(async () => {
    await import('../src/HTMLFrameSeqElement.js');
});

afterEach(() => {
    document.body.innerHTML = '';
    vi.useRealTimers();
});

function mount(attrs = '', frames = 5)
{
    const spans = Array.from({ length: frames }, (_, i) => `<span>${i + 1}</span>`).join('');
    // innerHTML parses into an inert fragment, so the element is upgraded on insertion
    // with its children already present, as when the script loads after the markup.
    document.body.innerHTML = `<frame-seq ${attrs}>${spans}</frame-seq>`;
    return document.querySelector('frame-seq');
}

function nextFrame()
{
    return new Promise(resolve => requestAnimationFrame(() => resolve()));
}

describe('<frame-seq>', () => {
    it('registers the custom element', () => {
        expect(customElements.get('frame-seq')).toBeDefined();
    });

    it('projects its children as frames through a slot', () => {
        const el = mount();
        expect(el.children.length).toBe(5);
        expect(el.shadowRoot.querySelector('slot')).not.toBeNull();
        expect(el.totalFrames).toBe(5);
    });

    it('shows only the first frame as soon as it is connected', () => {
        const el = mount();
        const visible = Array.from(el.children).filter(child => child.style.display !== 'none');
        expect(visible.map(child => child.textContent)).toEqual(['1']);
    });

    it('works when created with createElement and frames are appended later', async () => {
        const el = document.createElement('frame-seq');
        document.body.append(el);
        expect(el.totalFrames).toBe(0);
        el.append(...['a', 'b', 'c'].map(text => Object.assign(document.createElement('span'), { textContent: text })));
        await nextFrame();
        expect(el.totalFrames).toBe(3);
        el.currentFrame = 2;
        await nextFrame();
        const visible = Array.from(el.children).filter(child => child.style.display !== 'none');
        expect(visible.map(child => child.textContent)).toEqual(['b']);
    });

    it('starts stopped on frame 1 without autoplay', () => {
        const el = mount();
        expect(el.stopped).toBe(true);
        expect(el.playing).toBe(false);
        expect(el.currentFrame).toBe(1);
    });

    it('starts playing with autoplay', () => {
        const el = mount('autoplay');
        expect(el.playing).toBe(true);
        el.stop();
    });

    it('reflects boolean properties to attributes', () => {
        const el = mount();
        for (const name of ['autoplay', 'loop', 'reverse', 'pingpong', 'preload'])
        {
            el[name] = true;
            expect(el.hasAttribute(name)).toBe(true);
            el[name] = false;
            expect(el.hasAttribute(name)).toBe(false);
        }
    });

    it('clamps out-of-range and fractional frame numbers', () => {
        const el = mount();
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        el.currentFrame = 99;
        expect(el.currentFrame).toBe(5);
        el.currentFrame = 0;
        expect(el.currentFrame).toBe(1);
        el.currentFrame = 2.7;
        expect(el.currentFrame).toBe(2);
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
    });

    it('rejects a non-numeric frame number', () => {
        const el = mount();
        expect(() => { el.currentFrame = 'abc'; }).toThrow(TypeError);
    });

    it('steps with nextFrame/prevFrame within bounds', () => {
        const el = mount();
        el.prevFrame();
        expect(el.currentFrame).toBe(1);
        el.nextFrame();
        el.nextFrame();
        expect(el.currentFrame).toBe(3);
        el.currentFrame = 5;
        el.nextFrame();
        expect(el.currentFrame).toBe(5);
    });

    it('shows only the current frame after a redraw', async () => {
        const el = mount();
        el.currentFrame = 3;
        await nextFrame();
        const visible = Array.from(el.children)
            .filter(child => child.style.display !== 'none');
        expect(visible.map(child => child.textContent)).toEqual(['3']);
    });

    it('tracks playback state through pause, resume and stop', () => {
        const el = mount();
        const states = [];
        el.addEventListener('stateChanged', () => states.push(el.playing ? 'playing' : el.paused ? 'paused' : 'stopped'));

        el.play();
        el.pause();
        el.resume();
        el.stop();

        expect(states).toEqual(['playing', 'paused', 'playing', 'stopped']);
    });

    it('advances frames on the fps timer and pauses at the end', () => {
        vi.useFakeTimers();
        const el = mount('fps="10"', 3);
        el.play();
        vi.advanceTimersByTime(100);
        expect(el.currentFrame).toBe(2);
        vi.advanceTimersByTime(100);
        expect(el.currentFrame).toBe(3);
        vi.advanceTimersByTime(100);
        expect(el.paused).toBe(true);
    });

    it('wraps around when looping', () => {
        vi.useFakeTimers();
        const el = mount('fps="10" loop', 3);
        el.play();
        vi.advanceTimersByTime(300);
        expect(el.currentFrame).toBe(1);
        expect(el.playing).toBe(true);
        el.stop();
    });

    it('plays backwards when reversed', () => {
        vi.useFakeTimers();
        const el = mount('fps="10" reverse', 3);
        el.play();
        expect(el.currentFrame).toBe(3);
        vi.advanceTimersByTime(100);
        expect(el.currentFrame).toBe(2);
        el.stop();
    });

    it('computes duration from fps', () => {
        const el = mount('fps="5"', 10);
        expect(el.duration).toBe(2);
    });

    it('falls back to the default fps when unset or invalid', () => {
        const el = mount('', 15);
        expect(el.fps).toBe(15);
        expect(el.duration).toBe(1);
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        el.fps = 'fast';
        expect(el.fps).toBe(15);
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
    });

    it('fires one stateChanged when fps changes during playback', () => {
        vi.useFakeTimers();
        const el = mount('fps="10"');
        el.play();
        const listener = vi.fn();
        el.addEventListener('stateChanged', listener);
        el.fps = 20;
        expect(listener).toHaveBeenCalledTimes(1);
        expect(el.playing).toBe(true);
        el.stop();
    });

    it('stops its timer when removed from the document', () => {
        vi.useFakeTimers();
        const el = mount('fps="10" loop', 3);
        el.play();
        el.remove();
        vi.advanceTimersByTime(500);
        expect(el.currentFrame).toBe(1);
        expect(vi.getTimerCount()).toBe(0);
    });
});
