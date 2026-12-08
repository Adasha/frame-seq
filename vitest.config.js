import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        environment: 'jsdom',
        environmentOptions: {
            jsdom: { pretendToBeVisual: true }, // enables requestAnimationFrame
        },
        include: ['test/**/*.test.js'],
    },
});
