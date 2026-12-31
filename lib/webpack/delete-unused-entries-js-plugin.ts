/*
 * This file is part of the Symfony Webpack Encore package.
 *
 * (c) Fabien Potencier <fabien@symfony.com>
 *
 * For the full copyright and license information, please view the LICENSE
 * file that was distributed with this source code.
 */

import type { Compilation, Compiler } from 'webpack';

export default class DeleteUnusedEntriesJSPlugin {
    entriesToDelete: string[];

    constructor(entriesToDelete: string[] = []) {
        this.entriesToDelete = entriesToDelete;
    }

    apply(compiler: Compiler): void {
        const deleteEntries = (compilation: Compilation): void => {
            // loop over output chunks
            compilation.chunks.forEach((chunk) => {
                // see of this chunk is one that needs its .js deleted
                if (typeof chunk.name !== 'string' || !this.entriesToDelete.includes(chunk.name)) {
                    return;
                }

                const removedFiles: string[] = [];

                // look for main files to delete first
                for (const filename of Array.from(chunk.files)) {
                    const filenameWithoutQuery = filename.split('?')[0]!;
                    if (/\.js$/.test(filenameWithoutQuery)) {
                        removedFiles.push(filename);
                        // remove the output file
                        compilation.deleteAsset(filename);
                        // remove the file, so that it does not dump in the manifest
                        chunk.files.delete(filename);
                    }
                }

                const expectedSourceMaps = new Set(
                    removedFiles.map((name) => `${name.split('?')[0]}.map`)
                );

                // then also look in auxiliary files for source maps
                for (const filename of Array.from(chunk.auxiliaryFiles)) {
                    const filenameWithoutQuery = filename.split('?')[0]!;
                    if (expectedSourceMaps.has(filenameWithoutQuery)) {
                        removedFiles.push(filename);
                        // remove the output file
                        compilation.deleteAsset(filename);
                        // remove the file, so that it does not dump in the manifest
                        chunk.auxiliaryFiles.delete(filename);
                    }
                }

                // sanity check: make sure 1 or 2 files were deleted
                // if there's some edge case where more .js files
                // or 0 .js files might be deleted, I'd rather error
                if (removedFiles.length === 0 || removedFiles.length > 2) {
                    throw new Error(
                        `Problem deleting JS entry for ${chunk.name}: ${removedFiles.length} files were deleted (${removedFiles.join(', ')})`
                    );
                }
            });
        };

        compiler.hooks.compilation.tap('DeleteUnusedEntriesJSPlugin', function (compilation) {
            compilation.hooks.additionalAssets.tap('DeleteUnusedEntriesJsPlugin', function () {
                deleteEntries(compilation);
            });
        });
    }
}
