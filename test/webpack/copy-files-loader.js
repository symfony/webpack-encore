/*
 * This file is part of the Symfony Webpack Encore package.
 *
 * (c) Fabien Potencier <fabien@symfony.com>
 *
 * For the full copyright and license information, please view the LICENSE
 * file that was distributed with this source code.
 */

import crypto from 'crypto';
import path from 'path';

import { describe, it, expect, vi } from 'vitest';

import copyFilesLoader from '../../lib/webpack/copy-files-loader.ts';

function runLoader({ resourcePath, context, filename, source = Buffer.from('file-content') }) {
    const emitFile = vi.fn();
    const loaderContext = {
        resourcePath,
        rootContext: context,
        getOptions: () => ({
            context,
            filename,
            regExp: /.*/,
            patternSource: '',
            patternFlags: '',
        }),
        utils: {
            createHash: () => crypto.createHash('md5'),
        },
        emitFile,
    };

    const result = copyFilesLoader.call(loaderContext, source);
    const emittedPath = emitFile.mock.calls[0]?.[0];

    return { result, emittedPath, emitFile };
}

describe('copy-files-loader', function () {
    const context = path.resolve('/app/assets');

    it('interpolates standard placeholders', function () {
        const source = Buffer.from('hello');
        const expectedHash = crypto.createHash('md5').update(source).digest('hex');

        const { emittedPath } = runLoader({
            context,
            resourcePath: path.join(context, 'images', 'logo.png'),
            filename: '[path][name].[hash:8].[ext]',
            source,
        });

        expect(emittedPath).toBe(`images/logo.${expectedHash.slice(0, 8)}.png`);
    });

    it('interpolates files directly in context with empty relative path', function () {
        const { emittedPath } = runLoader({
            context,
            resourcePath: path.join(context, 'logo.png'),
            filename: '[path][name].[ext]',
        });

        expect(emittedPath).toBe('logo.png');
    });

    it('preserves $ replacement patterns in filenames and paths', function () {
        const { emittedPath } = runLoader({
            context,
            resourcePath: path.join(context, 'dir_$&_$$1', 'price_$&_$$100.png'),
            filename: '[path][name].[ext]',
        });

        expect(emittedPath).toBe('dir_$&_$$1/price_$&_$$100.png');
    });

    it('does not expand [name], [ext] and [path] inside filenames or directory names', function () {
        const { emittedPath } = runLoader({
            context,
            resourcePath: path.join(context, 'dir_[name]', 'file_[ext]_[path].png'),
            filename: '[path][name].[ext]',
        });

        expect(emittedPath).toBe('dir_[name]/file_[ext]_[path].png');
    });

    it('replaces hash placeholders inside filenames', function () {
        const source = Buffer.from('hello');
        const expectedHash = crypto.createHash('md5').update(source).digest('hex');

        const { emittedPath } = runLoader({
            context,
            resourcePath: path.join(context, 'file_[hash:8]_[contenthash].png'),
            filename: '[path][name].[ext]',
            source,
        });

        expect(emittedPath).toBe(`file_${expectedHash.slice(0, 8)}_${expectedHash}.png`);
    });

    it('preserves double dots inside directory names', function () {
        const { emittedPath } = runLoader({
            context,
            resourcePath: path.join(context, 'icons..old', '..leading', 'trailing..', 'logo.png'),
            filename: '[path][name].[ext]',
        });

        expect(emittedPath).toBe('icons..old/..leading/trailing../logo.png');
    });

    it('replaces parent directory traversal segments with underscores', function () {
        const { emittedPath } = runLoader({
            context,
            resourcePath: path.resolve(context, '..', '..', 'shared', 'logo.png'),
            filename: '[path][name].[ext]',
        });

        expect(emittedPath).toBe('_/_/shared/logo.png');
    });
});
