import assert from 'node:assert/strict';
import test from 'node:test';

import type {
    DocsCacheData,
    DocsCacheSaveInput,
} from '../src/cache/docs-cache.js';
import {DocsService} from '../src/services/docs.service.js';
import {
    type DocsCacheStore,
    type GitLabDocsSource,
    GitLabDocsIndexService,
} from '../src/services/gitlab-docs-index.service.js';
import {MARKDOWN_CHUNKER_VERSION} from '../src/utils/markdown.js';

class MemoryCache implements DocsCacheStore {
    data: DocsCacheData | null = null;
    saveCalls = 0;

    async load(): Promise<DocsCacheData | null> {
        return this.data;
    }

    async save(input: DocsCacheSaveInput): Promise<void> {
        this.saveCalls++;
        this.data = {
            schemaVersion: 1,
            chunkerVersion: MARKDOWN_CHUNKER_VERSION,
            sourceId: input.sourceId,
            branch: input.branch,
            commitSha: input.commitSha,
            createdAt: '2026-08-15T00:00:00.000Z',
            files: input.files,
            chunks: input.chunks,
        };
    }
}

class FakeGitLabSource implements GitLabDocsSource {
    branchCalls = 0;
    treeRefs: string[] = [];
    fileRefs: string[] = [];
    failBranchLookup = false;

    getSourceId(): string {
        return 'gitlab|project';
    }

    async getBranchCommitSha(): Promise<string> {
        this.branchCalls++;

        if (this.failBranchLookup) {
            throw new Error('GitLab unavailable');
        }

        return 'commit-sha';
    }

    async getMarkdownFiles(ref: string): Promise<string[]> {
        this.treeRefs.push(ref);
        return ['docs/guide.md'];
    }

    async getFile(path: string, ref: string): Promise<string> {
        this.fileRefs.push(ref);
        return `# Guide\n\nContent for ${path}`;
    }
}

test('builds and reads one immutable GitLab snapshot', async () => {
    const source = new FakeGitLabSource();
    const cache = new MemoryCache();
    const indexService = new GitLabDocsIndexService(
        source,
        cache,
        'feature',
    );

    const stats = await indexService.buildIndex(false);

    assert.equal(stats.source, 'gitlab');
    assert.equal(stats.commitSha, 'commit-sha');
    assert.deepEqual(source.treeRefs, ['commit-sha']);
    assert.deepEqual(source.fileRefs, ['commit-sha']);
    assert.equal(cache.saveCalls, 1);

    const docsService = new DocsService(
        source,
        () => indexService.getSnapshot(),
    );
    const readResult = await docsService.read(
        'docs/guide.md',
        1,
        2,
    );

    assert.equal(readResult.ref, 'commit-sha');
    assert.equal(readResult.startLine, 1);
    assert.equal(readResult.endLine, 2);
    assert.equal(source.fileRefs.at(-1), 'commit-sha');
});

test('uses cache on startup and bypasses it on force refresh', async () => {
    const source = new FakeGitLabSource();
    const cache = new MemoryCache();

    const firstService = new GitLabDocsIndexService(
        source,
        cache,
        'main',
    );
    await firstService.buildIndex(false);

    source.treeRefs = [];
    source.fileRefs = [];

    const secondService = new GitLabDocsIndexService(
        source,
        cache,
        'main',
    );
    const cachedStats = await secondService.buildIndex(false);

    assert.equal(cachedStats.source, 'cache');
    assert.deepEqual(source.treeRefs, []);
    assert.deepEqual(source.fileRefs, []);

    const refreshedStats = await secondService.buildIndex(true);

    assert.equal(refreshedStats.source, 'gitlab');
    assert.deepEqual(source.treeRefs, ['commit-sha']);
    assert.deepEqual(source.fileRefs, ['commit-sha']);
});

test('falls back to a matching cache when GitLab is unavailable', async () => {
    const source = new FakeGitLabSource();
    const cache = new MemoryCache();
    const warmService = new GitLabDocsIndexService(
        source,
        cache,
        'main',
    );
    await warmService.buildIndex(false);

    source.failBranchLookup = true;

    const fallbackService = new GitLabDocsIndexService(
        source,
        cache,
        'main',
    );
    const stats = await fallbackService.buildIndex(false);

    assert.equal(stats.source, 'cache');
    assert.equal(stats.commitSha, 'commit-sha');
    assert.match(stats.cacheWarning ?? '', /cached snapshot/);
    assert.match(stats.lastError ?? '', /GitLab unavailable/);
});

test('coalesces concurrent index rebuilds into one build', async () => {
    const source = new FakeGitLabSource();
    const cache = new MemoryCache();
    const service = new GitLabDocsIndexService(
        source,
        cache,
        'main',
    );

    const [first, second] = await Promise.all([
        service.buildIndex(true),
        service.buildIndex(true),
    ]);

    assert.equal(source.branchCalls, 1);
    assert.equal(cache.saveCalls, 1);
    assert.deepEqual(first, second);
});
