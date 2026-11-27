// The house date: "2026, Jan 27." at full precision, "2026, Jan." without a
// day, "2026." with only a year, and no date sentence at all without a date.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CITATION_TEMPLATE, renderCitation } from '../src/utils/citationTemplate';

const cite = (date: unknown) => renderCitation(DEFAULT_CITATION_TEMPLATE, { date, title: 'T', url: 'https://t.com' });

test('each precision, from every spelling the vault uses', () => {
    const cases: [unknown, string][] = [
        ['2026-01-27', '2026, Jan 27.'],
        ['2026-01-27T14:05:00Z', '2026, Jan 27.'],
        ['2026, Jan 27', '2026, Jan 27.'],
        ['January 27, 2026', '2026, Jan 27.'],
        ['Jan 27 2026', '2026, Jan 27.'],
        ['27 January 2026', '2026, Jan 27.'],
        ['2026-01-07', '2026, Jan 07.'],
        ['2026-01', '2026, Jan.'],
        ['2026, Jan', '2026, Jan.'],
        ['January 2026', '2026, Jan.'],
        ['2026', '2026.'],
        [2026, '2026.'],
    ];
    for (const [input, start] of cases) assert.ok(cite(input).startsWith(`${start} "[T]`), `${JSON.stringify(input)} → ${cite(input)}`);
});

test('no date: the sentence is gone, not left as a stray period', () => {
    for (const none of [undefined, '', '   ']) assert.equal(cite(none), '"[T](https://t.com)".');
});
