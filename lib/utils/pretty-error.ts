/*
 * This file is part of the Symfony Webpack Encore package.
 *
 * (c) Fabien Potencier <fabien@symfony.com>
 *
 * For the full copyright and license information, please view the LICENSE
 * file that was distributed with this source code.
 */

import { inspect } from 'util';

import pc from 'picocolors';

/**
 * Render a pretty version of the given error.
 *
 * The optional `skipTrace` callback defines whether or not each line of the
 * eventual stacktrace should be skipped. First argument is the content of the
 * line, second argument is the line number.
 */
export default function (
    error: unknown,
    options: { skipTrace?: (line: string, lineNumber: number) => boolean } = {}
): void {
    const {
        name = 'Error',
        message = typeof error === 'string' ? error : inspect(error),
        stack: rawStack,
    } = Object(error) as Partial<Error>;
    const stack = typeof rawStack === 'string' ? rawStack : '';

    // The stack starts with the message, which can itself contain several lines
    const messageIndex = stack.indexOf(message);
    const trace = stack
        .slice(messageIndex === -1 ? 0 : messageIndex + message.length)
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.startsWith('at '))
        .filter((line, lineNumber) => !options.skipTrace?.(line, lineNumber));

    const lines = [
        `${pc.bgRed(pc.whiteBright(name))}${pc.dim(':')} ${message}`,
        ...trace.map((line) => `  ${pc.dim(line)}`),
    ];

    console.log(`\n${lines.join('\n').replace(/^/gm, '  ')}\n`);
}
