/*
 * This file is part of the Symfony Webpack Encore package.
 *
 * (c) Fabien Potencier <fabien@symfony.com>
 *
 * For the full copyright and license information, please view the LICENSE
 * file that was distributed with this source code.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import tmp from 'tmp';
import type webpack from 'webpack';

import pathUtil from './config/path-util.js';
import babelLoaderUtil from './loaders/babel.js';
import cssExtractLoaderUtil from './loaders/css-extract.js';
// loaders utils
import cssLoaderUtil from './loaders/css.js';
import handlebarsLoaderUtil from './loaders/handlebars.js';
import lessLoaderUtil from './loaders/less.js';
import sassLoaderUtil from './loaders/sass.js';
import stylusLoaderUtil from './loaders/stylus.js';
import tsLoaderUtil from './loaders/typescript.js';
import vueLoaderUtil from './loaders/vue.js';
import logger from './logger.js';
// plugins utils
import assetOutputDisplay from './plugins/asset-output-display.js';
import cssMinimizerPluginUtil from './plugins/css-minimizer.js';
import definePluginUtil from './plugins/define.js';
import deleteUnusedEntriesPluginUtil from './plugins/delete-unused-entries.js';
import entryFilesManifestPlugin from './plugins/entry-files-manifest.js';
import friendlyErrorPluginUtil from './plugins/friendly-errors.js';
import jsMinimizerPluginUtil from './plugins/js-minimizer.js';
import manifestPluginUtil from './plugins/manifest.js';
import miniCssExtractPluginUtil from './plugins/mini-css-extract.js';
import notifierPluginUtil from './plugins/notifier.js';
import PluginPriorities from './plugins/plugin-priorities.js';
import variableProviderPluginUtil from './plugins/variable-provider.js';
import vuePluginUtil from './plugins/vue.js';
import applyOptionsCallback, { type OptionsCallback } from './utils/apply-options-callback.js';
import copyEntryTmpName from './utils/copyEntryTmpName.js';
import getVueVersion from './utils/get-vue-version.js';
import stringEscaper from './utils/string-escaper.js';
import type WebpackConfig from './WebpackConfig.js';
import type { SplitChunksOptions } from './WebpackConfig.js';

class ConfigGenerator {
    webpackConfig: WebpackConfig;

    constructor(webpackConfig: WebpackConfig) {
        this.webpackConfig = webpackConfig;
    }

    async getWebpackConfig(): Promise<webpack.Configuration> {
        // Perform deferred babel validation checks (moved from WebpackConfig
        // methods because they require async doesBabelRcFileExist()).
        await this._validateDeferredBabelConfig();

        const devServerConfig = this.webpackConfig.useDevServer()
            ? this.buildDevServerConfig()
            : null;
        /*
         * We need to configure the final runtime config later in the process.
         * The devServer https can be activated by setting devServer.server to
         * 'https' or { type: 'https' }. Only at this point can we determine
         * if https has been activated.
         */
        if (
            this.webpackConfig.useDevServer() &&
            (devServerConfig!.server === 'https' ||
                (typeof devServerConfig!.server === 'object' &&
                    devServerConfig!.server.type === 'https'))
        ) {
            this.webpackConfig.runtimeConfig.devServerFinalIsHttps = true;
        } else {
            this.webpackConfig.runtimeConfig.devServerFinalIsHttps = false;
        }

        const config: webpack.Configuration = {
            context: this.webpackConfig.getContext(),
            entry: this.buildEntryConfig(),
            mode: this.webpackConfig.isProduction() ? 'production' : 'development',
            output: this.buildOutputConfig(),
            module: {
                rules: await this.buildRulesConfig(),
            },
            plugins: await this.buildPluginsConfig(),
            optimization: this.buildOptimizationConfig(),
            watchOptions: this.buildWatchOptionsConfig(),
            devtool: false,
        };

        if (this.webpackConfig.usePersistentCache) {
            config.cache = this.buildCacheConfig();
        }

        if (this.webpackConfig.useSourceMaps) {
            if (this.webpackConfig.isProduction()) {
                // https://webpack.js.org/configuration/devtool/#for-production
                config.devtool = 'source-map';
            } else {
                // https://webpack.js.org/configuration/devtool/#for-development
                config.devtool = 'inline-source-map';
            }
        }

        if (null !== devServerConfig) {
            // `devServer` is added to webpack's Configuration type by
            // webpack-dev-server's type augmentation, which is not loaded here.
            (config as { devServer?: unknown }).devServer = devServerConfig;
        }

        config.performance = {
            // silence performance hints
            hints: false,
        };

        config.stats = this.buildStatsConfig();

        config.resolve = {
            extensions: ['.wasm', '.mjs', '.js', '.json', '.jsx', '.vue', '.ts', '.tsx', '.svelte'],
            alias: {},
        };
        const resolveAlias = config.resolve.alias as Record<string, string>;

        if (
            this.webpackConfig.useVueLoader &&
            (this.webpackConfig.vueOptions.runtimeCompilerBuild === true ||
                this.webpackConfig.vueOptions.runtimeCompilerBuild === null)
        ) {
            if (this.webpackConfig.vueOptions.runtimeCompilerBuild === null) {
                logger.recommendation(
                    'To create a smaller (and CSP-compliant) build, see https://symfony.com/doc/current/frontend/encore/vuejs.html#runtime-compiler-build'
                );
            }

            const vueVersion = getVueVersion(this.webpackConfig);
            switch (vueVersion) {
                case 3:
                    resolveAlias['vue$'] = 'vue/dist/vue.esm-bundler.js';
                    break;
                default:
                    throw new Error(`Invalid vue version ${vueVersion}`);
            }
        }

        if (this.webpackConfig.usePreact && this.webpackConfig.preactOptions.preactCompat) {
            resolveAlias['react'] = 'preact/compat';
            resolveAlias['react-dom'] = 'preact/compat';
        }

        Object.assign(resolveAlias, this.webpackConfig.aliases);

        config.externals = [...this.webpackConfig.externals];

        return config;
    }

    /**
     * Validates deferred babel configuration that was previously done
     * synchronously in WebpackConfig.configureBabel() and
     * WebpackConfig.configureBabelPresetEnv(). These checks require
     * the async doesBabelRcFileExist() call.
     */
    async _validateDeferredBabelConfig(): Promise<void> {
        const babelRcFileExists = await this.webpackConfig.doesBabelRcFileExist();

        // Check from configureBabel(): if a callback was provided and an
        // external Babel config exists, that's an error.
        if (this.webpackConfig._configureBabelCalled && babelRcFileExists) {
            throw new Error(
                'The "callback" argument of configureBabel() will not be used because your app already provides an external Babel configuration (e.g. a "babel.config.js" file or "babel" key in "package.json"). Use null as the first argument to remove this error.'
            );
        }

        // Check from configureBabel(): warn about options that won't be applied
        // with an external config.
        const allowedOptionsWithExternalConfig = ['includeNodeModules', 'exclude'];
        const configureOptions = this.webpackConfig._babelConfigureOptions || {};
        if (babelRcFileExists) {
            for (const optionKey of Object.keys(configureOptions)) {
                if (!allowedOptionsWithExternalConfig.includes(optionKey)) {
                    logger.warning(
                        `The "${optionKey}" option of configureBabel() will not be used because your app already provides an external Babel configuration (e.g. a "babel.config.js" file or "babel" key in "package.json").`
                    );
                }
            }
        }

        // Check from configureBabelPresetEnv(): if configureBabelPresetEnv()
        // was called and an external Babel config exists, that's an error.
        if (this.webpackConfig._configureBabelPresetEnvCalled && babelRcFileExists) {
            throw new Error(
                'The "callback" argument of configureBabelPresetEnv() will not be used because your app already provides an external Babel configuration (e.g. a "babel.config.js" file or "babel" key in "package.json").'
            );
        }
    }

    buildEntryConfig(): Record<string, string | string[]> {
        const entry: Record<string, string | string[]> = {};

        for (const [entryName, entryChunks] of this.webpackConfig.entries) {
            // entryFile could be an array, we don't care
            entry[entryName] = entryChunks;
        }

        for (const [entryName, entryChunks] of this.webpackConfig.styleEntries) {
            // entryFile could be an array, we don't care
            entry[entryName] = entryChunks;
        }

        const copyFilesConfigs = this.webpackConfig.copyFilesConfigs.filter((entry) => {
            const copyFrom = path.resolve(this.webpackConfig.getContext(), entry.from);

            if (!fs.existsSync(copyFrom)) {
                logger.warning(
                    `The "from" option of copyFiles() should be set to an existing directory but "${entry.from}" does not seem to exist. Nothing will be copied for this copyFiles() config object.`
                );
                return false;
            }

            if (!fs.lstatSync(copyFrom).isDirectory()) {
                logger.warning(
                    `The "from" option of copyFiles() should be set to an existing directory but "${entry.from}" seems to be a file. Nothing will be copied for this copyFiles() config object.`
                );
                return false;
            }

            return true;
        });

        if (copyFilesConfigs.length > 0) {
            const tmpFileObject = tmp.fileSync();
            fs.writeFileSync(
                tmpFileObject.name,
                copyFilesConfigs.reduce((buffer: string, entry, index) => {
                    let pattern = entry.pattern;
                    if (typeof pattern === 'string') {
                        // copyFiles() only accepts strings that follow
                        // the "/source/flags" format
                        const lastSlash = pattern.lastIndexOf('/');
                        pattern = new RegExp(
                            pattern.slice(1, lastSlash),
                            pattern.slice(lastSlash + 1)
                        );
                    }

                    const copyFrom = path.resolve(this.webpackConfig.getContext(), entry.from);

                    let copyTo = entry.to;
                    if (copyTo === null) {
                        copyTo = this.webpackConfig.useVersioning
                            ? '[path][name].[hash:8].[ext]'
                            : '[path][name].[ext]';
                    }

                    // The loader path is handed to webpack, which require()s it
                    // directly. The published package ships the compiled `.js`
                    // (in dist/); when running from the `lib/` sources only the
                    // `.ts` exists, so fall back to it (Node strips the types).
                    let copyFilesLoaderPath = fileURLToPath(
                        import.meta.resolve('./webpack/copy-files-loader.js')
                    );
                    if (!fs.existsSync(copyFilesLoaderPath)) {
                        copyFilesLoaderPath = copyFilesLoaderPath.replace(/\.js$/, '.ts');
                    }
                    const copyFilesLoaderConfig = `${copyFilesLoaderPath}?${JSON.stringify({
                        context: entry.context
                            ? path.resolve(this.webpackConfig.getContext(), entry.context)
                            : copyFrom,
                        filename: copyTo,
                        // the patternSource is base64 encoded in case
                        // it contains characters that don't work with
                        // the "inline loader" syntax
                        patternSource: Buffer.from(pattern.source).toString('base64'),
                        patternFlags: pattern.flags,
                    })}`;

                    return (
                        buffer +
                        `
                        const context_${index} = require.context(
                            '${stringEscaper(`!!${copyFilesLoaderConfig}!${copyFrom}?copy-files-loader`)}',
                            ${!!entry.includeSubdirectories},
                            ${pattern}
                        );
                        context_${index}.keys().forEach(context_${index});
                    `
                    );
                }, '')
            );

            entry[copyEntryTmpName] = tmpFileObject.name;
        }

        return entry;
    }

    buildOutputConfig(): webpack.Configuration['output'] {
        // Default filename can be overridden using Encore.configureFilenames({ js: '...' })
        let filename = this.webpackConfig.useVersioning ? '[name].[contenthash:8].js' : '[name].js';
        if (this.webpackConfig.configuredFilenames.js) {
            filename = this.webpackConfig.configuredFilenames.js;
        }

        return {
            clean: this.buildCleanConfig(),
            path: this.webpackConfig.outputPath as string,
            filename: filename,
            // default "asset module" filename
            // this is overridden for the image & font rules
            assetModuleFilename: this.webpackConfig.configuredFilenames.assets
                ? this.webpackConfig.configuredFilenames.assets
                : 'assets/[name].[hash:8][ext]',
            // will use the CDN path (if one is available) so that split
            // chunks load internally through the CDN.
            publicPath: this.webpackConfig.getRealPublicPath(),
            pathinfo: !this.webpackConfig.isProduction(),
        };
    }

    buildCleanConfig(): ConstructorParameters<typeof webpack.CleanPlugin>[0] | boolean {
        if (!this.webpackConfig.cleanupOutput) {
            return false;
        }

        return applyOptionsCallback(this.webpackConfig.cleanOptionsCallback, {});
    }

    async buildRulesConfig(): Promise<webpack.RuleSetRule[]> {
        const applyRuleConfigurationCallback = (
            name: string,
            defaultRules: webpack.RuleSetRule
        ) => {
            return applyOptionsCallback(
                this.webpackConfig.loaderConfigurationCallbacks[name]!,
                defaultRules
            );
        };

        const generateAssetRuleConfig = (
            testRegex: RegExp,
            ruleOptions: {
                filename?: string;
                maxSize?: number | null;
                type?: string;
                enabled?: boolean;
            },
            ruleCallback: OptionsCallback<webpack.RuleSetRule>,
            ruleName: string
        ) => {
            const generatorOptions: { filename?: string } = {};
            if (ruleOptions.filename) {
                generatorOptions.filename = ruleOptions.filename;
            }
            const parserOptions: { dataUrlCondition?: { maxSize: number } } = {};
            if (ruleOptions.maxSize || ruleOptions.maxSize === 0) {
                parserOptions.dataUrlCondition = {
                    maxSize: ruleOptions.maxSize,
                };
            }

            // apply callback from, for example, configureImageRule()
            const ruleConfig = applyOptionsCallback(ruleCallback, {
                test: testRegex,
                oneOf: [
                    {
                        resourceQuery: /copy-files-loader/,
                        type: 'javascript/auto',
                    },
                    {
                        type: ruleOptions.type,
                        generator: generatorOptions,
                        parser: parserOptions,
                    },
                ],
            });

            // apply callback from lower-level configureLoaderRule()
            return applyRuleConfigurationCallback(ruleName, ruleConfig);
        };

        // When the PostCSS loader is enabled, allow to use
        // files with the `.postcss` extension. It also
        // makes it possible to use `lang="postcss"` in Vue
        // files.
        const cssExtensions = ['css'];
        if (this.webpackConfig.usePostCssLoader) {
            cssExtensions.push('pcss');
            cssExtensions.push('postcss');
        }

        const rules: webpack.RuleSetRule[] = [
            applyRuleConfigurationCallback('javascript', {
                test: babelLoaderUtil.getTest(this.webpackConfig),
                exclude: this.webpackConfig.babelOptions.exclude,
                use: await babelLoaderUtil.getLoaders(this.webpackConfig),
            }),
            applyRuleConfigurationCallback('css', {
                resolve: {
                    mainFields: ['style', 'main'],
                    extensions: cssExtensions.map((ext) => `.${ext}`),
                },
                test: new RegExp(`\\.(${cssExtensions.join('|')})$`),
                oneOf: [
                    {
                        resourceQuery: /module/,
                        use: cssExtractLoaderUtil.prependLoaders(
                            this.webpackConfig,
                            cssLoaderUtil.getLoaders(this.webpackConfig, true)
                        ),
                    },
                    {
                        use: cssExtractLoaderUtil.prependLoaders(
                            this.webpackConfig,
                            cssLoaderUtil.getLoaders(this.webpackConfig)
                        ),
                    },
                ],
            }),
        ];

        if (this.webpackConfig.imageRuleOptions.enabled) {
            rules.push(
                generateAssetRuleConfig(
                    /\.(png|jpg|jpeg|gif|ico|svg|webp|avif)$/,
                    this.webpackConfig.imageRuleOptions,
                    this.webpackConfig.imageRuleCallback,
                    'images'
                )
            );
        }

        if (this.webpackConfig.fontRuleOptions.enabled) {
            rules.push(
                generateAssetRuleConfig(
                    /\.(woff|woff2|ttf|eot|otf)$/,
                    this.webpackConfig.fontRuleOptions,
                    this.webpackConfig.fontRuleCallback,
                    'fonts'
                )
            );
        }

        if (this.webpackConfig.useSassLoader) {
            rules.push(
                applyRuleConfigurationCallback('sass', {
                    resolve: {
                        mainFields: ['sass', 'style', 'main'],
                        extensions: ['.scss', '.sass', '.css'],
                    },
                    test: /\.s[ac]ss$/,
                    oneOf: [
                        {
                            resourceQuery: /module/,
                            use: cssExtractLoaderUtil.prependLoaders(
                                this.webpackConfig,
                                sassLoaderUtil.getLoaders(this.webpackConfig, true)
                            ),
                        },
                        {
                            use: cssExtractLoaderUtil.prependLoaders(
                                this.webpackConfig,
                                sassLoaderUtil.getLoaders(this.webpackConfig)
                            ),
                        },
                    ],
                })
            );
        }

        if (this.webpackConfig.useLessLoader) {
            rules.push(
                applyRuleConfigurationCallback('less', {
                    test: /\.less/,
                    oneOf: [
                        {
                            resourceQuery: /module/,
                            use: cssExtractLoaderUtil.prependLoaders(
                                this.webpackConfig,
                                lessLoaderUtil.getLoaders(this.webpackConfig, true)
                            ),
                        },
                        {
                            use: cssExtractLoaderUtil.prependLoaders(
                                this.webpackConfig,
                                lessLoaderUtil.getLoaders(this.webpackConfig)
                            ),
                        },
                    ],
                })
            );
        }

        if (this.webpackConfig.useStylusLoader) {
            rules.push(
                applyRuleConfigurationCallback('stylus', {
                    test: /\.styl/,
                    oneOf: [
                        {
                            resourceQuery: /module/,
                            use: cssExtractLoaderUtil.prependLoaders(
                                this.webpackConfig,
                                stylusLoaderUtil.getLoaders(this.webpackConfig, true)
                            ),
                        },
                        {
                            use: cssExtractLoaderUtil.prependLoaders(
                                this.webpackConfig,
                                stylusLoaderUtil.getLoaders(this.webpackConfig)
                            ),
                        },
                    ],
                })
            );
        }

        if (this.webpackConfig.useSvelte) {
            rules.push(
                applyRuleConfigurationCallback('svelte', {
                    resolve: {
                        mainFields: ['svelte', 'browser', 'module', 'main'],
                        extensions: ['.mjs', '.js', '.svelte'],
                    },
                    test: /\.svelte$/,
                    loader: 'svelte-loader',
                })
            );
        }

        if (this.webpackConfig.useVueLoader) {
            rules.push(
                applyRuleConfigurationCallback('vue', {
                    test: /\.vue$/,
                    use: vueLoaderUtil.getLoaders(this.webpackConfig),
                })
            );
        }

        if (this.webpackConfig.useTypeScriptLoader) {
            rules.push(
                applyRuleConfigurationCallback('typescript', {
                    test: /\.tsx?$/,
                    exclude: /node_modules/,
                    use: await tsLoaderUtil.getLoaders(this.webpackConfig),
                })
            );
        }

        if (this.webpackConfig.useHandlebarsLoader) {
            rules.push(
                applyRuleConfigurationCallback('handlebars', {
                    test: /\.(handlebars|hbs)$/,
                    use: handlebarsLoaderUtil.getLoaders(this.webpackConfig),
                })
            );
        }

        this.webpackConfig.loaders.forEach((loader) => {
            rules.push(loader);
        });

        return rules;
    }

    async buildPluginsConfig(): Promise<webpack.WebpackPluginInstance[]> {
        const plugins: Array<{ plugin: webpack.WebpackPluginInstance; priority: number }> = [];

        miniCssExtractPluginUtil(plugins, this.webpackConfig);

        // register the pure-style entries that should be deleted
        deleteUnusedEntriesPluginUtil(plugins, this.webpackConfig);

        entryFilesManifestPlugin(plugins, this.webpackConfig);

        // Dump the manifest.json file
        manifestPluginUtil(plugins, this.webpackConfig);

        variableProviderPluginUtil(plugins, this.webpackConfig);

        definePluginUtil(plugins, this.webpackConfig);

        await notifierPluginUtil(plugins, this.webpackConfig);

        await vuePluginUtil(plugins, this.webpackConfig);

        if (!this.webpackConfig.runtimeConfig.outputJson) {
            const friendlyErrorPlugin = friendlyErrorPluginUtil(this.webpackConfig);
            plugins.push({
                plugin: friendlyErrorPlugin,
                priority: PluginPriorities.FriendlyErrorsWebpackPlugin,
            });

            assetOutputDisplay(plugins, this.webpackConfig, friendlyErrorPlugin);
        }

        this.webpackConfig.plugins.forEach(function (plugin) {
            plugins.push(plugin);
        });

        // Return sorted plugins
        return plugins
            .map((plugin, position) => Object.assign({}, plugin, { position: position }))
            .sort((a, b) => {
                // Keep the original order if two plugins have the same priority
                if (a.priority === b.priority) {
                    return a.position - b.position;
                }

                // A plugin with a priority of -10 will be placed after one
                // that has a priority of 0.
                return b.priority - a.priority;
            })
            .map((plugin) => plugin.plugin);
    }

    buildOptimizationConfig(): webpack.Configuration['optimization'] {
        const optimization: NonNullable<webpack.Configuration['optimization']> = {};

        if (this.webpackConfig.isProduction()) {
            const minimizers = [jsMinimizerPluginUtil(this.webpackConfig)];
            if (this.webpackConfig.cssMinimizerExplicitlyConfigured) {
                minimizers.push(cssMinimizerPluginUtil(this.webpackConfig));
            }
            optimization.minimizer = minimizers;
        }

        const splitChunks: Record<string, unknown> = {
            chunks: this.webpackConfig.shouldSplitEntryChunks ? 'all' : 'async',
        };

        const cacheGroups: Record<string, unknown> = {};

        for (const groupName in this.webpackConfig.cacheGroups) {
            cacheGroups[groupName] = Object.assign(
                {
                    name: groupName,
                    chunks: 'all',
                    enforce: true,
                },
                this.webpackConfig.cacheGroups[groupName]
            );
        }

        splitChunks.cacheGroups = cacheGroups;

        if (this.webpackConfig.shouldUseSingleRuntimeChunk === null) {
            throw new Error(
                'Either the Encore.enableSingleRuntimeChunk() or Encore.disableSingleRuntimeChunk() method should be called. The recommended setting is Encore.enableSingleRuntimeChunk().'
            );
        }

        if (this.webpackConfig.shouldUseSingleRuntimeChunk) {
            optimization.runtimeChunk = 'single' as const;
        }

        optimization.splitChunks = applyOptionsCallback(
            this.webpackConfig.splitChunksConfigurationCallback,
            splitChunks as unknown as SplitChunksOptions
        ) as NonNullable<webpack.Configuration['optimization']>['splitChunks'];

        return optimization;
    }

    buildCacheConfig(): webpack.FileCacheOptions {
        const cache: webpack.FileCacheOptions = {} as webpack.FileCacheOptions;

        cache.type = 'filesystem' as const;
        cache.buildDependencies = this.webpackConfig.persistentCacheBuildDependencies;

        applyOptionsCallback(this.webpackConfig.persistentCacheCallback, cache);

        return cache;
    }

    buildStatsConfig(): webpack.StatsOptions {
        // try to silence as much as possible: the output is rarely helpful
        // this still doesn't remove all output
        let stats: webpack.StatsOptions = {};

        if (
            !this.webpackConfig.runtimeConfig.outputJson &&
            !this.webpackConfig.runtimeConfig.profile
        ) {
            stats = {
                hash: false,
                version: false,
                timings: false,
                assets: false,
                chunks: false,
                modules: false,
                reasons: false,
                children: false,
                source: false,
                errors: false,
                errorDetails: false,
                warnings: false,
                publicPath: false,
                builtAt: false,
            };
        }

        return stats;
    }

    buildWatchOptionsConfig() {
        const watchOptions = {
            ignored: /node_modules/,
        };

        return applyOptionsCallback(
            this.webpackConfig.watchOptionsConfigurationCallback,
            watchOptions
        );
    }

    buildDevServerConfig(): { server?: string | { type?: string }; [key: string]: unknown } {
        const contentBase = pathUtil.getContentBase(this.webpackConfig);

        const devServerOptions: { server?: string | { type?: string }; [key: string]: unknown } = {
            static: {
                directory: contentBase,
            },
            // avoid CORS concerns trying to load things like fonts from the dev server
            headers: { 'Access-Control-Allow-Origin': '*' },
            compress: true,
            historyApiFallback: true,
            // disabled to let HMR handle updates without full page reloads
            liveReload: false,
            // see https://github.com/symfony/webpack-encore/issues/931#issuecomment-784483725
            host: this.webpackConfig.runtimeConfig.devServerHost,
            // see https://github.com/symfony/webpack-encore/issues/941#issuecomment-787568811
            // we cannot let webpack-dev-server find an open port, because we need
            // to know the port for sure at Webpack config build time
            port: this.webpackConfig.runtimeConfig.devServerPort,
        };

        // Forward the --server-type CLI flag (e.g. --server-type https) so
        // that devServerFinalIsHttps can be determined in getWebpackConfig().
        // configureDevServerOptions() takes precedence if it sets "server".
        // Use object form { type: ... } so webpack-cli can merge --server-type on top.
        if (this.webpackConfig.runtimeConfig.devServerServerType) {
            devServerOptions.server = {
                type: this.webpackConfig.runtimeConfig.devServerServerType,
            };
        }

        return applyOptionsCallback(
            this.webpackConfig.devServerOptionsConfigurationCallback,
            devServerOptions
        ) as { server?: string | { type?: string }; [key: string]: unknown };
    }
}

/**
 * @param webpackConfig A configured WebpackConfig object
 */
export default async function (webpackConfig: WebpackConfig): Promise<webpack.Configuration> {
    const generator = new ConfigGenerator(webpackConfig);

    return generator.getWebpackConfig();
}
