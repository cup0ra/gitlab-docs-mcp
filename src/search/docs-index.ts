import MiniSearch from 'minisearch';

import type { MarkdownChunk } from '../utils/markdown.js';

interface IndexedChunk extends MarkdownChunk {
    id: string;
}

export interface DocsSearchResult {
    path: string;
    heading: string;
    startLine: number;
    endLine: number;
    score: number;
    content: string;
    truncated: boolean;
}

export class DocsIndex {
    private index: MiniSearch<IndexedChunk>;

    constructor() {
        this.index = this.createIndex();
    }

    rebuild(chunks: MarkdownChunk[]): void {
        this.index = this.createIndex();

        const documents = chunks.map((chunk, index) => ({
            ...chunk,
            id: `${chunk.path}:${chunk.startLine}:${index}`,
        }));

        this.index.addAll(documents);
    }

    search(
        query: string,
        limit = 5,
        maxContentLength = 2000,
        path?: string,
    ): DocsSearchResult[] {
        const normalizedQuery = query.trim();
        const normalizedPath = path
            ?.trim()
            .replace(/^\/+/, '')
            .replace(/\/+$/, '');

        if (!normalizedQuery) {
            return [];
        }

        const results = this.index.search(
            normalizedQuery,
            normalizedPath
                ? {
                    filter: (result) => {
                        const resultPath = String(result.path);

                        return (
                            resultPath === normalizedPath ||
                            resultPath.startsWith(
                                `${normalizedPath}/`,
                            )
                        );
                    },
                }
                : undefined,
        );

        const exactQuery = normalizeForExactMatch(normalizedQuery);
        const rankedResults = results
            .map((result) => ({
                result,
                exactMatchPriority: getExactMatchPriority(
                    exactQuery,
                    result,
                ),
            }))
            .sort((left, right) => {
                if (
                    left.exactMatchPriority !==
                    right.exactMatchPriority
                ) {
                    return (
                        right.exactMatchPriority -
                        left.exactMatchPriority
                    );
                }

                return right.result.score - left.result.score;
            });

        return rankedResults
            .slice(0, Math.max(0, limit))
            .map(({result}) => {
                const content = String(result.content ?? '');

                const truncated =
                    content.length > maxContentLength;

                return {
                    path: String(result.path),
                    heading: String(result.heading),
                    startLine: Number(result.startLine),
                    endLine: Number(result.endLine),
                    score: result.score,

                    content: truncated
                        ? `${content.slice(0, maxContentLength)}…`
                        : content,

                    truncated,
                };
            });
    }

    private createIndex(): MiniSearch<IndexedChunk> {
        return new MiniSearch<IndexedChunk>({
            fields: [
                'heading',
                'content',
                'path',
            ],

            storeFields: [
                'path',
                'heading',
                'content',
                'startLine',
                'endLine',
            ],

            searchOptions: {
                prefix: true,
                fuzzy: 0.2,

                boost: {
                    heading: 3,
                    path: 2,
                    content: 1,
                },
            },
        });
    }
}

function getExactMatchPriority(
    exactQuery: string,
    result: Record<string, unknown>,
): number {
    if (!exactQuery) {
        return 0;
    }

    const normalizedHeading = normalizeForExactMatch(
        String(result.heading),
    );

    if (normalizedHeading === exactQuery) {
        return 5;
    }

    if (normalizedHeading.endsWith(exactQuery)) {
        return 4;
    }

    if (normalizedHeading.includes(exactQuery)) {
        return 3;
    }

    if (
        normalizeForExactMatch(String(result.path))
            .includes(exactQuery)
    ) {
        return 2;
    }

    if (
        normalizeForExactMatch(String(result.content))
            .includes(exactQuery)
    ) {
        return 1;
    }

    return 0;
}

function normalizeForExactMatch(value: string): string {
    return value
        .normalize('NFKC')
        .toLocaleLowerCase()
        .replace(/[`*_]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}
