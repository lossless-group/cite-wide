// The citation template: one string in settings renders every citation line.
// Dates keep the precision the source stated, names come out
// `surName, givenName middleInitial`, and missing values leave no debris.

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
    DEFAULT_CITATION_TEMPLATE, citationFieldsFromFrontmatter, formatDate, formatName, parseName, renderCitation,
} from '../src/utils/citationTemplate';

const T = DEFAULT_CITATION_TEMPLATE;

describe('dates', () => {
    test('YYYY, MMM DD by default, at the precision the source stated', () => {
        assert.equal(formatDate('2016-03-01'), '2016, Mar 01');
        assert.equal(formatDate('2016-03'), '2016, Mar');
        assert.equal(formatDate('2016'), '2016');
        assert.equal(formatDate(2016), '2016');
        assert.equal(formatDate('2025, Apr 28'), '2025, Apr 28');
        assert.equal(formatDate('March 1, 2016'), '2016, Mar 01');
        assert.equal(formatDate('2022-04-28T00:00:00Z'), '2022, Apr 28');
    });

    test('other formats, and no stranded separators when a part is missing', () => {
        assert.equal(formatDate('2016-03-01', 'MMMM D, YYYY'), 'March 1, 2016');
        assert.equal(formatDate('2016', 'MMMM D, YYYY'), '2016');
        assert.equal(formatDate('2016-03', 'MMM DD, YYYY'), 'Mar, 2016');
        assert.equal(formatDate('2016-03-01', 'YYYY-MM-DD'), '2016-03-01');
    });
});

describe('names', () => {
    test('surName, givenName middleInitial from any common spelling', () => {
        assert.equal(formatName('Hamilton Helmer'), 'Helmer, Hamilton');
        assert.equal(formatName('Nassim Nicholas Taleb'), 'Taleb, Nassim N.');
        assert.equal(formatName('Robert C. Martin'), 'Martin, Robert C.');
        assert.equal(formatName('Thiel, Peter'), 'Thiel, Peter');
        assert.equal(formatName('[[People/Hamilton Helmer|Hamilton Helmer]]'), 'Helmer, Hamilton');
        assert.equal(formatName('Ludwig van Beethoven'), 'van Beethoven, Ludwig');
    });

    test('suffixes stay, one-word names (and organizations) stand alone', () => {
        assert.equal(formatName('Frederick P. Brooks Jr.'), 'Brooks, Frederick P. Jr.');
        assert.equal(formatName('Pine, B. Joseph, II'), 'Pine, B. J. II');
        assert.equal(formatName('Gartner'), 'Gartner');
        assert.deepEqual(parseName('Pine, B. Joseph, II'), { surName: 'Pine', givenName: 'B.', middleNames: ['Joseph'], suffix: 'II' });
    });

    test('other shapes', () => {
        assert.equal(formatName('Nassim Nicholas Taleb', 'givenName middleName surName'), 'Nassim Nicholas Taleb');
        assert.equal(formatName('Nassim Nicholas Taleb', 'surName givenName'), 'Taleb Nassim');
    });
});

describe('renderCitation', () => {
    const full = {
        title: 'Chip War', url: 'https://example.com/chip-war', authors: ['Chris Miller'],
        date: '2022-10-04', publisher: 'Scribner', publisher_url: 'https://www.simonandschuster.com/',
    };

    test('the house style, in full', () => {
        assert.equal(renderCitation(T, full),
            '2022, Oct 04. Miller, Chris. "[Chip War](https://example.com/chip-war)". [Scribner](https://www.simonandschuster.com/).');
    });

    test('missing values drop their sentence or their link, never leaving debris', () => {
        assert.equal(renderCitation(T, { title: 'Chip War', authors: ['Chris Miller'], date: '2022', publisher: 'Scribner' }),
            '2022. Miller, Chris. "Chip War". Scribner.');
        assert.equal(renderCitation(T, { title: 'Untitled page', url: 'https://x.com/a' }),
            '"[Untitled page](https://x.com/a)".');
    });

    test('an initial at the end of a name does not double the period', () => {
        assert.equal(renderCitation(T, { title: 'Clean Code', authors: ['Robert C. Martin'] }), 'Martin, Robert C. "Clean Code".');
    });

    test('several authors, the first only, and a custom separator', () => {
        const f = { title: 'Why Nations Fail', authors: ['Daron Acemoglu', 'James A. Robinson'] };
        assert.equal(renderCitation('{authors}. {title}.', f), 'Acemoglu, Daron; Robinson, James A. Why Nations Fail.');
        assert.equal(renderCitation('{author}. {title}.', f), 'Acemoglu, Daron. Why Nations Fail.');
        assert.equal(renderCitation('{authors:givenName surName| and }. {title}.', f), 'Daron Acemoglu and James Robinson. Why Nations Fail.');
    });

    test('any frontmatter field by name', () => {
        assert.equal(renderCitation('{title}. ISBN {isbn_13}.', { title: 'Chip War', isbn_13: '9781982172015' }), 'Chip War. ISBN 9781982172015.');
        assert.equal(renderCitation('{title}. ISBN {isbn_13}.', { title: 'Chip War' }), 'Chip War.');
    });

    test('an empty template falls back to the default', () => {
        assert.equal(renderCitation('  ', { title: 'X', url: 'https://x.com' }), '"[X](https://x.com)".');
    });
});

describe('fields from a note', () => {
    test('a book note: book_authors, year_first_published, and a name map with sort_as', () => {
        const f = citationFieldsFromFrontmatter({
            title: 'The Experience Economy',
            book_authors: [{ name: 'B. Joseph Pine II', sort_as: 'Pine, B. Joseph, II' }, 'James H. Gilmore'],
            year_first_published: 1999,
            publisher: 'Harvard Business Review Press',
            google_books_url: 'https://books.google.com/x',
        });
        assert.equal(renderCitation(T, f),
            '1999. Pine, B. J. II; Gilmore, James H. "[The Experience Economy](https://books.google.com/x)". Harvard Business Review Press.');
    });

    test('a promoted citation file: authors, date_published, publisher_url', () => {
        const f = citationFieldsFromFrontmatter({
            hexId: 'a1b2c3', title: 'Post', url: 'https://blog.example.com/post', authors: ['Jane Doe'],
            date_published: '2025-04-06', publisher: 'Example Blog', publisher_url: 'https://blog.example.com/',
            date: '2025, Apr 28',
        });
        assert.equal(renderCitation(T, f),
            '2025, Apr 06. Doe, Jane. "[Post](https://blog.example.com/post)". [Example Blog](https://blog.example.com/).');
    });

    test('a legacy citation file: author string and source', () => {
        const f = citationFieldsFromFrontmatter({ title: 'Old', url: 'https://o.com/x', author: 'Ann Lee and Bo Kim', source: 'o.com' });
        assert.equal(renderCitation(T, f), 'Lee, Ann; Kim, Bo. "[Old](https://o.com/x)". o.com.');
    });

    test('no title in frontmatter: the note name', () => {
        assert.equal(citationFieldsFromFrontmatter({}, 'Antifragile').title, 'Antifragile');
    });
});
