import assert from 'node:assert/strict';
import {
    mkdtemp,
    readdir,
    rm,
    writeFile,
} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';

import {DocsCache} from '../src/cache/docs-cache.js';

test('writes cache atomically and validates it before loading', async () => {
    const directory = await mkdtemp(
        join(tmpdir(), 'gitlab-docs-cache-'),
    );
    const cacheDirectory = join(directory, 'nested');
    const cachePath = join(
        cacheDirectory,
        '.docs-cache.json',
    );
    const cache = new DocsCache(cachePath);

    try {
        await cache.save({
            sourceId: 'gitlab|project',
            branch: 'main',
            commitSha: 'sha',
            files: ['guide.md'],
            chunks: [
                {
                    path: 'guide.md',
                    heading: 'Guide',
                    content: 'Content',
                    startLine: 3,
                    endLine: 3,
                },
            ],
        });

        const loaded = await cache.load();

        assert.equal(loaded?.commitSha, 'sha');
        assert.deepEqual(loaded?.files, ['guide.md']);
        assert.deepEqual(
            await readdir(cacheDirectory),
            ['.docs-cache.json'],
        );

        await writeFile(cachePath, '{"unexpected":true}', 'utf8');
        assert.equal(await cache.load(), null);
    } finally {
        await rm(directory, {recursive: true, force: true});
    }
});
