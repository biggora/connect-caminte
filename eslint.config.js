/**
 * ESLint configuration
 *
 * The rules are the ones of the caminte package: ES2015 and later in new
 * code, strict equality, curly braces around every block, no eval. Layout
 * is left to Prettier.
 */

const js = require('@eslint/js');
const globals = require('globals');

const language = {
    ecmaVersion: 2022,
    sourceType: 'commonjs',
    globals: Object.assign({}, globals.node)
};

const rules = {
    // Possible errors
    'no-console': 'off',
    'no-unused-vars': ['warn', {
        argsIgnorePattern: '^_',
        varsIgnorePattern: '^_',
        caughtErrorsIgnorePattern: '^_'
    }],

    // Best practices
    'curly': ['error', 'all'],
    'eqeqeq': ['error', 'always', { null: 'ignore' }],
    'no-eval': 'error',
    'no-implied-eval': 'error',
    'no-new-func': 'error',
    'no-throw-literal': 'error',
    'no-extend-native': 'error',

    // Variables and ES2015. `var` is what most of the older code is
    // written with; `prefer-const` stays a warning
    'no-var': 'off',
    'prefer-const': 'warn',
    'no-duplicate-imports': 'error'
};

module.exports = [
    {
        ignores: [
            'node_modules/',
            'coverage/',
            '.nyc_output/',
            'dist/'
        ]
    },

    js.configs.recommended,

    { languageOptions: language, rules: rules },

    {
        // the executables have no file extension, so each is named
        files: ['bin/caminte', 'bin/cjs'],
        languageOptions: language,
        rules: rules
    },

    {
        // tests run the way Mocha and Should describe them
        files: ['test/**/*.js'],
        languageOptions: {
            sourceType: 'script',
            globals: Object.assign({}, globals.node, globals.mocha)
        },
        rules: {
            'no-unused-vars': 'off',
            'no-var': 'off',
            'no-redeclare': ['error', { builtinGlobals: false }]
        }
    }
];
