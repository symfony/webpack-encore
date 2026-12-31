/*
 * This file is part of the Symfony Webpack Encore package.
 *
 * (c) Fabien Potencier <fabien@symfony.com>
 *
 * For the full copyright and license information, please view the LICENSE
 * file that was distributed with this source code.
 */

import { stripVTControlCharacters } from 'util';

import { describe, it, expect, vi, afterEach } from 'vitest';

import prettyError from '../../lib/utils/pretty-error.ts';

function render(error, options) {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    prettyError(error, options);

    return stripVTControlCharacters(log.mock.calls.map((args) => args.join(' ')).join('\n'));
}

function createError(message = 'Something failed') {
    const error = new TypeError(message);
    error.stack = `TypeError: ${message}
    at first (/app/first.js:1:2)
    at second (/app/second.js:3:4)
    at third (/app/third.js:5:6)`;

    return error;
}

describe('pretty-error', function () {
    afterEach(function () {
        vi.restoreAllMocks();
    });

    it('displays the name, the message and the stack trace', function () {
        const output = render(createError());

        expect(output).toContain('TypeError: Something failed');
        expect(output).toContain('at first (/app/first.js:1:2)');
        expect(output).toContain('at second (/app/second.js:3:4)');
        expect(output).toContain('at third (/app/third.js:5:6)');
        expect(output.match(/Something failed/g)).toHaveLength(1);
    });

    it('only removes the trace lines matched by skipTrace', function () {
        const skipTrace = vi.fn((line, lineNumber) => lineNumber !== 1);
        const output = render(createError(), { skipTrace });

        expect(output).toContain('TypeError: Something failed');
        expect(output).not.toContain('first.js');
        expect(output).toContain('at second (/app/second.js:3:4)');
        expect(output).not.toContain('third.js');
        expect(skipTrace).toHaveBeenNthCalledWith(1, 'at first (/app/first.js:1:2)', 0);
    });

    it('does not treat the lines of the message as trace lines', function () {
        const output = render(createError('First line\n    at the second line'), {
            skipTrace: (line, lineNumber) => lineNumber !== 0,
        });

        expect(output).toContain('First line\n');
        expect(output.match(/at the second line/g)).toHaveLength(1);
        expect(output).toContain('at first (/app/first.js:1:2)');
        expect(output).not.toContain('second.js');
    });

    it('keeps the whole trace when the message is not in the stack', function () {
        const error = createError();
        error.message = 'A message changed after the creation of the error, '.repeat(5);

        expect(render(error)).toContain('at first (/app/first.js:1:2)');
    });

    it('displays an error without a stack trace', function () {
        const error = createError();
        error.stack = undefined;

        expect(render(error)).toContain('TypeError: Something failed');
    });

    it('displays an error whose stack is not a string', function () {
        const error = createError();
        error.stack = null;

        const output = render(error);

        expect(output).toContain('TypeError: Something failed');
    });

    it('displays values that are not errors', function () {
        expect(render('Something failed')).toContain('Error: Something failed');
        expect(render({ message: 'Something failed' })).toContain('Error: Something failed');
        expect(render({ code: 42 })).toContain('Error: { code: 42 }');
        expect(render(undefined)).toContain('Error: undefined');
        expect(render(null)).toContain('Error: null');
    });
});
