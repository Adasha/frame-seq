import js from '@eslint/js';
import globals from 'globals';

export default [
    { ignores: ['dist/', 'docs/api/', 'coverage/'] },
    js.configs.recommended,
    {
        files: ['src/**/*.js'],
        languageOptions: { globals: globals.browser },
        rules: {
            // Lifecycle callbacks have fixed signatures; unused params are expected.
            'no-unused-vars': ['error', { args: 'none' }],
        },
    },
    {
        files: ['metadata/**/*.js'],
        languageOptions: { globals: globals.node },
    },
    {
        files: ['test/**/*.js'],
        languageOptions: { globals: { ...globals.browser, ...globals.node } },
    },
];
