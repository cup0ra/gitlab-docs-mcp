import assert from 'node:assert/strict';
import test from 'node:test';

import {splitMarkdownIntoChunks} from '../src/utils/markdown.js';

test('preserves exact source line ranges after headings', () => {
    const markdown = [
        '# Parent',
        '',
        'line 1',
        'line 2',
        '## Child',
        '',
        'child content',
    ].join('\n');

    assert.deepEqual(
        splitMarkdownIntoChunks('doc.md', markdown),
        [
            {
                path: 'doc.md',
                heading: 'Parent',
                content: 'line 1\nline 2',
                startLine: 3,
                endLine: 4,
            },
            {
                path: 'doc.md',
                heading: 'Parent > Child',
                content: 'child content',
                startLine: 7,
                endLine: 7,
            },
        ],
    );
});

test('does not interpret headings inside fenced code blocks', () => {
    const markdown = [
        '# Example',
        '',
        '```ts',
        '# not a markdown heading',
        'const value = 1;',
        '```',
        '',
        'after',
    ].join('\n');

    const chunks = splitMarkdownIntoChunks(
        'example.md',
        markdown,
    );

    assert.equal(chunks.length, 1);
    assert.equal(chunks[0].heading, 'Example');
    assert.equal(chunks[0].startLine, 3);
    assert.equal(chunks[0].endLine, 8);
    assert.match(
        chunks[0].content,
        /# not a markdown heading/,
    );
});

test('keeps an oversized fenced block structurally complete', () => {
    const codeLines = Array.from(
        {length: 260},
        (_, index) => `const value${index} = ${index};`,
    );
    const markdown = [
        '# Large example',
        '```ts',
        ...codeLines,
        '```',
        'after the example',
    ].join('\n');

    const chunks = splitMarkdownIntoChunks(
        'large.md',
        markdown,
    );

    assert.equal(chunks.length, 2);
    assert.equal(chunks[0].startLine, 2);
    assert.equal(chunks[0].endLine, 263);
    assert.ok(chunks[0].content.startsWith('```ts\n'));
    assert.ok(chunks[0].content.endsWith('\n```'));
    assert.equal(chunks[1].content, 'after the example');
    assert.equal(chunks[1].startLine, 264);
    assert.equal(chunks[1].endLine, 264);
});

test('keeps Markdown tables intact while splitting long sections', () => {
    const prefix = Array.from(
        {length: 150},
        (_, index) => `intro line ${index}`,
    );
    const table = [
        '| Name | Value |',
        '| --- | --- |',
        '| alpha | one |',
        '| beta | two |',
    ];
    const markdown = [
        '# Table',
        ...prefix,
        ...table,
        'tail',
    ].join('\n');

    const chunks = splitMarkdownIntoChunks(
        'table.md',
        markdown,
    );
    const chunksContainingTable = chunks.filter((chunk) =>
        chunk.content.includes('| Name | Value |'),
    );

    assert.equal(chunksContainingTable.length, 1);
    assert.match(
        chunksContainingTable[0].content,
        /\| beta \| two \|/,
    );
});

test('does not emit an overlap-only chunk for trailing blank lines', () => {
    const longLine = 'x'.repeat(2000);
    const chunks = splitMarkdownIntoChunks(
        'trailing.md',
        `# Trailing\n${longLine}\n`,
    );

    assert.equal(chunks.length, 1);
    assert.equal(chunks[0].content, longLine);
    assert.equal(chunks[0].startLine, 2);
    assert.equal(chunks[0].endLine, 2);
});
