import { readFileSync } from 'node:fs';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ELEMENTS } from '../metadata/elements.js';

const docs = ['reference.md', 'player.md'].map(file => readFileSync(`docs/${file}`, 'utf8')).join('\n');

beforeAll(async () => {
    await import('../src/HTMLFrameSeqPlayerElement.js');
});

afterEach(() => {
    vi.restoreAllMocks();
});

describe.each(Object.entries(ELEMENTS))('metadata for <%s>', (tag, { attributes }) => {
    // If this fails, add the attribute to metadata/elements.js.
    it('describes every observed attribute, and no others', () => {
        const { observedAttributes } = customElements.get(tag);
        expect(Object.keys(attributes).sort()).toEqual([...observedAttributes].sort());
    });

    it.each(Object.entries(attributes))('has valid details for %s', (name, info) => {
        expect(info.description).toMatch(/\.$/);
        expect(['string', 'number', 'boolean', 'enum']).toContain(info.type);
        expect(Boolean(info.values)).toBe(info.type === 'enum');
        // Also in the docs.
        expect(docs).toContain(`\`${name}\``);
    });

    it.each(Object.entries(attributes).filter(([, info]) => info.values || info.default !== undefined))('lists values that work for %s', (name, info) => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const el = document.createElement(tag);
        const property = name.startsWith('data-') ? null : name.replace(/-./g, match => match[1].toUpperCase());
        if(info.default !== undefined && property)
        {
            expect(String(el[property])).toBe(info.default);
        }
        for(const value of [...Object.keys(info.values ?? {}), info.default].filter(value => value !== undefined))
        {
            el.setAttribute(name, value);
            expect(warn).not.toHaveBeenCalled();
            if(property)
            {
                expect(String(el[property])).toBe(value);
            }
        }
        if(info.values)
        {
            el.setAttribute(name, 'unknown-value');
            expect(warn).toHaveBeenCalled();
        }
    });
});

describe('metadata links', () => {
    const sections = Object.values(ELEMENTS).flatMap(element => [element.docs, ...Object.values(element.attributes).map(info => info.docs)]);

    it.each([...new Set(sections)])('%s exists', section => {
        const [file, anchor] = section.split('#');
        const headings = [...readFileSync(`docs/${file}`, 'utf8').matchAll(/^#+ (.+)$/gm)].map(([, text]) => text.toLowerCase().replaceAll(' ', '-'));
        expect(headings.length).toBeGreaterThan(0);
        if(anchor)
        {
            expect(headings).toContain(anchor);
        }
    });
});
