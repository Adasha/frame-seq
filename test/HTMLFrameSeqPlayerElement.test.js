import { afterEach, beforeAll, describe, expect, it } from 'vitest';

beforeAll(async () => {
    await import('../src/HTMLFrameSeqPlayerElement.js');
});

afterEach(() => {
    document.body.innerHTML = '';
});

function mount(attrs = '', frames = 5)
{
    const spans = '<span></span>'.repeat(frames);
    document.body.innerHTML = `<frame-seq-player><frame-seq ${attrs}>${spans}</frame-seq></frame-seq-player>`;
    const player = document.querySelector('frame-seq-player');
    const part = name => player.shadowRoot.querySelector(`[part~=${name}]`);
    return {
        player,
        seq: player.querySelector('frame-seq'),
        play: part('play-button'),
        stop: part('stop-button'),
        prev: part('prev-button'),
        next: part('next-button'),
        loop: part('loop-button'),
        scrubber: part('scrubber'),
        counter: part('counter'),
        advanced: part('advanced'),
        fps: part('fps'),
        part,
    };
}

function drag(scrubber, value)
{
    scrubber.value = String(value);
    scrubber.dispatchEvent(new Event('input'));
}

function nextFrame()
{
    return new Promise(resolve => requestAnimationFrame(() => resolve()));
}

