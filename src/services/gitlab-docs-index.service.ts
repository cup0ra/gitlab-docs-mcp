import {DocsIndex} from '../search/docs-index.js';
import type {
    DocsCacheData,
    DocsCacheSaveInput,
} from '../cache/docs-cache.js';
import {
    splitMarkdownIntoChunks,
    type MarkdownChunk,
} from '../utils/markdown.js';
import {mapWithConcurrency} from '../utils/async.js';

export interface GitLabDocsSource {
    getSourceId(): string;
    getBranchCommitSha(branch: string): Promise<string>;
    getMarkdownFiles(ref: string): Promise<string[]>;
    getFile(path: string, ref: string): Promise<string>;
}

export interface DocsCacheStore {
    load(): Promise<DocsCacheData | null>;
    save(input: DocsCacheSaveInput): Promise<void>;
}

export interface IndexStats {
    files: number;
    chunks: number;
    commitSha: string | null;
    branch: string;
    source: 'none' | 'cache' | 'gitlab';
    updatedAt: string | null;
    building: boolean;
    lastError: string | null;
    cacheWarning: string | null;
}

export interface DocsSnapshot {
    commitSha: string;
    files: string[];
}

export class GitLabDocsIndexService {
    private index = new DocsIndex();
    private files: string[] = [];
    private buildPromise: Promise<IndexStats> | null = null;

    private stats: IndexStats;

    constructor(
        private readonly gitlabClient: GitLabDocsSource,
        private readonly cache: DocsCacheStore,
        private readonly branch = 'main',
    ) {
        this.stats = {
            files: 0,
            chunks: 0,
            commitSha: null,
            branch,
            source: 'none',
            updatedAt: null,
            building: false,
            lastError: null,
            cacheWarning: null,
        };
    }

    async buildIndex(force = false): Promise<IndexStats> {
        if (this.buildPromise) {
            return this.buildPromise;
        }

        const buildPromise = this.performBuild(force);
        this.buildPromise = buildPromise;

        try {
            return await buildPromise;
        } finally {
            if (this.buildPromise === buildPromise) {
                this.buildPromise = null;
            }
        }
    }

    search(
        query: string,
        limit = 5,
        maxContentLength = 2000,
        path?: string,
    ) {
        return this.index.search(
            query,
            limit,
            maxContentLength,
            path,
        );
    }

    getStats(): IndexStats {
        return {...this.stats};
    }

    getSnapshot(): DocsSnapshot | null {
        if (!this.stats.commitSha) {
            return null;
        }

        return {
            commitSha: this.stats.commitSha,
            files: [...this.files],
        };
    }

    private async performBuild(force: boolean): Promise<IndexStats> {
        this.stats = {
            ...this.stats,
            building: true,
            lastError: null,
            cacheWarning: null,
        };

        try {
            const commitSha =
                await this.gitlabClient.getBranchCommitSha(
                    this.branch,
                );

            if (!force) {
                const cached = await this.cache.load();

                if (this.isCacheMatch(cached, commitSha)) {
                    const nextIndex = this.createIndex(
                        cached.chunks,
                    );

                    this.index = nextIndex;
                    this.files = [...cached.files];
                    this.stats = {
                        files: cached.files.length,
                        chunks: cached.chunks.length,
                        commitSha,
                        branch: this.branch,
                        source: 'cache',
                        updatedAt: cached.createdAt,
                        building: false,
                        lastError: null,
                        cacheWarning: null,
                    };

                    console.error(
                        `Documentation index loaded from cache: ${this.stats.files} files, ${this.stats.chunks} chunks`,
                    );

                    return this.getStats();
                }
            }

            console.error(
                'Building documentation index from GitLab...',
            );

            const files =
                await this.gitlabClient.getMarkdownFiles(
                    commitSha,
                );

            const fileChunks = await mapWithConcurrency(
                files,
                5,
                async (path) => {
                    const markdown =
                        await this.gitlabClient.getFile(
                            path,
                            commitSha,
                        );

                    return splitMarkdownIntoChunks(
                        path,
                        markdown,
                    );
                },
            );

            const chunks = fileChunks.flat();
            const nextIndex = this.createIndex(chunks);
            let cacheWarning: string | null = null;

            try {
                await this.cache.save({
                    sourceId: this.gitlabClient.getSourceId(),
                    branch: this.branch,
                    commitSha,
                    files,
                    chunks,
                });
            } catch {
                cacheWarning =
                    'Index is available, but the local cache could not be saved';
                console.error(cacheWarning);
            }

            this.index = nextIndex;
            this.files = [...files];
            this.stats = {
                files: files.length,
                chunks: chunks.length,
                commitSha,
                branch: this.branch,
                source: 'gitlab',
                updatedAt: new Date().toISOString(),
                building: false,
                lastError: null,
                cacheWarning,
            };

            console.error(
                `Documentation index rebuilt: ${this.stats.files} files, ${this.stats.chunks} chunks`,
            );

            return this.getStats();
        } catch (error) {
            if (!force) {
                const fallback = await this.cache.load();

                if (this.isCacheSourceMatch(fallback)) {
                    this.index = this.createIndex(fallback.chunks);
                    this.files = [...fallback.files];
                    this.stats = {
                        files: fallback.files.length,
                        chunks: fallback.chunks.length,
                        commitSha: fallback.commitSha,
                        branch: this.branch,
                        source: 'cache',
                        updatedAt: fallback.createdAt,
                        building: false,
                        lastError:
                            error instanceof Error
                                ? error.message
                                : 'GitLab index refresh failed',
                        cacheWarning:
                            'Using the last cached snapshot because GitLab is unavailable',
                    };

                    console.error(this.stats.cacheWarning);
                    return this.getStats();
                }
            }

            this.stats = {
                ...this.stats,
                building: false,
                lastError:
                    error instanceof Error
                        ? error.message
                        : 'Failed to build documentation index',
            };

            throw error;
        }
    }

    private isCacheMatch(
        cached: DocsCacheData | null,
        commitSha: string,
    ): cached is DocsCacheData {
        return Boolean(
            this.isCacheSourceMatch(cached) &&
            cached.commitSha === commitSha,
        );
    }

    private isCacheSourceMatch(
        cached: DocsCacheData | null,
    ): cached is DocsCacheData {
        return Boolean(
            cached &&
            cached.sourceId === this.gitlabClient.getSourceId() &&
            cached.branch === this.branch,
        );
    }

    private createIndex(chunks: MarkdownChunk[]): DocsIndex {
        const index = new DocsIndex();
        index.rebuild(chunks);
        return index;
    }
}
