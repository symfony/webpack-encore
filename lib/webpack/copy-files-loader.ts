/*
 * This file is part of the Symfony Webpack Encore package.
 *
 * (c) Fabien Potencier <fabien@symfony.com>
 *
 * For the full copyright and license information, please view the LICENSE
 * file that was distributed with this source code.
 */

import path from 'path';

import type { AssetInfo, LoaderContext } from 'webpack';

interface CopyFilesLoaderOptions {
    context: string;
    filename: string;
    regExp?: RegExp;
    patternSource: string;
    patternFlags: string;
}

export const raw = true; // Needed to avoid corrupted binary files

/**
 * Interpolates a filename template with the given data.
 *
 * Supports the following placeholders (compatible with the legacy file-loader):
 *   - [name]: filename without extension
 *   - [ext]: file extension without the leading dot
 *   - [path]: relative directory path from context, with trailing slash
 *   - [hash:N] or [contenthash:N]: content hash, optionally truncated to N characters
 *
 * @param template The filename template (e.g., '[path][name].[hash:8].[ext]')
 * @param data
 * @param data.resourcePath Absolute path to the resource
 * @param data.context Context directory for computing relative paths
 * @param data.contentHash Pre-computed content hash
 * @returns The interpolated filename
 */
function interpolateName(
    template: string,
    {
        resourcePath,
        context,
        contentHash,
    }: { resourcePath: string; context: string; contentHash: string }
): string {
    const parsed = path.parse(resourcePath);
    const ext = parsed.ext.slice(1); // Remove leading dot for file-loader compatibility
    const name = parsed.name;

    // Compute relative directory path from context
    let relativeDir = path.relative(context, parsed.dir).replace(/\\/g, '/');
    if (relativeDir) {
        relativeDir += '/';
    }

    // Replace parent directory segments (..) with underscores for safety
    relativeDir = relativeDir
        .split('/')
        .map((segment) => (segment === '..' ? '_' : segment))
        .join('/');

    const values: Record<string, string> = { name, ext, path: relativeDir };

    return (
        template
            .replace(/\[(name|ext|path)\]/g, (_match, token: string) => values[token]!)
            // Last, because webpack throws if the file's own name leaves a [contenthash] here
            .replace(/\[(?:content)?hash(?::(\d+))?\]/g, (_match, length?: string) => {
                return length ? contentHash.slice(0, parseInt(length, 10)) : contentHash;
            })
    );
}

/**
 * A webpack loader that copies files to the output directory.
 *
 * This loader replaces the deprecated file-loader by using webpack's
 * native this.emitFile() API. It supports filtering files by pattern
 * and customizing output paths using template placeholders.
 *
 * @param source The raw file content
 * @returns An ESM module that exports the public URL of the copied file
 */
export default function loader(
    this: LoaderContext<CopyFilesLoaderOptions>,
    source: Buffer
): string {
    const options = this.getOptions();

    // Retrieve the real path of the resource, relative
    // to the context used by copyFiles(...)
    const context = options.context;
    const resourcePath = this.resourcePath;
    const relativeResourcePath = path.relative(context, resourcePath);

    // Retrieve the pattern used in copyFiles(...)
    // The "source" part of the regexp is base64 encoded
    // in case it contains characters that don't work with
    // the "inline loader" syntax
    const pattern =
        options.regExp ||
        new RegExp(Buffer.from(options.patternSource, 'base64').toString(), options.patternFlags);

    // If the pattern does not match the resource's path
    // it probably means that the import was resolved using the
    // "resolve.extensions" parameter of Webpack (for instance
    // if "./test.js" was matched by "./test").
    if (!pattern.test(relativeResourcePath)) {
        return 'export default "";';
    }

    // Compute content hash using webpack's built-in hashing utilities
    // This uses the hash function configured in webpack (e.g., xxhash64)
    const hash = this.utils.createHash();
    hash.update(source);
    const contentHash = hash.digest('hex');

    // Interpolate the output filename using the template
    const outputPath = interpolateName(options.filename, {
        resourcePath,
        context,
        contentHash,
    });

    // Build asset info for webpack
    const assetInfo: AssetInfo = {
        sourceFilename: path.relative(this.rootContext, resourcePath).replace(/\\/g, '/'),
    };

    // Check if filename contains a hash (for immutability hints)
    if (/\[(?:content)?hash(?::\d+)?\]/i.test(options.filename)) {
        assetInfo.immutable = true;
    }

    // Emit the file to the output directory
    this.emitFile(outputPath, source, undefined, assetInfo);

    // Return a module that exports the public URL
    return `export default __webpack_public_path__ + ${JSON.stringify(outputPath)};`;
}