describe('<frame-seq-player>', () => {
    it('registers both elements', () => {
        expect(customElements.get('frame-seq')).toBeDefined();
        expect(customElements.get('frame-seq-player')).toBeDefined();
    });

    it('toggles playback and follows the state', () => {
        const { seq, play } = mount('loop');
        expect(play.getAttribute('aria-label')).toBe('Play');
        play.click();
        expect(seq.playing).toBe(true);
        expect(play.getAttribute('aria-label')).toBe('Pause');
        play.click();
        expect(seq.paused).toBe(true);
        seq.play();
        expect(play.getAttribute('aria-label')).toBe('Pause');
    });

    it('plays from the current frame, or from the start when at the end', () => {
        const { seq, play } = mount();
        seq.gotoAndPause(3);
        play.click();
        expect(seq.currentFrame).toBe(3);
        seq.gotoAndPause(5);
        play.click();
        expect(seq.currentFrame).toBe(1);
        seq.reverse = true;
        seq.gotoAndPause(1);
        play.click();
        expect(seq.currentFrame).toBe(5);
    });

    it('steps, pausing playback, and stops', () => {
        const { seq, prev, next, stop } = mount('autoplay loop');
        next.click();
        expect(seq.paused).toBe(true);
        expect(seq.currentFrame).toBe(2);
        prev.click();
        expect(seq.currentFrame).toBe(1);
        next.click();
        stop.click();
        expect(seq.stopped).toBe(true);
        expect(seq.currentFrame).toBe(1);
    });

    it('toggles looping and follows the attribute', () => {
        const { seq, loop } = mount();
        loop.click();
        expect(seq.loop).toBe(true);
        expect(loop.getAttribute('aria-pressed')).toBe('true');
        seq.loop = false;
        expect(loop.getAttribute('aria-pressed')).toBe('false');
    });

    it('shows the advanced controls only when asked', () => {
        const { player, advanced } = mount();
        expect(advanced.hidden).toBe(true);
        player.advanced = true;
        expect(player.hasAttribute('advanced')).toBe(true);
        expect(advanced.hidden).toBe(false);
        player.removeAttribute('advanced');
        expect(advanced.hidden).toBe(true);
    });

    it('skips to the first and last frames, pausing playback', () => {
        const { seq, part } = mount('autoplay loop reverse');
        part('first-button').click();
        expect(seq.currentFrame).toBe(1);
        expect(seq.paused).toBe(true);
        part('last-button').click();
        expect(seq.currentFrame).toBe(5);
    });

    it.each(['before', 'after'])('toggles the onion skin %s the current frame', direction => {
        const { seq, part, advanced } = mount();
        const button = part(`onion-${direction}-button`);
        expect(advanced.contains(button)).toBe(true);
        // Kept together when the row wraps.
        expect(button.parentElement).toBe(part('onion-before-button').parentElement);
        expect(button.parentElement).not.toBe(advanced);
        expect(button.getAttribute('aria-pressed')).toBe('false');
        button.click();
        expect(seq.hasAttribute(`onion-${direction}`)).toBe(true);
        expect(button.getAttribute('aria-pressed')).toBe('true');
        seq.removeAttribute(`onion-${direction}`);
        expect(button.getAttribute('aria-pressed')).toBe('false');
    });

    it.each(['before', 'after'])('turns the onion skin %s back on with the same number of frames', direction => {
        const { player, seq, part } = mount(`onion-${direction}="3"`);
        const property = direction === 'before' ? 'onionBefore' : 'onionAfter';
        const button = part(`onion-${direction}-button`);
        expect(button.getAttribute('aria-pressed')).toBe('true');
        button.click();
        expect(seq[property]).toBe(0);
        expect(button.getAttribute('aria-pressed')).toBe('false');
        button.click();
        expect(seq[property]).toBe(3);
        // A different animation doesn't inherit the count.
        const other = document.createElement('frame-seq');
        other.append(document.createElement('span'));
        seq.remove();
        player.append(other);
        player.shadowRoot.querySelector('slot').dispatchEvent(new Event('slotchange'));
        button.click();
        expect(other[property]).toBe(1);
    });

    it('toggles onion skin looping, only while looping without pingpong', () => {
        const { seq, part } = mount('loop');
        const button = part('onion-loop-button');
        expect(button.disabled).toBe(false);
        button.click();
        expect(seq.onionLoop).toBe(true);
        expect(button.getAttribute('aria-pressed')).toBe('true');
        seq.pingpong = true;
        expect(button.disabled).toBe(true);
        seq.pingpong = false;
        expect(button.disabled).toBe(false);
        seq.loop = false;
        expect(button.disabled).toBe(true);
        expect(seq.onionLoop).toBe(true);
    });

    it.each(['reverse', 'pingpong'])('toggles %s and follows the attribute', property => {
        const { seq, part } = mount();
        const button = part(`${property}-button`);
        button.click();
        expect(seq[property]).toBe(true);
        expect(button.getAttribute('aria-pressed')).toBe('true');
        seq[property] = false;
        expect(button.getAttribute('aria-pressed')).toBe('false');
    });

    it('sets the frame rate and follows the attribute', () => {
        const { seq, fps } = mount('fps="12"');
        expect(fps.value).toBe('12');
        fps.value = '23.976';
        fps.dispatchEvent(new Event('change'));
        expect(seq.fps).toBe(23.976);
        seq.fps = 8;
        expect(fps.value).toBe('8');
    });

    it.each(['', '0', '-5'])('goes back to the current frame rate if given "%s"', value => {
        const { seq, fps } = mount('fps="12"');
        fps.value = value;
        fps.dispatchEvent(new Event('change'));
        expect(seq.fps).toBe(12);
        expect(fps.value).toBe('12');
    });

    it('does not overwrite a frame rate being typed during playback', async () => {
        const { seq, fps } = mount('fps="12" autoplay loop');
        fps.value = '2';
        seq.currentFrame = 3;
        await nextFrame();
        expect(fps.value).toBe('2');
    });

    it('shows the position', async () => {
        const { seq, scrubber, counter } = mount();
        seq.currentFrame = 4;
        await nextFrame();
        expect(scrubber.value).toBe('4');
        expect(scrubber.max).toBe('5');
        expect(scrubber.getAttribute('aria-valuetext')).toBe('Frame 4 of 5');
        expect(counter.value).toBe('4 / 5');
    });

    it.each(['change', 'pointerup'])('holds playback while scrubbing until %s', type => {
        const { seq, scrubber, play } = mount('autoplay loop');
        drag(scrubber, 3);
        expect(seq.currentFrame).toBe(3);
        expect(seq.playing).toBe(false);
        expect(play.getAttribute('aria-label')).toBe('Pause');
        drag(scrubber, 4);
        (type === 'change' ? scrubber : window).dispatchEvent(new Event(type));
        expect(seq.playing).toBe(true);
        expect(seq.currentFrame).toBe(4);
    });

    it('does not start again when the scrubber is let go at the end', () => {
        const { seq, scrubber } = mount('autoplay');
        drag(scrubber, 5);
        scrubber.dispatchEvent(new Event('change'));
        expect(seq.currentFrame).toBe(5);
    });

    it('stays paused after scrubbing while paused', () => {
        const { seq, scrubber } = mount();
        drag(scrubber, 3);
        scrubber.dispatchEvent(new Event('change'));
        expect(seq.playing).toBe(false);
        expect(seq.currentFrame).toBe(3);
    });

    it('follows a replaced <frame-seq>, and disables the controls without one', async () => {
        const { player, seq, play, counter } = mount();
        seq.remove();
        await nextFrame();
        expect(play.disabled).toBe(true);
        player.innerHTML = '<frame-seq><i></i><i></i></frame-seq>';
        await nextFrame();
        expect(play.disabled).toBe(false);
        expect(counter.value).toBe('1 / 2');
    });

    it('keeps working after being moved', () => {
        const { player, seq, play } = mount();
        document.body.append(document.createElement('div'));
        document.body.lastChild.append(player);
        play.click();
        expect(seq.playing).toBe(true);
        expect(play.getAttribute('aria-label')).toBe('Pause');
    });
});
