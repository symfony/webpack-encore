/*
 * This file is part of the Symfony Webpack Encore package.
 *
 * (c) Fabien Potencier <fabien@symfony.com>
 *
 * For the full copyright and license information, please view the LICENSE
 * file that was distributed with this source code.
 */

import { describe, it, expect, vi } from 'vitest';

import DeleteUnusedEntriesJSPlugin from '../../lib/webpack/delete-unused-entries-js-plugin.ts';

function runPlugin(entriesToDelete, chunks) {
    const plugin = new DeleteUnusedEntriesJSPlugin(entriesToDelete);
    const deletedAssets = [];

    const compilation = {
        chunks,
        deleteAsset: vi.fn((filename) => {
            deletedAssets.push(filename);
        }),
        hooks: {
            additionalAssets: {
                tap: (_name, cb) => cb(),
            },
        },
    };

    const compiler = {
        hooks: {
            compilation: {
                tap: (_name, cb) => cb(compilation),
            },
        },
    };

    plugin.apply(compiler);

    return deletedAssets;
}

describe('DeleteUnusedEntriesJSPlugin', function () {
    it('deletes unused JS files for style entries without query strings', function () {
        const chunk = {
            name: 'styles',
            files: new Set(['styles.js', 'styles.css']),
            auxiliaryFiles: new Set(['styles.js.map', 'styles.css.map']),
        };

        const deletedAssets = runPlugin(['styles'], [chunk]);

        expect(deletedAssets).toEqual(['styles.js', 'styles.js.map']);
        expect(Array.from(chunk.files)).toEqual(['styles.css']);
        expect(Array.from(chunk.auxiliaryFiles)).toEqual(['styles.css.map']);
    });

    it('deletes unused JS files and source maps when query strings contain dots', function () {
        const chunk = {
            name: 'styles',
            files: new Set(['styles.js?v=1.2.3', 'styles.css?v=1.2.3']),
            auxiliaryFiles: new Set(['styles.js.map?v=1.2.3', 'styles.css.map?v=1.2.3']),
        };

        const deletedAssets = runPlugin(['styles'], [chunk]);

        expect(deletedAssets).toEqual(['styles.js?v=1.2.3', 'styles.js.map?v=1.2.3']);
        expect(Array.from(chunk.files)).toEqual(['styles.css?v=1.2.3']);
        expect(Array.from(chunk.auxiliaryFiles)).toEqual(['styles.css.map?v=1.2.3']);
    });

    it('does not treat a CSS file with .js in its query string as a JS file', function () {
        const chunk = {
            name: 'styles',
            files: new Set(['styles.js?v=1.2.3', 'styles.css?ref=foo.js']),
            auxiliaryFiles: new Set(),
        };

        const deletedAssets = runPlugin(['styles'], [chunk]);

        expect(deletedAssets).toEqual(['styles.js?v=1.2.3']);
        expect(Array.from(chunk.files)).toEqual(['styles.css?ref=foo.js']);
    });
});
