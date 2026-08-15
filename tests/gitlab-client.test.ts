import assert from 'node:assert/strict';
import test from 'node:test';

import {GitLabClient} from '../src/gitlab/gitlab.client.js';

const makeTreeItem = (index: number) => ({
    id: `id-${index}`,
    name: `doc-${index}.md`,
    type: 'blob' as const,
    path: `docs/doc-${index}.md`,
    mode: '100644',
});

test('paginates repository tree and applies immutable ref', async () => {
    const requestedUrls: string[] = [];
    const firstPage = Array.from(
        {length: 100},
        (_, index) => makeTreeItem(index),
    );
    const secondPage = [makeTreeItem(100)];

    const fetchMock: typeof fetch = async (input) => {
        const url = String(input);
        requestedUrls.push(url);
        const page = new URL(url).searchParams.get('page');

        return new Response(
            JSON.stringify(
                page === '1' ? firstPage : secondPage,
            ),
            {
                status: 200,
                headers: {'content-type': 'application/json'},
            },
        );
    };

    const client = new GitLabClient(
        'https://gitlab.example.com/',
        'secret-token',
        'group/project',
        {
            fetch: fetchMock,
            maxAttempts: 1,
        },
    );

    const tree = await client.getRepositoryTree(
        undefined,
        true,
        'immutable-sha',
    );

    assert.equal(tree.length, 101);
    assert.equal(requestedUrls.length, 2);

    requestedUrls.forEach((url) => {
        const parsed = new URL(url);
        assert.equal(
            parsed.searchParams.get('ref'),
            'immutable-sha',
        );
        assert.equal(
            parsed.searchParams.get('recursive'),
            'true',
        );
        assert.match(parsed.pathname, /group%2Fproject/);
        assert.ok(!url.includes('secret-token'));
    });
});

test('validates and decodes GitLab file responses', async () => {
    const fetchMock: typeof fetch = async () =>
        new Response(
            JSON.stringify({
                file_name: 'guide.md',
                file_path: 'docs/guide.md',
                size: 7,
                encoding: 'base64',
                content: Buffer.from('# Guide').toString('base64'),
                ref: 'sha',
                blob_id: 'blob',
                commit_id: 'sha',
                last_commit_id: 'sha',
            }),
            {status: 200},
        );

    const client = new GitLabClient(
        'https://gitlab.example.com',
        'token',
        'project',
        {fetch: fetchMock, maxAttempts: 1},
    );

    assert.equal(
        await client.getFile('docs/guide.md', 'sha'),
        '# Guide',
    );
});

test('rejects malformed GitLab responses at the boundary', async () => {
    const fetchMock: typeof fetch = async () =>
        new Response(JSON.stringify([{path: 'missing-fields.md'}]), {
            status: 200,
        });

    const client = new GitLabClient(
        'https://gitlab.example.com',
        'token',
        'project',
        {fetch: fetchMock, maxAttempts: 1},
    );

    await assert.rejects(
        client.getRepositoryTree(),
        /Invalid input/,
    );
});
