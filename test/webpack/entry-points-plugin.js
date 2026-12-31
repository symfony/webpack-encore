/*
 * This file is part of the Symfony Webpack Encore package.
 *
 * (c) Fabien Potencier <fabien@symfony.com>
 *
 * For the full copyright and license information, please view the LICENSE
 * file that was distributed with this source code.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';

import { describe, it, expect, afterEach } from 'vitest';

import { EntryPointsPlugin } from '../../lib/webpack/entry-points-plugin.ts';

describe('EntryPointsPlugin', function () {
    let tmpDir;

    afterEach(function () {
        if (tmpDir) {
            fs.rmSync(tmpDir, { recursive: true, force: true });
            tmpDir = undefined;
        }
    });

    function runPlugin(entrypoints, { publicPath = '/build', integrityAlgorithms = [] } = {}) {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'encore-entrypoints-'));

        const plugin = new EntryPointsPlugin({
            publicPath,
            outputPath: tmpDir,
            integrityAlgorithms,
        });

        const compilation = {
            getStats: () => ({
                toJson: () => ({
                    entrypoints,
                }),
            }),
        };

        let done = false;
        const compiler = {
            hooks: {
                afterEmit: {
                    tapAsync: (_opts, cb) => {
                        cb(compilation, () => {
                            done = true;
                        });
                    },
                },
            },
        };

        plugin.apply(compiler);
        expect(done).toBe(true);

        return JSON.parse(fs.readFileSync(path.join(tmpDir, 'entrypoints.json'), 'utf8'));
    }

    it('groups assets by extension without query strings', function () {
        const manifest = runPlugin({
            app: {
                assets: [{ name: 'runtime.js' }, { name: 'app.js' }, { name: 'app.css' }],
            },
        });

        expect(manifest).toEqual({
            entrypoints: {
                app: {
                    js: ['/build/runtime.js', '/build/app.js'],
                    css: ['/build/app.css'],
                },
            },
        });
    });

    it('groups assets by extension when query strings contain dots and preserves full URLs', function () {
        const manifest = runPlugin({
            app: {
                assets: [
                    { name: 'runtime.js?v=1.2.3' },
                    { name: 'app.js?v=1.2.3' },
                    { name: 'app.css?v=1.2.3' },
                ],
            },
            styles: {
                assets: [{ name: 'styles.css?v=1.2.3' }],
            },
        });

        expect(manifest).toEqual({
            entrypoints: {
                app: {
                    js: ['/build/runtime.js?v=1.2.3', '/build/app.js?v=1.2.3'],
                    css: ['/build/app.css?v=1.2.3'],
                },
                styles: {
                    css: ['/build/styles.css?v=1.2.3'],
                },
            },
        });
    });
});
