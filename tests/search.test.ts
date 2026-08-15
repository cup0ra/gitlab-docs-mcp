import assert from 'node:assert/strict';
import test from 'node:test';

import {DocsIndex} from '../src/search/docs-index.js';

test('ranks an exact query phrase in a heading before loose token matches', () => {
    const index = new DocsIndex();

    index.rebuild([
        {
            path: 'search-tools.md',
            heading: 'Query tools and builder configuration',
            content:
                'Query tools provide builder options. Query builder settings are described here.',
            startLine: 100,
            endLine: 110,
        },
        {
            path: 'query-builder.md',
            heading: 'Using the Query Builder',
            content: 'Create a structured search expression.',
            startLine: 10,
            endLine: 20,
        },
        {
            path: 'advanced-query-builder.md',
            heading: 'Using the Query Builder Advanced Mode',
            content:
                'Query builder query builder query builder advanced configuration.',
            startLine: 30,
            endLine: 40,
        },
    ]);

    const results = index.search('query builder', 10);

    assert.equal(results[0].startLine, 10);
    assert.equal(results[0].heading, 'Using the Query Builder');
});

test('normalizes Markdown formatting for generic exact phrase matching', () => {
    const index = new DocsIndex();

    index.rebuild([
        {
            path: 'features.md',
            heading: 'Feature `alpha/beta`',
            content: 'Primary feature documentation',
            startLine: 1,
            endLine: 2,
        },
        {
            path: 'other.md',
            heading: 'Alpha and beta features',
            content: 'alpha beta alpha beta feature',
            startLine: 3,
            endLine: 4,
        },
    ]);

    const results = index.search('feature alpha/beta', 10);

    assert.equal(results[0].startLine, 1);
});
