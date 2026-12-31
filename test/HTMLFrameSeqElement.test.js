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
    // innerHTML upgrades the element with its children present, as when the script loads after the markup.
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

    it('tracks playback state through pause, play and stop', () => {
        const el = mount();
        const states = [];
        el.addEventListener('stateChanged', () => states.push(el.playing ? 'playing' : el.paused ? 'paused' : 'stopped'));

        el.play();
        el.pause();
        el.play();
        el.stop();

        expect(states).toEqual(['playing', 'paused', 'playing', 'stopped']);
    });

    it('advances frames on the fps timer and pauses at the end', () => {
        vi.useFakeTimers();
        const el = mount('fps="10"', 3);
        el.play();
        // Animation frames are 16ms apart, so a 100ms frame steps on the first one after it.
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

    describe('play()', () => {
        it('continues from the current frame', () => {
            const el = mount();
            el.currentFrame = 3;
            el.play();
            expect(el.currentFrame).toBe(3);
            el.pause();
            el.play();
            expect(el.currentFrame).toBe(3);
        });

        it.each([['', 5, 1], ['reverse', 1, 5]])('starts again from the end (%s)', (attrs, end, start) => {
            const el = mount(attrs);
            el.gotoAndPause(end);
            el.play();
            expect(el.currentFrame).toBe(start);
        });

        it('is the only one to start again from the end, not gotoAndPlay()', () => {
            vi.useFakeTimers();
            const el = mount('fps="10"');
            el.gotoAndPlay(5);
            expect(el.currentFrame).toBe(5);
            vi.advanceTimersByTime(120);
            expect(el.paused).toBe(true);
            expect(el.currentFrame).toBe(5);
        });

        it('starts from the first frame after stop()', () => {
            const el = mount();
            el.gotoAndPlay(3);
            el.stop();
            el.play();
            expect(el.currentFrame).toBe(1);
        });

        it('starts from the right end if the start moved while stopped', () => {
            const el = mount('pingpong');
            el.reverse = true;
            el.append(document.createElement('span'));
            el.play();
            expect(el.currentFrame).toBe(6);
        });

        it('does not interrupt playback', () => {
            vi.useFakeTimers();
            const el = mount('fps="10"');
            el.play();
            vi.advanceTimersByTime(60);
            el.play();
            vi.advanceTimersByTime(60);
            expect(el.currentFrame).toBe(2);
        });

        it('keeps heading back when a pingpong is paused', () => {
            vi.useFakeTimers();
            const el = mount('fps="10" pingpong', 3);
            el.play();
            vi.advanceTimersByTime(320);
            expect(el.currentFrame).toBe(2);
            el.pause();
            el.play();
            vi.advanceTimersByTime(120);
            expect(el.currentFrame).toBe(1);
        });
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

        it('keeps its direction through pause and play', () => {
            const el = mount('fps="10" pingpong', 4);
            expect(record(el, 4)).toEqual([1, 2, 3, 4, 3]);
            el.pause();
            el.play();
            expect(sample(el, 2)).toEqual([3, 2, 1]);
        });

        it('sets off in the starting direction again after stop()', () => {
            const el = mount('fps="10" pingpong', 4);
            record(el, 4);
            el.stop();
            expect(record(el, 2)).toEqual([1, 2, 3]);
            vi.advanceTimersByTime(200);
            el.stop();
            el.play();
            expect(sample(el, 2)).toEqual([1, 2, 3]);
        });

        it('makes another trip when played after finishing', () => {
            const el = mount('fps="10" pingpong', 3);
            record(el, 5);
            expect(el.paused).toBe(true);
            el.play();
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
            el.play();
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

    describe('data-sorting', () => {
        function mountHTML(attrs, html)
        {
            document.body.innerHTML = `<frame-seq ${attrs}>${html}</frame-seq>`;
            return document.querySelector('frame-seq');
        }

        const images = (...srcs) => srcs.map(src => `<img src="${src}" alt="${src}">`).join('');

        /** The frames in playback order, found by stepping through them. */
        async function order(el)
        {
            const seen = [];
            for (let i = 1; i <= el.totalFrames; i++)
            {
                el.currentFrame = i;
                await nextFrame();
                const visible = Array.from(el.children).filter(child => child.style.display !== 'none');
                expect(visible).toHaveLength(1);
                seen.push(visible[0].getAttribute('alt') ?? visible[0].textContent);
            }
            return seen;
        }

        it('uses child order by default', async () => {
            const html = images('b2.png', 'b1.png');
            expect(await order(mountHTML('', html))).toEqual(['b2.png', 'b1.png']);
            expect(await order(mountHTML('data-sorting="default"', html))).toEqual(['b2.png', 'b1.png']);
        });

        it('reverses child order', async () => {
            const el = mount('data-sorting="reverse"', 3);
            expect(await order(el)).toEqual(['3', '2', '1']);
        });

        it('shows the first sorted frame as soon as it is connected', () => {
            const el = mount('data-sorting="reverse"', 3);
            expect(el.currentFrame).toBe(1);
            expect(Array.from(el.children).map(child => child.style.display)).toEqual(['none', 'none', '']);
        });

        it('sorts filenames by number', async () => {
            const el = mountHTML('data-sorting="frame"', images('f10.png', 'f2.png', 'f001.png'));
            expect(await order(el)).toEqual(['f001.png', 'f2.png', 'f10.png']);
        });

        it('ignores folders, queries and fragments', async () => {
            const el = mountHTML('data-sorting="frame"', images('1/f3.png', '9/f1.png?v=8', '5/f2.png#7'));
            expect(await order(el)).toEqual(['9/f1.png?v=8', '5/f2.png#7', '1/f3.png']);
        });

        it('sorts by nested images, with unnamed frames last in child order', async () => {
            const el = mountHTML('data-sorting="frame"',
                '<p>x</p><img src="data:image/gif;base64,R0lGOD1h" alt="data">'
                + '<p>two<img src="f2.png"></p><img src="f1.png" alt="one">');
            expect(await order(el)).toEqual(['one', 'two', 'x', 'data']);
        });

        it('re-sorts when frames or their sources change', async () => {
            const el = mountHTML('data-sorting="frame"', images('f3.png', 'f2.png'));
            expect(await order(el)).toEqual(['f2.png', 'f3.png']);
            el.append(Object.assign(document.createElement('img'), { src: 'f1.png', alt: 'f1.png' }));
            expect(await order(el)).toEqual(['f1.png', 'f2.png', 'f3.png']);
            el.children[0].setAttribute('src', 'f0.png');
            expect(await order(el)).toEqual(['f3.png', 'f1.png', 'f2.png']);
        });

        it('redraws when changed, keeping the frame number', async () => {
            const el = mount('', 3);
            el.dataset.sorting = 'reverse';
            await nextFrame();
            expect(el.currentFrame).toBe(1);
            expect(el.children[2].style.display).toBe('');
            expect(el.children[0].style.display).toBe('none');
        });

        it('warns about an unknown value and uses child order', async () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            const el = mount('data-sorting="random"', 3);
            expect(warn).toHaveBeenCalledTimes(1);
            expect(await order(el)).toEqual(['1', '2', '3']);
            warn.mockRestore();
        });
    });

    describe('src', () => {
        function mountSrc(src, attrs = '', children = '')
        {
            document.body.innerHTML = `<frame-seq src="${src}" ${attrs}>${children}</frame-seq>`;
            return document.querySelector('frame-seq');
        }

        const images = el => [...el.shadowRoot.querySelectorAll('img')];
        const urls = el => images(el).map(img => img.getAttribute('src'));
        const visible = el => images(el).filter(img => img.style.display !== 'none').map(img => img.getAttribute('src'));

        it.each([
            ['a/f[0001-0003].png', ['a/f0001.png', 'a/f0002.png', 'a/f0003.png']],
            ['f[9-11].png?v=1', ['f9.png?v=1', 'f10.png?v=1', 'f11.png?v=1']],
            ['f[09-10].png', ['f09.png', 'f10.png']],
            ['f[0-1].png', ['f0.png', 'f1.png']],
            ['f[10-9].png', ['f10.png', 'f9.png']],
            ['f[10-09].png', ['f10.png', 'f09.png']],
            ['f[5-5].png', ['f5.png']],
            ['http://[::1]/f[1-2].png', ['http://[::1]/f1.png', 'http://[::1]/f2.png']]
        ])('expands %s', (src, expected) => {
            const el = mountSrc(src);
            expect(urls(el)).toEqual(expected);
            expect(el.totalFrames).toBe(expected.length);
        });

        it('shows one frame at a time, starting as soon as it is connected', async () => {
            const el = mountSrc('f[1-3].png');
            expect(visible(el)).toEqual(['f1.png']);
            el.currentFrame = 3;
            await nextFrame();
            expect(visible(el)).toEqual(['f3.png']);
        });

        it('plays', () => {
            vi.useFakeTimers();
            const el = mountSrc('f[1-3].png', 'fps="10" autoplay');
            vi.advanceTimersByTime(120);
            expect(visible(el)).toEqual(['f2.png']);
            el.stop();
        });

        it('replaces the child elements until it is removed', () => {
            const el = mountSrc('f[1-3].png', '', '<span>a</span><span>b</span>');
            const slot = el.shadowRoot.querySelector('slot');
            expect(el.totalFrames).toBe(3);
            expect(slot.style.display).toBe('none');
            el.currentFrame = 3;
            el.removeAttribute('src');
            expect(images(el)).toEqual([]);
            expect(slot.style.display).toBe('');
            expect(el.totalFrames).toBe(2);
            expect(el.currentFrame).toBe(2);
            expect([...el.children].map(child => child.style.display)).toEqual(['none', '']);
        });

        it('swaps the images when changed, keeping the playhead in range', () => {
            const el = mountSrc('f[1-5].png');
            el.currentFrame = 4;
            el.src = 'g[1-2].png';
            expect(urls(el)).toEqual(['g1.png', 'g2.png']);
            expect(el.currentFrame).toBe(2);
            expect(visible(el)).toEqual(['g2.png']);
        });

        it.each(['f.png', 'f[a-b].png', 'f[1-2]_[1-2].png', 'f[1-10001].png', 'f.mp4[0]', 'f.mp4[10001]', 'f[1-2].mp4[8]', 'f.png[0x3]', 'f.png[101x100]', 'f[1-2]_[1-2].png[4x2]'])('warns about %s and uses the children', async src => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            const el = mountSrc(src, '', '<span>a</span>');
            await Promise.resolve();
            expect(warn).toHaveBeenCalledTimes(1);
            expect(images(el)).toEqual([]);
            expect(el.totalFrames).toBe(1);
            warn.mockRestore();
        });

        it('works with data-sorting', async () => {
            const el = mountSrc('f[1-3].png', 'data-sorting="reverse"');
            expect(visible(el)).toEqual(['f3.png']);
            el.dataset.sorting = 'default';
            await nextFrame();
            expect(visible(el)).toEqual(['f1.png']);
        });

        it('preloads its images, including after a change', async () => {
            const decoded = [];
            HTMLImageElement.prototype.decode = function()
            {
                decoded.push(this.getAttribute('src'));
                return Promise.resolve();
            };
            try
            {
                const el = mountSrc('f[1-2].png', 'preload');
                const loaded = vi.fn();
                el.addEventListener('loaded', loaded);
                el.src = 'g[1-2].png'; // before the first set has finished
                expect(el.loaded).toBe(false);
                await vi.waitFor(() => expect(el.loaded).toBe(true));
                expect(decoded).toEqual(['f1.png', 'f2.png', 'g1.png', 'g2.png']);
                expect(loaded).toHaveBeenCalledTimes(1);

                el.src = 'h[1-1].png';
                expect(el.loaded).toBe(false);
                await vi.waitFor(() => expect(el.loaded).toBe(true));
                expect(decoded.at(-1)).toBe('h1.png');
                expect(loaded).toHaveBeenCalledTimes(2);
            }
            finally
            {
                delete HTMLImageElement.prototype.decode;
            }
        });
    });

    describe('choosing frames from src', () => {
        const urls = el => [...el.shadowRoot.querySelectorAll('img')].map(img => parseInt(img.getAttribute('src')));

        it.each([
            ['frame-start="3"', [3, 4, 5, 6, 7, 8]],
            ['frame-end="3"', [1, 2, 3]],
            ['frame-start="3" frame-end="5"', [3, 4, 5]],
            ['frame-start="5" frame-end="3"', [5, 4, 3]],
            ['frame-step="3"', [1, 4, 7]],
            ['frame-start="2" frame-end="6" frame-step="2"', [2, 4, 6]],
            ['frame-start="6" frame-end="1" frame-step="2"', [6, 4, 2]],
            ['frame-step="100"', [1]]
        ])('applies %s, renumbering from 1', (attrs, expected) => {
            const el = mount(`src="[1-8].png" ${attrs}`);
            expect(urls(el)).toEqual(expected);
            expect(el.totalFrames).toBe(expected.length);
            expect(el.currentFrame).toBe(1);
        });

        it('warns about a range beyond the frames, using the closest', async () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            const el = mount('src="[1-8].png" frame-start="7" frame-end="12"');
            await Promise.resolve();
            expect(urls(el)).toEqual([7, 8]);
            expect(warn).toHaveBeenCalledTimes(1);
            warn.mockRestore();
        });

        it('can be changed with properties', () => {
            const el = mount('src="[1-8].png"');
            expect([el.frameStart, el.frameEnd, el.frameStep]).toEqual([1, null, 1]);
            el.frameStart = 2;
            el.frameEnd = 5;
            el.frameStep = 3;
            expect(urls(el)).toEqual([2, 5]);
            el.frameEnd = null;
            expect(el.hasAttribute('frame-end')).toBe(false);
            expect(urls(el)).toEqual([2, 5, 8]);
        });

        it('has no effect on nested frames', () => {
            expect(mount('frame-start="2" frame-end="3"').totalFrames).toBe(5);
        });
    });

    describe('sprite sheets', () => {
        // jsdom doesn't load images or draw, so sheets are loaded by hand.
        let sheets, drawn, decoded, warn, saved;
        const settle = () => new Promise(resolve => setTimeout(resolve));

        beforeEach(() => {
            sheets = [];
            drawn = new Map();
            decoded = [];
            warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            const prototype = HTMLImageElement.prototype;
            saved = ['complete', 'naturalWidth', 'naturalHeight'].map(name => [name, Object.getOwnPropertyDescriptor(prototype, name)]);
            Object.defineProperties(prototype, {
                complete: { configurable: true, get() { return Boolean(this.size); } },
                naturalWidth: { configurable: true, get() { return this.size?.[0] ?? 0; } },
                naturalHeight: { configurable: true, get() { return this.size?.[1] ?? 0; } }
            });
            prototype.decode = function()
            {
                decoded.push(this.getAttribute('src'));
                return this.size?.[0] === 0 ? Promise.reject(new Error()) : Promise.resolve();
            };
            const RealImage = window.Image;
            vi.stubGlobal('Image', function()
            {
                const sheet = new RealImage();
                sheets.push(sheet);
                return sheet;
            });
            vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function()
            {
                return { drawImage: (...args) => drawn.set(this, args) };
            });
        });

        afterEach(() => {
            document.body.innerHTML = '';
            vi.unstubAllGlobals();
            vi.restoreAllMocks();
            saved.forEach(([name, descriptor]) => Object.defineProperty(HTMLImageElement.prototype, name, descriptor));
            delete HTMLImageElement.prototype.decode;
        });

        async function load(sheet, width, height)
        {
            sheet.size = [width, height];
            sheet.dispatchEvent(new Event(width ? 'load' : 'error'));
            await settle();
        }

        const canvases = el => [...el.shadowRoot.querySelectorAll('canvas')];
        // The size and top left corner of each cell that is drawn, by its sheet's URL.
        const cells = el => canvases(el).filter(canvas => canvas.width).map(canvas => {
            const [sheet, x, y, width, height] = drawn.get(canvas);
            expect([canvas.width, canvas.height]).toEqual([width, height]);
            return `${sheet.getAttribute('src')} ${x},${y} ${width}x${height}`;
        });

        it('shows one cell at a time, by row, and frees the others', async () => {
            const el = mount('src="walk.png" sheet-columns="3" sheet-rows="2"');
            expect(el.totalFrames).toBe(6);
            expect(sheets).toHaveLength(1);
            expect(canvases(el).every(canvas => canvas.part.contains('frame') && !canvas.width && !canvas.height)).toBe(true);
            await load(sheets[0], 90, 40);
            expect(cells(el)).toEqual(['walk.png 0,0 30x20']);
            for(const [frame, corner] of [[3, '60,0'], [4, '0,20'], [6, '60,20']])
            {
                el.currentFrame = frame;
                await nextFrame();
                expect(cells(el)).toEqual([`walk.png ${corner} 30x20`]);
            }
            expect(warn).not.toHaveBeenCalled();
        });

        it.each([
            ['src="a.png[3x2]"', 6],
            ['src="a.png[ 3 X 2 ]"', 6],
            ['src="a.png?v=1[3x2]"', 6],
            ['src="a.png[4x2, 1-7]"', 7],
            ['src="a.png[4x2,5-8]"', 4],
            ['src="a.png" sheet-columns="8"', 8],
            ['src="a.png" sheet-rows="8"', 8],
            ['src="a.png[4x2]" sheet-rows="3"', 12],
            ['src="a.png[4x2, 5-8]" frame-end="6"', 2],
            ['src="a.png" sheet-columns="4" sheet-rows="2" frame-start="2" frame-step="3"', 3]
        ])('reads the grid and range from %s', async (attrs, total) => {
            const el = mount(attrs);
            await settle();
            expect(el.totalFrames).toBe(total);
            expect(sheets).toHaveLength(1);
            expect(sheets[0].getAttribute('src')).toMatch(/^a\.png(\?v=1)?$/);
            expect(warn).not.toHaveBeenCalled();
        });

        it('starts at the first cell of a range', async () => {
            const el = mount('src="a.png[4x2, 6-8]"');
            await load(sheets[0], 80, 40);
            expect(cells(el)).toEqual(['a.png 20,20 20x20']);
        });

        it('allows for gaps and a margin', async () => {
            const el = mount('src="a.png[3x2]" sheet-gap="2" sheet-margin="5"');
            await load(sheets[0], 44, 32);
            el.currentFrame = 5;
            await nextFrame();
            expect(cells(el)).toEqual(['a.png 17,17 10x10']);
            expect(warn).not.toHaveBeenCalled();
        });

        it('plays on from one sheet to the next, only loading those it needs', async () => {
            const el = mount('src="a[1-3].png[2x1, 2-4]"');
            expect(el.totalFrames).toBe(3);
            expect(sheets.map(sheet => sheet.getAttribute('src'))).toEqual(['a1.png', 'a2.png']);
            await load(sheets[0], 20, 10);
            await load(sheets[1], 40, 20);
            expect(cells(el)).toEqual(['a1.png 10,0 10x10']);
            el.currentFrame = 2;
            await nextFrame();
            expect(cells(el)).toEqual(['a2.png 0,0 20x20']);
        });

        it('lets scripts set attributes in any order, without extra requests or warnings', async () => {
            const el = document.createElement('frame-seq');
            document.body.append(el);
            el.src = 'a.png';
            el.frameEnd = 7;
            el.sheetColumns = 4;
            el.sheetRows = 2;
            expect(el.totalFrames).toBe(7);
            await settle();
            expect(sheets).toHaveLength(1);
            expect(warn).not.toHaveBeenCalled();
            await load(sheets[0], 80, 40);
            // Already loaded, so it is redrawn straight away.
            el.sheetColumns = 2;
            expect(cells(el)).toEqual(['a.png 0,0 40x20']);
            expect(sheets).toHaveLength(1);
        });

        it('reflects its properties, including the shorthand', () => {
            const el = mount('src="a.png[4x2, 5-8]" sheet-gap="1"');
            const read = () => [el.sheetColumns, el.sheetRows, el.sheetGap, el.sheetMargin, el.frameStart, el.frameEnd, el.frameStep];
            expect(read()).toEqual([4, 2, 1, 0, 5, 8, 1]);
            Object.assign(el, { sheetColumns: 5, sheetRows: 3, sheetGap: 0, sheetMargin: 2, frameStart: 1, frameEnd: 9, frameStep: 2 });
            expect(read()).toEqual([5, 3, 0, 2, 1, 9, 2]);
            expect(el.getAttribute('sheet-columns')).toBe('5');
        });

        it.each([
            ['sheet-columns', '0'], ['sheet-rows', '1.5'], ['sheet-gap', '-1'], ['sheet-margin', '2px'],
            ['frame-start', '0'], ['frame-end', 'last'], ['frame-step', '']
        ])('warns about and ignores %s="%s"', async (name, value) => {
            const el = mount(`src="a.png[4x2]" ${name}="${value}"`);
            await settle();
            expect(el.totalFrames).toBe(8);
            expect(warn).toHaveBeenCalledTimes(1);
            expect(warn.mock.calls[0][0]).toContain(name);
        });

        it.each(['a.png[4x2, 0-3]', 'a.png[4x2, 3-9]'])('keeps %s to the cells there are', async src => {
            const el = mount(`src="${src}"`);
            await settle();
            expect(el.totalFrames).toBe(src.includes('0-3') ? 3 : 6);
            expect(warn).toHaveBeenCalledTimes(1);
        });

        it.each([
            ['does not load', 0, 0, 'could not load', 0],
            ['does not divide evenly', 83, 40, 'evenly', 1],
            ['is smaller than its grid', 3, 40, 'evenly', 0]
        ])('warns if the sheet %s', async (_, width, height, message, visible) => {
            const el = mount('src="a.png[4x2]"');
            await load(sheets[0], width, height);
            expect(warn).toHaveBeenCalledTimes(1);
            expect(warn.mock.calls[0][0]).toContain(message);
            expect(cells(el)).toHaveLength(visible);
            expect(el.totalFrames).toBe(8);
        });

        it('does not let a broken sheet hold up playback', async () => {
            const el = mount('src="a.png[4x2]" fps="60" autoplay');
            await load(sheets[0], 0, 0);
            await vi.waitFor(() => expect(el.currentFrame).toBeGreaterThan(2));
            expect(el.buffering).toBe(false);
        });

        it('ignores a sheet that loads after it has been replaced', async () => {
            const el = mount('src="a.png[4x2]"', 1);
            el.removeAttribute('src');
            await load(sheets[0], 0, 0);
            expect(warn).not.toHaveBeenCalled();
            expect(canvases(el)).toEqual([]);
            expect(el.totalFrames).toBe(1);
        });

        it('requests a broken sheet again when the grid changes', async () => {
            const el = mount('src="a.png[4x2]"');
            await load(sheets[0], 0, 0);
            el.sheetRows = 3;
            expect(sheets).toHaveLength(2);
        });

        it('buffers until the sheet has loaded', async () => {
            const el = mount('src="a.png[4x2]" fps="60" autoplay');
            await vi.waitFor(() => expect(el.buffering).toBe(true));
            expect(el.currentFrame).toBe(1);
            await load(sheets[0], 80, 40);
            await vi.waitFor(() => expect(el.currentFrame).toBeGreaterThan(1));
        });

        it('preloads each sheet once', async () => {
            const el = mount('src="a[1-2].png[4x2]" preload');
            decoded = [];
            // A second preload, as the first may share its requests with drawing.
            await vi.waitFor(() => expect(el.loaded).toBe(true));
            el.src = 'b[1-2].png[4x2]';
            expect(el.loaded).toBe(false);
            await vi.waitFor(() => expect(el.loaded).toBe(true));
            expect(decoded.filter(url => url.startsWith('b'))).toEqual(['b1.png', 'b2.png']);
        });

        it('sorts by sheet filename, keeping the order of the cells', async () => {
            const el = mount('src="a[2-1].png[2x1]" data-sorting="frame"');
            await load(sheets[0], 20, 10);
            await load(sheets[1], 20, 10);
            expect(cells(el)).toEqual(['a1.png 0,0 10x10']);
            el.currentFrame = 4;
            await nextFrame();
            expect(cells(el)).toEqual(['a2.png 10,0 10x10']);
        });

        it.each(['', 'onion-background="light"'])('draws onion skins %s', async attrs => {
            const el = mount(`src="a.png[4x1]" onion-before onion-after ${attrs}`);
            await load(sheets[0], 40, 10);
            el.currentFrame = 3;
            await nextFrame();
            const parts = () => canvases(el).filter(canvas => canvas.width)
                .map(canvas => `${drawn.get(canvas)[1] / 10 + 1} ${canvas.part}`).sort();
            expect(parts()).toEqual(['2 frame onion-before', '3 frame', '4 frame onion-after']);
            if(attrs)
            {
                expect(el.shadowRoot.querySelector('.onion.before canvas')).not.toBeNull();
                expect(el.shadowRoot.querySelector('.onion.after canvas')).not.toBeNull();
            }
            el.currentFrame = 4;
            await nextFrame();
            expect(parts()).toEqual(['3 frame onion-before', '4 frame']);
            el.src = 'b.png[2x1]';
            expect(canvases(el)).toHaveLength(2);
        });
    });

    describe('video', () => {
        // jsdom doesn't play video, so this stands in for one. Each canvas remembers what was drawn on it.
        let clip, videos, seeks, held, pictures, warn, saved;
        const VIDEO_PROPERTIES = ['duration', 'videoWidth', 'videoHeight', 'readyState', 'seekable', 'src', 'currentTime'];

        beforeEach(() => {
            clip = { duration: 4, width: 320, height: 180, seekableTo: 4 };
            videos = [];
            seeks = [];
            held = [];
            pictures = new Map();
            warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            const prototype = HTMLVideoElement.prototype;
            saved = VIDEO_PROPERTIES.map(name => [name, Object.getOwnPropertyDescriptor(prototype, name)]);
            Object.defineProperties(prototype, {
                duration: { configurable: true, get() { return clip.duration; } },
                videoWidth: { configurable: true, get() { return clip.width; } },
                videoHeight: { configurable: true, get() { return clip.height; } },
                readyState: { configurable: true, get() { return 4; } },
                seekable: { configurable: true, get() { return { length: 1, end: () => this.url.startsWith('blob:') ? clip.duration : clip.seekableTo }; } },
                src: {
                    configurable: true,
                    set(url)
                    {
                        this.url = url;
                        videos.push(this);
                        this.setAttribute('src', url);
                        this.send(clip.broken ? 'error' : 'loadedmetadata');
                    }
                },
                currentTime: {
                    configurable: true,
                    get() { return this.time ?? 0; },
                    set(time)
                    {
                        this.time = time;
                        seeks.push(Number((time - 0.001).toFixed(4)));
                        if(clip.stuck > 0)
                        {
                            clip.stuck--;
                            return;
                        }
                        if(seeks.length > clip.finishes)
                        {
                            held.push(() => this.finishSeek(time));
                            return;
                        }
                        this.finishSeek(time);
                    }
                }
            });
            prototype.finishSeek = function(time)
            {
                if(clip.fails?.(time))
                {
                    this.send('error');
                    return;
                }
                this.send('seeked');
                setTimeout(() => {
                    for(const mediaTime of [...clip.stale ?? [], time - 0.01])
                    {
                        const callback = this.callback;
                        this.callback = null;
                        if(mediaTime === time - 0.01)
                        {
                            this.picture = time;
                        }
                        callback?.(0, { mediaTime });
                    }
                }, clip.pictureDelay ?? 0);
            };
            prototype.send = function(type)
            {
                setTimeout(() => this.hasAttribute('src') && this.dispatchEvent(new Event(type)));
            };
            prototype.requestVideoFrameCallback = function(callback)
            {
                this.callback = callback;
                return 1;
            };
            prototype.cancelVideoFrameCallback = function() { this.callback = null; };
            vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
            vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function()
            {
                return {
                    drawImage: source => pictures.set(this, source instanceof HTMLCanvasElement
                        ? pictures.get(source)
                        : Number((source.picture - 0.001).toFixed(4)))
                };
            });
        });

        afterEach(() => {
            document.body.innerHTML = '';
            vi.unstubAllGlobals();
            vi.restoreAllMocks();
            const prototype = HTMLVideoElement.prototype;
            for(const [name, descriptor] of saved)
            {
                delete prototype[name];
                if(descriptor)
                {
                    Object.defineProperty(prototype, name, descriptor);
                }
            }
            delete prototype.send;
            delete prototype.finishSeek;
            delete prototype.requestVideoFrameCallback;
            delete prototype.cancelVideoFrameCallback;
        });

        const canvases = el => [...el.shadowRoot.querySelectorAll('canvas')];
        // The time in the video that each frame shows, or null if it isn't drawn.
        const times = el => canvases(el).map(canvas => canvas.width ? pictures.get(canvas) : null);
        const until = check => vi.waitFor(check, { timeout: 3000, interval: 2 });
        // Only the first few seeks finish until release() is called, so that tests don't depend on timing.
        const holdAfter = count => { clip.finishes = count; };
        const release = () => {
            clip.finishes = Infinity;
            held.splice(0).forEach(finish => finish());
        };
        const loaded = el => until(() => expect(el.loaded).toBe(true));

        it('takes evenly spaced frames, from the middle of each interval', async () => {
            const el = mount('src="walk.mp4" video-frames="4" preload');
            expect(el.totalFrames).toBe(4);
            expect(el.fps).toBe(15);
            await loaded(el);
            expect(times(el)).toEqual([0.5, 1.5, 2.5, 3.5]);
            expect(canvases(el).map(canvas => [canvas.width, canvas.height])[0]).toEqual([320, 180]);
            expect(videos).toHaveLength(1);
            expect(videos[0].url).toBe('walk.mp4');
            expect(videos[0].muted).toBe(true);
            // Freed once every frame is drawn.
            expect(videos[0].hasAttribute('src')).toBe(false);
        });

        it('takes a number of frames from each second, and plays at that speed', async () => {
            const el = mount('src="walk.mp4" video-fps="2" preload');
            expect(el.totalFrames).toBe(0);
            expect(el.fps).toBe(2);
            await loaded(el);
            expect(times(el)).toEqual([0.25, 0.75, 1.25, 1.75, 2.25, 2.75, 3.25, 3.75]);
            expect(el.duration).toBe(4);
            el.fps = 10;
            expect(el.fps).toBe(10);
            expect(el.totalFrames).toBe(8);
        });

        it.each([
            ['video-start="1" video-end="3" video-frames="2"', [1.5, 2.5]],
            ['video-start="3" video-end="1" video-frames="2"', [2.5, 1.5]],
            ['video-start="1.5" video-fps="1"', [2, 3]],
            ['video-start="3" video-end="10" video-fps="2"', [3.25, 3.75]],
            ['video-start="9" video-frames="2"', [1, 3]],
            ['video-fps="0.1"', [4]],
            ['video-fps="2" frame-start="7" frame-end="1" frame-step="3"', [3.25, 1.75, 0.25]],
            ['video-frames="4" data-sorting="reverse"', [0.5, 1.5, 2.5, 3.5]]
        ])('applies %s', async (attrs, expected) => {
            const el = mount(`src="walk.mp4" ${attrs} preload`);
            await loaded(el);
            expect(times(el)).toEqual(expected);
            expect(el.totalFrames).toBe(expected.length);
        });

        it('reads the shorthand, which attributes override', async () => {
            const el = mount('src="walk.mp4?v=1[4]"');
            expect([el.videoFrames, el.videoFps, el.videoStart, el.videoEnd]).toEqual([4, null, 0, null]);
            expect(el.totalFrames).toBe(4);
            el.videoFrames = 2;
            expect(el.totalFrames).toBe(2);
            el.videoFrames = null;
            el.videoFps = 12.5;
            el.videoStart = 1;
            el.videoEnd = 3;
            expect([el.videoFrames, el.videoFps, el.videoStart, el.videoEnd]).toEqual([null, 12.5, 1, 3]);
            expect(el.totalFrames).toBe(25);
            el.videoEnd = null;
            expect(el.hasAttribute('video-end')).toBe(false);
            await until(() => expect(videos).toHaveLength(1));
            expect(videos[0].url).toBe('walk.mp4?v=1');
            expect(warn).not.toHaveBeenCalled();
        });

        it('warns about values it cannot use', async () => {
            mount('src="walk.mp4" video-fps="0" video-frames="1.5"');
            await Promise.resolve();
            // One for each value, and one for having nothing left to use.
            expect(warn).toHaveBeenCalledTimes(3);
            warn.mockClear();
            expect(mount('src="walk.mp4" video-fps="12" video-frames="3"').totalFrames).toBe(3);
            await Promise.resolve();
            expect(warn).toHaveBeenCalledTimes(1);
            warn.mockClear();
            mount('src="walk.png" sheet-columns="2" video-fps="12"');
            await Promise.resolve();
            expect(warn).toHaveBeenCalledTimes(1);
        });

        it('only takes the frames it needs', async () => {
            const el = mount('src="walk.mp4" video-frames="40" buffer="3" fps="0.5"');
            await until(() => expect(times(el)[0]).toBe(0.05));
            await new Promise(resolve => setTimeout(resolve, 30));
            expect(times(el).filter(time => time !== null)).toEqual([0.05]);
            el.play();
            await until(() => expect(times(el).filter(time => time !== null)).toHaveLength(4));
            el.pause();
        });

        it('draws overlays after the current frame, nearest first', async () => {
            const el = mount('src="walk.mp4" video-frames="8" onion-before="2" onion-after');
            el.currentFrame = 4;
            await until(() => expect(times(el)).toEqual([null, 0.75, 1.25, 1.75, 2.25, null, null, null]));
            expect(seeks.slice(-4)).toEqual([1.75, 1.25, 2.25, 0.75]);
        });

        it('holds the last picture until the next is drawn', async () => {
            const el = mount('src="walk.mp4" video-frames="4"');
            holdAfter(1);
            await until(() => expect(times(el)).toEqual([0.5, null, null, null]));
            el.currentFrame = 3;
            await nextFrame();
            expect(times(el)).toEqual([0.5, null, 0.5, null]);
            el.currentFrame = 4;
            await nextFrame();
            expect(times(el)).toEqual([0.5, null, null, 0.5]);
            release();
            await until(() => expect(times(el)[3]).toBe(3.5));
            // Frame 3 was already being drawn, so it has been kept.
            expect(times(el)).toEqual([0.5, null, 2.5, 3.5]);
        });

        it('keeps as many frames as there is memory for, dropping those needed last', async () => {
            // Four frames.
            Object.assign(clip, { width: 4096, height: 4096 });
            const el = mount('src="walk.mp4" video-frames="8" loop preload');
            await loaded(el);
            expect(times(el)).toEqual([0.25, 0.75, 1.25, 1.75, null, null, null, null]);
            el.currentFrame = 5;
            await until(() => expect(times(el)).toEqual([0.25, 0.75, 1.25, null, 2.25, null, null, null]));
        });

        it('plays on past the frames it can keep', async () => {
            Object.assign(clip, { width: 4096, height: 4096 });
            const el = mount('src="walk.mp4" video-frames="8" fps="20" autoplay');
            let most = 0;
            el.addEventListener('enterFrame', () => {
                most = Math.max(most, times(el).filter(time => time !== null).length);
            });
            await until(() => expect(el.currentFrame).toBe(8));
            expect(times(el)[7]).toBe(3.75);
            expect(most).toBeLessThanOrEqual(4);
        });

        it('waits for the video before playing, starting from the right end', async () => {
            const el = mount('src="walk.mp4" video-fps="5" fps="50" buffer="0" autoplay reverse');
            const log = [];
            ['buffering', 'buffered', 'ended'].forEach(type => el.addEventListener(type, () => log.push(type)));
            const first = new Promise(resolve => el.addEventListener('stateChanged', () => resolve([el.totalFrames, el.currentFrame])));
            expect(await first).toEqual([20, 20]);
            expect(el.playing).toBe(true);
            await until(() => expect(el.currentFrame).toBeLessThan(18));
            expect(log).not.toContain('ended');
        });

        it('waits for the picture after a seek, ignoring announcements of older ones', async () => {
            clip.pictureDelay = 30;
            clip.stale = [0, 3.99];
            const el = mount('src="walk.mp4" video-frames="2" preload');
            await loaded(el);
            expect(times(el)).toEqual([1, 3]);
        });

        it('opens the video again if a seek gets stuck', async () => {
            vi.useFakeTimers();
            clip.stuck = 2;
            const el = mount('src="walk.mp4" video-frames="2" preload');
            await vi.advanceTimersByTimeAsync(2900);
            expect(videos).toHaveLength(1);
            await vi.advanceTimersByTimeAsync(7000);
            expect(videos).toHaveLength(3);
            expect(el.loaded).toBe(true);
            expect(times(el)).toEqual([1, 3]);
        });

        it('is patient while more of the video arrives', async () => {
            vi.useFakeTimers();
            clip.stuck = 1;
            const el = mount('src="walk.mp4" video-frames="2" preload');
            for(let i = 0; i < 5; i++)
            {
                await vi.advanceTimersByTimeAsync(2000);
                videos[0].dispatchEvent(new Event('progress'));
            }
            expect(videos).toHaveLength(1);
            videos[0].picture = videos[0].time;
            videos[0].dispatchEvent(new Event('seeked'));
            await vi.advanceTimersByTimeAsync(500);
            expect(el.loaded).toBe(true);
        });

        it('downloads the whole video if the server cannot send parts of it', async () => {
            clip.seekableTo = 0;
            const revoke = vi.fn();
            vi.stubGlobal('fetch', vi.fn(async () => ({ blob: async () => new Blob(['']) })));
            vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:walk', revokeObjectURL: revoke }));
            const el = mount('src="walk.mp4" video-frames="2" preload');
            await loaded(el);
            expect(videos.map(video => video.url)).toEqual(['walk.mp4', 'blob:walk']);
            expect(times(el)).toEqual([1, 3]);
            el.removeAttribute('src');
            expect(revoke).toHaveBeenCalledWith('blob:walk');
        });

        it.each([
            ['broken', { broken: true }],
            ['live', { duration: NaN }],
            ['only sound', { width: 0, height: 0 }],
            ['too long', { duration: 1e6, seekableTo: 1e6 }]
        ])('uses the child elements if the video is %s', async (reason, changes) => {
            Object.assign(clip, changes);
            const el = mount('src="walk.mp4" video-fps="12" preload autoplay loop fps="50"', 2);
            await loaded(el);
            expect(el.totalFrames).toBe(2);
            expect(canvases(el)).toEqual([]);
            expect(warn).toHaveBeenCalledTimes(1);
            await until(() => expect(el.currentFrame).toBe(2));
        });

        it('keeps the frames it has if the video fails later', async () => {
            clip.fails = time => time > 2;
            const el = mount('src="walk.mp4" video-frames="4" preload fps="50" autoplay');
            await loaded(el);
            await until(() => expect(el.currentFrame).toBe(4));
            await nextFrame();
            expect(warn).toHaveBeenCalledTimes(1);
            // Holds the last picture there is.
            expect(times(el)).toEqual([0.5, 1.5, null, 1.5]);
        });

        it('only loads the replacement when changed', async () => {
            const el = mount('src="old.mp4" video-frames="4" preload');
            const onLoaded = vi.fn();
            el.addEventListener('loaded', onLoaded);
            holdAfter(1);
            await until(() => expect(seeks).toHaveLength(2));
            release();
            el.src = 'new.mp4';
            el.videoFrames = 2;
            await loaded(el);
            expect(videos.map(video => video.url)).toEqual(['old.mp4', 'new.mp4']);
            expect(videos[0].hasAttribute('src')).toBe(false);
            expect(times(el)).toEqual([1, 3]);
            expect(onLoaded).toHaveBeenCalledTimes(1);
            el.videoFrames = null;
            el.src = 'f[1-3].png';
            expect(el.totalFrames).toBe(3);
            expect(canvases(el)).toEqual([]);
        });

        it('frees the video while removed, but not when moved', async () => {
            const el = mount('src="walk.mp4" video-frames="4" preload');
            const other = document.createElement('div');
            document.body.append(other);
            holdAfter(1);
            await until(() => expect(seeks).toHaveLength(2));
            other.append(el);
            await Promise.resolve();
            expect(videos[0].hasAttribute('src')).toBe(true);
            el.remove();
            await Promise.resolve();
            expect(videos[0].hasAttribute('src')).toBe(false);
            release();
            document.body.append(el);
            await loaded(el);
            expect(videos).toHaveLength(2);
            expect(times(el)).toEqual([0.5, 1.5, 2.5, 3.5]);
            expect(warn).not.toHaveBeenCalled();
        });
    });

    describe('control before playback is ready', () => {
        let finishLoading;

        beforeEach(() => {
            const decoding = new Promise(resolve => { finishLoading = resolve; });
            HTMLImageElement.prototype.decode = () => decoding;
        });

        afterEach(() => {
            document.body.innerHTML = '';
            delete HTMLImageElement.prototype.decode;
        });

        function mountPreload(attrs = '')
        {
            document.body.innerHTML = `<frame-seq src="f[1-5].png" preload ${attrs}></frame-seq>`;
            return document.querySelector('frame-seq');
        }

        async function load(el)
        {
            finishLoading();
            await vi.waitFor(() => expect(el.loaded).toBe(true));
            await Promise.resolve();
        }

        it('keeps playing if played while preloading', async () => {
            const el = mountPreload();
            el.play();
            await load(el);
            expect(el.playing).toBe(true);
        });

        it('keeps the frame if moved while preloading', async () => {
            const el = mountPreload();
            el.currentFrame = 3;
            await load(el);
            expect(el.currentFrame).toBe(3);
            expect(el.stopped).toBe(true);
        });

        it('autoplays after preloading, unless paused or stopped meanwhile', async () => {
            const el = mountPreload('autoplay');
            expect(el.playing).toBe(false);
            await load(el);
            expect(el.playing).toBe(true);

            for (const action of ['pause', 'stop'])
            {
                const other = mountPreload('autoplay');
                other[action]();
                await load(other);
                expect(other.playing).toBe(false);
            }
        });

        it('waits at the start, even if it changes while preloading', async () => {
            const el = mountPreload();
            el.reverse = true;
            await load(el);
            expect(el.currentFrame).toBe(5);
        });

        it('keeps playing if played before being inserted', () => {
            const el = document.createElement('frame-seq');
            el.src = 'f[1-5].png';
            el.play();
            document.body.append(el);
            expect(el.playing).toBe(true);
        });
    });

    describe('buffering', () => {
        // jsdom doesn't load images.
        let pending, decoded, saved;

        beforeEach(() => {
            vi.useFakeTimers();
            pending = new Map();
            decoded = [];
            saved = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'complete');
            Object.defineProperty(HTMLImageElement.prototype, 'complete', {
                configurable: true,
                get() { return !pending.has(this); }
            });
            HTMLImageElement.prototype.decode = function()
            {
                decoded.push(this.getAttribute('src'));
                return new Promise((resolve, reject) => pending.set(this, { resolve, reject }));
            };
        });

        afterEach(() => {
            document.body.innerHTML = '';
            Object.defineProperty(HTMLImageElement.prototype, 'complete', saved);
            delete HTMLImageElement.prototype.decode;
        });

        function mountImages(attrs, count = 6)
        {
            const imgs = Array.from({ length: count }, (_, i) => `<img src="${i + 1}">`).join('');
            document.body.innerHTML = `<frame-seq fps="10" ${attrs}>${imgs}</frame-seq>`;
            const el = document.querySelector('frame-seq');
            el.log = [];
            ['buffering', 'buffered', 'pause', 'ended'].forEach(type =>
                el.addEventListener(type, () => el.log.push(type)));
            return el;
        }

        async function settle(el, frames, outcome = 'resolve')
        {
            for(const frame of frames)
            {
                const img = el.children[frame - 1];
                const request = pending.get(img);
                pending.delete(img);
                request[outcome]();
            }
            await vi.advanceTimersByTimeAsync(0);
        }

        it('reads the buffer size, with a default', () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            const el = mountImages('');
            expect(el.buffer).toBe(10);
            el.setAttribute('buffer', '');
            expect(el.buffer).toBe(10);
            el.buffer = 2.5;
            expect(el.buffer).toBe(2);
            el.buffer = 0;
            expect(el.buffer).toBe(0);
            expect(warn).not.toHaveBeenCalled();
            el.buffer = -1;
            expect(el.buffer).toBe(10);
            expect(warn).toHaveBeenCalledTimes(1);
            warn.mockRestore();
        });

        it('decodes only the upcoming frames, and only during playback', async () => {
            const el = mountImages('buffer="2"');
            expect(decoded).toEqual([]);
            el.play();
            expect(decoded).toEqual(['2', '3']);
            await settle(el, [2, 3]);
            await vi.advanceTimersByTimeAsync(120);
            expect(el.currentFrame).toBe(2);
            expect(decoded).toEqual(['2', '3', '4']);
        });

        it.each([
            ['reverse', ['5', '4', '3']],
            ['loop reverse data-sorting="reverse"', ['2', '3', '4']],
        ])('follows the playback order with %s', (attrs, expected) => {
            mountImages(`buffer="3" ${attrs}`).play();
            expect(decoded).toEqual(expected);
        });

        it('looks past the end when looping or pingponging', () => {
            const el = mountImages('buffer="3" loop');
            el.gotoAndPlay(5);
            expect(decoded).toEqual(['6', '1', '2']);
            el.stop();
            decoded.length = 0;
            const pingpong = mountImages('buffer="3" pingpong');
            pingpong.gotoAndPlay(5);
            expect(decoded).toEqual(['6', '5', '4']);
        });

        it('waits for a full buffer when the next frame is not ready', async () => {
            const el = mountImages('buffer="2"');
            el.play();
            await vi.advanceTimersByTimeAsync(1000);
            expect(el.currentFrame).toBe(1);
            expect(el.buffering).toBe(true);
            expect(el.playing).toBe(true);
            await settle(el, [2]);
            await vi.advanceTimersByTimeAsync(100);
            expect(el.currentFrame).toBe(1);
            await settle(el, [3]);
            await vi.advanceTimersByTimeAsync(20);
            expect(el.currentFrame).toBe(2); // without skipping ahead to catch up
            expect(el.buffering).toBe(false);
            expect(el.log).toEqual(['buffering', 'buffered']);
        });

        it('does not wait for later frames while the next one is ready', async () => {
            const el = mountImages('buffer="3"');
            el.play();
            await settle(el, [2]);
            await vi.advanceTimersByTimeAsync(120);
            expect(el.currentFrame).toBe(2);
            expect(el.log).toEqual([]);
        });

        it('does not wait for frames it has already decoded', async () => {
            const el = mountImages('buffer="1" loop', 3);
            el.play();
            for(const frame of [2, 3, 1])
            {
                await settle(el, [frame]);
                await vi.advanceTimersByTimeAsync(112); // the first 16ms tick past 100ms
            }
            HTMLImageElement.prototype.decode = () => new Promise(() => {});
            pending.clear();
            await vi.advanceTimersByTimeAsync(1000);
            expect(el.log).toEqual([]);
        });

        it('plays on past broken images', async () => {
            const el = mountImages('', 3);
            el.play();
            await settle(el, [2, 3], 'reject');
            await vi.advanceTimersByTimeAsync(500);
            expect(el.log).toEqual(['pause', 'ended']);
        });

        it('never waits when switched off, even part way through a wait', async () => {
            const el = mountImages('', 3);
            el.play();
            await vi.advanceTimersByTimeAsync(200);
            expect(el.buffering).toBe(true);
            el.buffer = 0;
            await vi.advanceTimersByTimeAsync(500);
            expect(el.log).toEqual(['buffering', 'buffered', 'pause', 'ended']);
        });

        it('stops waiting when paused, including from a buffering listener', async () => {
            const el = mountImages('');
            el.addEventListener('buffering', () => el.pause(), { once: true });
            el.play();
            await vi.advanceTimersByTimeAsync(500);
            expect(el.paused).toBe(true);
            expect(el.buffering).toBe(false);
            el.play();
            await vi.advanceTimersByTimeAsync(500);
            expect(el.buffering).toBe(true);
            el.stop();
            expect(el.buffering).toBe(false);
            expect(el.log).toEqual(['buffering', 'pause', 'buffering']);
        });

        it('loads lazy images, which would otherwise stay unloaded while hidden', () => {
            const el = mountImages('buffer="1"');
            // jsdom doesn't reflect the loading attribute.
            [...el.children].forEach(img => { img.loading = 'lazy'; });
            el.play();
            expect([...el.children].slice(0, 3).map(img => img.loading)).toEqual(['lazy', 'eager', 'lazy']);
        });
    });

    describe('onion skinning', () => {
        const visible = el => [...el.children]
            .filter(frame => frame.style.display !== 'none').map(frame => frame.textContent);

        it('shows either neighbour or both, without changing the playhead', async () => {
            const el = mount();
            el.gotoAndPause(3);
            el.onionBefore = 1;
            await nextFrame();
            expect(el.hasAttribute('onion-before')).toBe(true);
            expect(visible(el)).toEqual(['2', '3']);
            el.setAttribute('onion-after', '');
            await nextFrame();
            expect(el.onionAfter).toBe(1);
            expect(visible(el)).toEqual(['2', '3', '4']);
            expect(el.children[2].hasAttribute('inert')).toBe(false);
            el.onionBefore = 0;
            await nextFrame();
            expect(visible(el)).toEqual(['3', '4']);
            el.onionAfter = 0;
            await nextFrame();
            expect(visible(el)).toEqual(['3']);
            expect(el.querySelector('[inert]')).toBeNull();
            expect(el.currentFrame).toBe(3);
            expect(el.paused).toBe(true);
        });

        it('shows the number of frames asked for on each side, marked with their offsets', async () => {
            const el = mount('onion-before="2" onion-after="3"', 9);
            const offsets = () => [...el.children].map(frame => frame.getAttribute('data-frame-seq-onion'));
            const strengths = () => [...el.children].map(frame =>
                Number(frame.style.getPropertyValue('--frame-seq-onion-strength')).toFixed(2));
            el.gotoAndPause(4);
            await nextFrame();
            expect(visible(el)).toEqual(['2', '3', '4', '5', '6', '7']);
            expect(offsets()).toEqual([null, '-2', '-1', null, '1', '2', '3', null, null]);
            expect(strengths()).toEqual(['0.00', '0.50', '1.00', '0.00', '1.00', '0.67', '0.33', '0.00', '0.00']);
            el.currentFrame = 8;
            await nextFrame();
            expect(visible(el)).toEqual(['6', '7', '8', '9']);
            expect(offsets()).toEqual([null, null, null, null, null, '-2', '-1', null, '1']);
            // The same strengths near the end, where there is only room for one after.
            expect(strengths()).toEqual(['0.00', '0.00', '0.00', '0.00', '0.00', '0.50', '1.00', '0.00', '1.00']);
        });

        it('adapts the default opacity to the number of frames asked for, up to the length of the sequence', async () => {
            const replaceSync = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
            const el = mount('onion-before="2"', 5);
            // The number of overlays, and half the number of sides they are on.
            expect(replaceSync.mock.lastCall[0]).toContain('(2 / (1 + 1) + 0.5)');
            el.onionBefore = 1000;
            el.onionAfter = 1000;
            await nextFrame();
            expect(replaceSync.mock.lastCall[0]).toContain('(8 / (1 + 1) + 1)');
            // Moving the playhead doesn't change the opacity.
            replaceSync.mockClear();
            el.currentFrame = 5;
            await nextFrame();
            expect(replaceSync).not.toHaveBeenCalled();
            el.onionBefore = 0;
            el.onionAfter = 0;
            await nextFrame();
            expect(replaceSync.mock.lastCall[0]).toBe('');
            replaceSync.mockRestore();
        });

        it('attaches overlays to the current frame only, as Safari freezes if hidden frames are anchors', async () => {
            const el = mount('onion-before onion-after', 6);
            const anchors = () => [...el.querySelectorAll('[data-frame-seq-onion-anchor]')].map(frame => frame.textContent);
            expect(anchors()).toEqual(['1']);
            el.gotoAndPause(4);
            await nextFrame();
            expect(anchors()).toEqual(['4']);
            const removed = el.children[3];
            removed.remove();
            await nextFrame();
            expect(removed.hasAttribute('data-frame-seq-onion-anchor')).toBe(false);
            expect(anchors()).toEqual(['5']);
            el.onionBefore = 0;
            el.onionAfter = 0;
            await nextFrame();
            expect(anchors()).toEqual([]);
        });

        it('names the parts of generated overlays by side, leaving the parts of nested frames alone', async () => {
            const el = mount('src="walk[1-5].png" onion-before="2" onion-after');
            const parts = () => [...el.shadowRoot.querySelectorAll('img')].map(img => img.getAttribute('part'));
            el.gotoAndPause(3);
            await nextFrame();
            expect(parts()).toEqual(['frame onion-before', 'frame onion-before', 'frame', 'frame onion-after', 'frame']);
            el.nextFrame();
            await nextFrame();
            expect(parts()).toEqual(['frame', 'frame onion-before', 'frame onion-before', 'frame', 'frame onion-after']);
            el.onionBefore = 0;
            el.onionAfter = 0;
            await nextFrame();
            expect(new Set(parts())).toEqual(new Set(['frame']));

            const nested = mount('onion-after', 2);
            nested.children[1].setAttribute('part', 'onion-after');
            nested.nextFrame();
            await nextFrame();
            expect(nested.children[1].getAttribute('part')).toBe('onion-after');
        });

        it('has no limit on the number of frames, other than the length of the sequence', async () => {
            const el = mount('onion-before="1000" onion-after="1000"', 50);
            el.gotoAndPause(20);
            await nextFrame();
            expect(visible(el)).toHaveLength(50);
            expect(el.children[0].getAttribute('data-frame-seq-onion')).toBe('-19');
            expect(el.children[49].getAttribute('data-frame-seq-onion')).toBe('30');
            el.onionBefore = 12;
            el.onionAfter = 0;
            await nextFrame();
            expect(visible(el)).toHaveLength(13);
        });

        it.each([
            [null, 0, false], ['', 1, false], ['0', 0, false], ['3', 3, false], ['2.9', 2, false],
            ['-1', 1, true], ['lots', 1, true], ['Infinity', 1, true],
        ])('reads a count of %o as %i', (value, count, warns) => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            const el = mount();
            for(const [name, property] of [['onion-before', 'onionBefore'], ['onion-after', 'onionAfter']])
            {
                warn.mockClear();
                if(value !== null)
                {
                    el.setAttribute(name, value);
                }
                expect(el[property]).toBe(count);
                expect(warn).toHaveBeenCalledTimes(warns ? 1 : 0);
            }
            warn.mockRestore();
        });

        describe('with onion-loop', () => {
            const offsets = el => [...el.children].map(frame => frame.getAttribute('data-frame-seq-onion'));

            it('carries on past both ends', async () => {
                const el = mount('loop onion-loop onion-before="2" onion-after', 6);
                expect(offsets(el)).toEqual([null, '1', null, null, '-2', '-1']);
                expect(visible(el)).toEqual(['1', '2', '5', '6']);
                expect(el.children[4].style.getPropertyValue('--frame-seq-onion-strength')).toBe('0.5');
                el.currentFrame = 6;
                await nextFrame();
                expect(offsets(el)).toEqual(['1', null, null, '-2', '-1', null]);
                el.currentFrame = 3;
                await nextFrame();
                expect(offsets(el)).toEqual(['-2', '-1', null, '1', null, null]);
            });

            it('follows the frame order', () => {
                const el = mount('loop onion-loop onion-before data-sorting="reverse"');
                expect(visible(el)).toEqual(['1', '5']);
            });

            it('styles generated overlays by the side they are on', () => {
                const el = mount('src="walk[1-4].png" loop onion-loop onion-before onion-after');
                const parts = [...el.shadowRoot.querySelectorAll('img')].map(img => img.getAttribute('part'));
                expect(parts).toEqual(['frame', 'frame onion-after', 'frame', 'frame onion-before']);
            });

            it.each([
                ['onion-before="9" onion-after="9"', 6, [null, '1', '2', '-3', '-2', '-1']],
                ['onion-before="1" onion-after="9"', 6, [null, '1', '2', '3', '4', '-1']],
                ['onion-before="9"', 6, [null, '-5', '-4', '-3', '-2', '-1']],
                ['onion-after="9"', 6, [null, '1', '2', '3', '4', '5']],
                ['onion-before onion-after', 2, [null, '-1']],
                ['onion-before onion-after', 1, [null]],
            ])('shows each frame once, on the nearer side in reach: %s of %i', (attrs, frames, expected) => {
                expect(offsets(mount(`loop onion-loop ${attrs}`, frames))).toEqual(expected);
            });

            it('only applies while looping without pingpong, updating as they change', async () => {
                const el = mount('onion-loop onion-before');
                expect(visible(el)).toEqual(['1']);
                el.loop = true;
                await nextFrame();
                expect(visible(el)).toEqual(['1', '5']);
                el.pingpong = true;
                await nextFrame();
                expect(visible(el)).toEqual(['1']);
                el.pingpong = false;
                await nextFrame();
                expect(visible(el)).toEqual(['1', '5']);
                el.onionLoop = false;
                await nextFrame();
                expect(el.hasAttribute('onion-loop')).toBe(false);
                expect(visible(el)).toEqual(['1']);
                el.onionLoop = true;
                await nextFrame();
                expect(visible(el)).toEqual(['1', '5']);
            });
        });

        it('uses sorted frame numbers and stops at both ends when looping without onion-loop', async () => {
            const el = mount('onion-before onion-after loop data-sorting="reverse"');
            expect(visible(el)).toEqual(['4', '5']);
            expect(el.children[3].hasAttribute('inert')).toBe(true);
            el.currentFrame = 5;
            await nextFrame();
            expect(visible(el)).toEqual(['1', '2']);
            expect(el.children[1].hasAttribute('inert')).toBe(true);
        });

        it('cleans up generated and slotted overlays when switching sources', () => {
            const el = mount('onion-after');
            const neighbour = el.children[1];
            el.src = 'walk[1-3].png';
            expect(neighbour.hasAttribute('inert')).toBe(false);
            const images = el.shadowRoot.querySelectorAll('img');
            expect([...images].map(img => img.style.display)).toEqual(['', '', 'none']);
            expect(images[1].hasAttribute('inert')).toBe(true);
            el.removeAttribute('src');
            expect(images[1].hasAttribute('inert')).toBe(false);
            expect(neighbour.hasAttribute('inert')).toBe(true);
        });

        it('removes overlay state when the last frames are removed', async () => {
            const el = mount('onion-before onion-after', 2);
            const overlay = el.children[1];
            expect(overlay.hasAttribute('inert')).toBe(true);
            el.replaceChildren();
            await nextFrame();
            expect(overlay.hasAttribute('inert')).toBe(false);
            expect(overlay.hasAttribute('data-frame-seq-onion')).toBe(false);
            el.append(overlay);
            await nextFrame();
            expect(visible(el)).toEqual(['2']);
            expect(overlay.hasAttribute('inert')).toBe(false);
        });

        it('leaves author styles and existing inert attributes intact', async () => {
            const el = mount();
            const frame = el.children[1];
            frame.style.opacity = '0.8';
            frame.setAttribute('inert', '');
            el.onionAfter = 1;
            await nextFrame();
            el.nextFrame();
            await nextFrame();
            expect(frame.style.opacity).toBe('0.8');
            expect(frame.hasAttribute('inert')).toBe(true);
            const overlay = el.children[2];
            expect(overlay.hasAttribute('inert')).toBe(true);
            overlay.remove();
            await nextFrame();
            expect(overlay.hasAttribute('inert')).toBe(false);
            const next = el.children[2];
            el.remove();
            expect(next.hasAttribute('inert')).toBe(false);
        });
    });

    describe('onion-background', () => {
        const group = (el, side) => el.shadowRoot.querySelector(`.onion.${side}`);
        const slotted = (el, side) => group(el, side).querySelector('slot').assignedElements().map(frame => frame.textContent);
        const styles = el => el.shadowRoot.adoptedStyleSheets
            .flatMap(sheet => [...sheet.cssRules]).map(rule => rule.cssText).join('\n');

        it('leaves overlays where they are unless it is set', () => {
            const el = mount('onion-before onion-after');
            expect(el.onionBackground).toBeNull();
            expect(el.querySelector('[slot]')).toBeNull();
            expect(group(el, 'before').hidden).toBe(true);
            expect(group(el, 'after').hidden).toBe(true);
        });

        it('groups nested overlays by side, without changing the frames or their order', async () => {
            const el = mount('onion-background="light" onion-before="2" onion-after');
            const children = [...el.children];
            el.gotoAndPause(3);
            await nextFrame();
            expect(slotted(el, 'before')).toEqual(['1', '2']);
            expect(slotted(el, 'after')).toEqual(['4']);
            expect(el.totalFrames).toBe(5);
            el.gotoAndPause(4);
            await nextFrame();
            expect(slotted(el, 'before')).toEqual(['2', '3']);
            expect(slotted(el, 'after')).toEqual(['5']);
            expect(el.children[0].hasAttribute('slot')).toBe(false);
            expect([...el.children]).toEqual(children);
            el.gotoAndPause(5);
            await nextFrame();
            expect(group(el, 'before').hidden).toBe(false);
            expect(group(el, 'after').hidden).toBe(true);
        });

        it('groups generated overlays by side, keeping their parts', async () => {
            const el = mount('src="walk[1-5].png" onion-background="dark" onion-before onion-after');
            const images = side => [...group(el, side).querySelectorAll('img')].map(img => `${img.getAttribute('src')} ${img.part}`);
            el.gotoAndPause(3);
            await nextFrame();
            expect(images('before')).toEqual(['walk2.png frame onion-before']);
            expect(images('after')).toEqual(['walk4.png frame onion-after']);
            el.gotoAndPause(4);
            await nextFrame();
            expect(images('before')).toEqual(['walk3.png frame onion-before']);
            expect(images('after')).toEqual(['walk5.png frame onion-after']);
            expect(el.shadowRoot.querySelectorAll('img')).toHaveLength(5);
            el.src = 'run[1-2].png';
            expect(el.shadowRoot.querySelectorAll('img')).toHaveLength(2);
            expect(images('before')).toEqual(['run1.png frame onion-before']);
        });

        it('follows frame order and onion-loop', () => {
            const el = mount('onion-background="light" onion-before onion-after loop onion-loop data-sorting="reverse"');
            expect(slotted(el, 'before')).toEqual(['1']);
            expect(slotted(el, 'after')).toEqual(['4']);
        });

        it('settles after moving overlays, but still notices frames being added and removed', async () => {
            const el = mount('onion-background="light" onion-before onion-after', 3);
            await nextFrame();
            const entered = vi.fn();
            el.addEventListener('enterFrame', entered);
            el.nextFrame();
            for(let i = 0; i < 5; i++)
            {
                await nextFrame();
            }
            expect(entered).toHaveBeenCalledTimes(1);
            const overlay = el.children[2];
            overlay.remove();
            await nextFrame();
            expect(overlay.hasAttribute('slot')).toBe(false);
            expect(overlay.hasAttribute('inert')).toBe(false);
            expect(el.totalFrames).toBe(2);
            expect(group(el, 'after').hidden).toBe(true);
            el.append(overlay);
            await nextFrame();
            expect(slotted(el, 'after')).toEqual(['3']);
        });

        it("ignores children the page has given a slot, and doesn't take it from them", async () => {
            const el = mount('onion-background="light" onion-after', 3);
            const other = document.createElement('p');
            other.slot = 'caption';
            el.prepend(other);
            await nextFrame();
            expect(el.totalFrames).toBe(3);
            expect(other.slot).toBe('caption');
            expect(slotted(el, 'after')).toEqual(['2']);
        });

        it('returns the frames when turned off, disconnected or replaced by src', async () => {
            const el = mount('onion-background="light" onion-after');
            const moved = () => el.querySelectorAll('[slot]').length;
            expect(moved()).toBe(1);
            el.onionBackground = null;
            await nextFrame();
            expect(el.hasAttribute('onion-background')).toBe(false);
            expect(moved()).toBe(0);
            expect(group(el, 'after').hidden).toBe(true);
            el.onionBackground = 'dark';
            await nextFrame();
            expect(moved()).toBe(1);
            el.src = 'walk[1-3].png';
            expect(moved()).toBe(0);
            el.removeAttribute('src');
            expect(moved()).toBe(1);
            el.remove();
            expect(moved()).toBe(0);
            document.body.append(el);
            expect(moved()).toBe(1);
        });

        it('blends and tints to suit the background, with stronger overlays', async () => {
            const replaceSync = vi.spyOn(CSSStyleSheet.prototype, 'replaceSync');
            const el = mount('onion-after');
            expect(replaceSync.mock.lastCall[0]).toContain('min(0.25, 1.1 / ');
            expect(replaceSync.mock.lastCall[0]).not.toContain('--frame-seq-onion-tint');
            el.onionBackground = 'light';
            await nextFrame();
            const light = replaceSync.mock.lastCall[0];
            expect(light).toContain('min(0.5, 2.2 / ');
            expect(light).toMatch(/mix-blend-mode: multiply;\s+background: #fff/);
            expect(light).toContain('var(--frame-seq-onion-tint-after, #000)');
            el.onionBackground = 'dark';
            await nextFrame();
            const dark = replaceSync.mock.lastCall[0];
            expect(dark).toMatch(/mix-blend-mode: screen;\s+background: #000/);
            expect(dark).toContain('var(--frame-seq-onion-tint-before, #fff)');
            replaceSync.mockRestore();
            expect(styles(el)).toContain('.onion');
        });

        it.each([['light', 'light'], [' DARK ', 'dark'], ['', null], ['green', null], ['constructor', null]])('reads %o as %o', (value, expected) => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            const el = mount();
            el.setAttribute('onion-background', value);
            expect(el.onionBackground).toBe(expected);
            expect(warn).toHaveBeenCalledTimes(expected ? 0 : 1);
            warn.mockRestore();
        });
    });

    describe('sizing', () => {
        // jsdom has no layout, so check the styles the element generates.
        const styles = el => el.shadowRoot.adoptedStyleSheets
            .flatMap(sheet => [...sheet.cssRules]).map(rule => rule.cssText).join(' ');

        it('leaves frames alone without a size or fit', () => {
            expect(styles(mount())).toBe('');
        });

        it.each([
            ['width="320"', /width: 320px/],
            ['height=" 24.5px "', /height: 24\.5px/],
            ['width="50%"', /width: 50%/],
        ])('sizes itself with %s', (attrs, expected) => {
            const css = styles(mount(attrs));
            expect(css).toMatch(expected);
            expect(css).toContain('object-fit: contain');
        });

        it('takes its proportions from a width and height in pixels', () => {
            expect(styles(mount('width="320" height="240PX"'))).toMatch(/aspect-ratio: 320 \/ 240/);
        });

        it.each(['width="320"', 'height="240"', 'width="100%" height="240"', 'width="50%" height="50%"', 'fit="cover"'])(
            'has no proportions of its own with %s', attrs => {
                expect(styles(mount(attrs))).not.toContain('aspect-ratio');
            });

        it('goes back to the natural size when the attributes are removed', () => {
            const el = mount('width="320" fit="cover"');
            el.removeAttribute('width');
            expect(styles(el)).not.toContain('320px');
            expect(styles(el)).toContain('object-fit: cover');
            el.removeAttribute('fit');
            expect(styles(el)).toBe('');
        });

        it('applies fit, warning about unknown values', () => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            const el = mount('width="320"');
            expect(el.fit).toBe('contain');
            el.fit = 'COVER';
            expect(el.fit).toBe('cover');
            expect(styles(el)).toContain('object-fit: cover');
            expect(warn).not.toHaveBeenCalled();
            el.fit = 'squash';
            expect(el.fit).toBe('contain');
            expect(styles(el)).toContain('object-fit: contain');
            expect(warn).toHaveBeenCalledTimes(1);
            warn.mockRestore();
        });

        it.each(['auto', '-5', '10em', '1px; color: red', ''])('warns about and ignores the size "%s"', value => {
            const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
            const el = mount();
            el.width = value;
            expect(styles(el)).toBe('');
            expect(warn).toHaveBeenCalledTimes(1);
            warn.mockRestore();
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
