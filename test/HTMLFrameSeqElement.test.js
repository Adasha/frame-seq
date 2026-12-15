import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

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
        // Fake animation frames arrive every 16ms, so a 100ms frame steps on the first one after it.
        vi.advanceTimersByTime(120);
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
        vi.advanceTimersByTime(320);
        expect(el.currentFrame).toBe(1);
        expect(el.playing).toBe(true);
        el.stop();
    });

    it('plays backwards when reversed', () => {
        vi.useFakeTimers();
        const el = mount('fps="10" reverse', 3);
        el.play();
        expect(el.currentFrame).toBe(3);
        vi.advanceTimersByTime(120);
        expect(el.currentFrame).toBe(2);
        el.stop();
    });

    describe('pingpong', () => {
        // One entry per frame interval, starting with the frame shown on play().
        function record(el, steps)
        {
            el.play();
            return sample(el, steps);
        }

        function sample(el, steps)
        {
            const seen = [el.currentFrame];
            vi.advanceTimersByTime(20); // sample just after each step
            for (let i = 0; i < steps; i++)
            {
                vi.advanceTimersByTime(100);
                seen.push(el.currentFrame);
            }
            return seen;
        }

        beforeEach(() => {
            vi.useFakeTimers();
        });

        it('plays there and back once, then pauses', () => {
            const el = mount('fps="10" pingpong', 3);
            expect(record(el, 4)).toEqual([1, 2, 3, 2, 1]);
            expect(el.playing).toBe(true);
            vi.advanceTimersByTime(100);
            expect(el.currentFrame).toBe(1);
            expect(el.paused).toBe(true);
        });

        it('keeps bouncing when looping, without repeating the end frames', () => {
            const el = mount('fps="10" pingpong loop', 3);
            expect(record(el, 8)).toEqual([1, 2, 3, 2, 1, 2, 3, 2, 1]);
            expect(el.playing).toBe(true);
        });

        it('starts from the last frame when reversed', () => {
            const el = mount('fps="10" pingpong reverse', 3);
            expect(record(el, 4)).toEqual([3, 2, 1, 2, 3]);
            vi.advanceTimersByTime(100);
            expect(el.paused).toBe(true);
        });

        it('keeps its direction through pause and resume', () => {
            const el = mount('fps="10" pingpong', 4);
            expect(record(el, 4)).toEqual([1, 2, 3, 4, 3]);
            el.pause();
            el.resume();
            expect(sample(el, 2)).toEqual([3, 2, 1]);
        });

        it('sets off in the starting direction again after play() or stop()', () => {
            const el = mount('fps="10" pingpong', 4);
            record(el, 4);
            expect(record(el, 2)).toEqual([1, 2, 3]);
            vi.advanceTimersByTime(200);
            el.stop();
            el.resume();
            expect(sample(el, 2)).toEqual([1, 2, 3]);
        });

        it('makes another trip when resumed after finishing', () => {
            const el = mount('fps="10" pingpong', 3);
            record(el, 5);
            expect(el.paused).toBe(true);
            el.resume();
            expect(sample(el, 4)).toEqual([1, 2, 3, 2, 1]);
        });

        it('goes back to the normal direction when switched off on the way back', () => {
            const el = mount('fps="10" pingpong', 4);
            expect(record(el, 4)).toEqual([1, 2, 3, 4, 3]);
            el.pingpong = false;
            vi.advanceTimersByTime(100);
            expect(el.currentFrame).toBe(4);
        });

        it('handles a single frame', () => {
            const el = mount('fps="10" pingpong', 1);
            record(el, 1);
            expect(el.paused).toBe(true);
            el.loop = true;
            expect(record(el, 3)).toEqual([1, 1, 1, 1]);
            expect(el.playing).toBe(true);
        });

        it('counts the return trip in the duration', () => {
            const el = mount('fps="10" pingpong', 3);
            expect(el.duration).toBe(0.5);
            el.loop = true;
            expect(el.duration).toBe(0.4);
            expect(mount('fps="10" pingpong loop', 1).duration).toBe(0.1);
            expect(mount('fps="10" pingpong', 0).duration).toBe(0);
        });
    });

    describe('events', () => {
        const TYPES = ['play', 'pause', 'stop', 'loop', 'ended'];

        /** Log each playback event with the frame it fired on. */
        function log(el)
        {
            const events = [];
            TYPES.forEach(type => el.addEventListener(type, () => events.push(`${type}@${el.currentFrame}`)));
            return events;
        }

        beforeEach(() => {
            vi.useFakeTimers();
        });

        it('fires play, pause and stop when the state changes', () => {
            const el = mount();
            const events = log(el);
            el.play();
            el.pause();
            el.resume();
            el.stop();
            expect(events).toEqual(['play@1', 'pause@1', 'play@1', 'stop@1']);
        });

        it('does not repeat an event when the state stays the same', () => {
            const el = mount();
            const events = log(el);
            el.stop();
            el.play();
            el.play();
            el.pause();
            el.pause();
            el.fps = 20;
            expect(events).toEqual(['play@1', 'pause@1']);
        });

        it('fires pause then ended at the end', () => {
            const el = mount('fps="10"', 3);
            const events = log(el);
            el.play();
            vi.advanceTimersByTime(1000);
            expect(events).toEqual(['play@1', 'pause@3', 'ended@3']);
        });

        it('fires loop on each wrap, in either direction', () => {
            const el = mount('fps="10" loop', 3);
            const events = log(el);
            el.play();
            vi.advanceTimersByTime(620);
            expect(events).toEqual(['play@1', 'loop@1', 'loop@1']);
            el.stop();
            events.length = 0;
            el.reverse = true;
            el.play();
            vi.advanceTimersByTime(320);
            expect(events).toEqual(['play@3', 'loop@3']);
        });

        it('fires ended once after a pingpong round trip', () => {
            const el = mount('fps="10" pingpong', 3);
            const events = log(el);
            el.play();
            vi.advanceTimersByTime(1000);
            expect(events).toEqual(['play@1', 'pause@1', 'ended@1']);
        });

        it.each([2, 3])('fires loop as a looping pingpong of %i frames gets back to its start', frames => {
            const el = mount('fps="10" pingpong loop', frames);
            const events = log(el);
            el.play();
            const cycle = (frames * 2 - 2) * 100;
            vi.advanceTimersByTime(cycle - 50);
            expect(events).toEqual(['play@1']);
            vi.advanceTimersByTime(70);
            expect(events).toEqual(['play@1', 'loop@1']);
            vi.advanceTimersByTime(cycle);
            expect(events).toEqual(['play@1', 'loop@1', 'loop@1']);
        });

        it('does not fire loop with no frames', () => {
            const el = mount('fps="10" loop', 0);
            const events = log(el);
            el.play();
            vi.advanceTimersByTime(500);
            expect(events).toEqual(['play@1']);
        });

        it('can be replayed from an ended listener at the normal speed', () => {
            const el = mount('fps="10"', 3);
            el.addEventListener('ended', () => el.play(), { once: true });
            el.play();
            vi.advanceTimersByTime(320);
            expect(el.currentFrame).toBe(1);
            expect(el.playing).toBe(true);
            expect(vi.getTimerCount()).toBe(1);
            vi.advanceTimersByTime(110);
            expect(el.currentFrame).toBe(2);
        });

        it('can be stopped or removed from a loop listener', () => {
            for (const action of ['stop', 'remove'])
            {
                const el = mount('fps="10" loop', 3);
                el.addEventListener('loop', () => el[action]());
                el.play();
                vi.advanceTimersByTime(1000);
                expect(el.currentFrame).toBe(1);
                expect(vi.getTimerCount()).toBe(0);
            }
        });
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

    it('keeps to the fps when it exceeds the display refresh rate', () => {
        vi.useFakeTimers();
        const el = mount('fps="125" loop', 20);
        el.play();
        // 8ms per frame against 16ms animation frames: two steps each time.
        vi.advanceTimersByTime(80);
        expect(el.currentFrame).toBe(11);
        el.stop();
    });

    it('steps once rather than catching up after a long gap', () => {
        const callbacks = [];
        vi.stubGlobal('requestAnimationFrame', callback => callbacks.push(callback));
        vi.stubGlobal('cancelAnimationFrame', () => {});
        try
        {
            const el = mount('fps="10" loop', 20);
            el.play();
            const start = performance.now();
            callbacks.splice(0).forEach(callback => callback(start + 5000)); // e.g. tab was in the background
            expect(el.currentFrame).toBe(2);
            el.stop();
        }
        finally
        {
            vi.unstubAllGlobals();
        }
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
