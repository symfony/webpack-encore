/*
 * This file is part of the Symfony Webpack Encore package.
 *
 * (c) Fabien Potencier <fabien@symfony.com>
 *
 * For the full copyright and license information, please view the LICENSE
 * file that was distributed with this source code.
 */

// Preloaded with `node --import` to simulate a project without webpack-dev-server installed.

// eslint-disable-next-line n/no-unsupported-features/node-builtins -- module.register() is deprecated (DEP0205) in favor of it
import { registerHooks } from 'node:module';

registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier === 'webpack-dev-server' || specifier.startsWith('webpack-dev-server/')) {
            const error = new Error(`Cannot find package '${specifier}'`);
            error.code = 'ERR_MODULE_NOT_FOUND';
            throw error;
        }

        return nextResolve(specifier, context);
    },
});
