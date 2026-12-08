import js from '@eslint/js';
import globals from 'globals';

export default [
    { ignores: ['dist/', 'docs/', 'coverage/'] },
    js.configs.recommended,
    {
        files: ['src/**/*.js'],
        languageOptions: { globals: globals.browser },
        rules: {
            // Lifecycle callbacks have fixed signatures; unused params are expected.
            'no-unused-vars': ['error', { args: 'none' }],
            // Surfaced but not blocking: placeholders for features still to come.
            'no-unused-private-class-members': 'warn',
            'no-extra-boolean-cast': 'warn',
        },
    },
    {
        files: ['test/**/*.js'],
        languageOptions: { globals: { ...globals.browser, ...globals.node } },
    },
];
