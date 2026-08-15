import {
    mkdir,
    readFile,
    rename,
    unlink,
    writeFile,
} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {randomUUID} from 'node:crypto';

import {z} from 'zod';

import {
    MARKDOWN_CHUNKER_VERSION,
    type MarkdownChunk,
} from '../utils/markdown.js';

const CACHE_SCHEMA_VERSION = 1;

const markdownChunkSchema = z.object({
    path: z.string(),
    heading: z.string(),
    content: z.string(),
    startLine: z.number().int().positive(),
    endLine: z.number().int().positive(),
});

const docsCacheDataSchema = z.object({
    schemaVersion: z.literal(CACHE_SCHEMA_VERSION),
    chunkerVersion: z.literal(MARKDOWN_CHUNKER_VERSION),
    sourceId: z.string().min(1),
    branch: z.string().min(1),
    commitSha: z.string().min(1),
    createdAt: z.string().datetime(),
    files: z.array(z.string()),
    chunks: z.array(markdownChunkSchema),
});

export type DocsCacheData = z.infer<typeof docsCacheDataSchema>;

export interface DocsCacheSaveInput {
    sourceId: string;
    branch: string;
    commitSha: string;
    files: string[];
    chunks: MarkdownChunk[];
}

export class DocsCache {
    private readonly cachePath: string;

    constructor(cachePath: string) {
        this.cachePath = resolve(cachePath);
    }

    async load(): Promise<DocsCacheData | null> {
        try {
            const content = await readFile(
                this.cachePath,
                'utf8',
            );

            return docsCacheDataSchema.parse(
                JSON.parse(content),
            );
        } catch {
            return null;
        }
    }

    async save(input: DocsCacheSaveInput): Promise<void> {
        const data: DocsCacheData = {
            schemaVersion: CACHE_SCHEMA_VERSION,
            chunkerVersion: MARKDOWN_CHUNKER_VERSION,
            sourceId: input.sourceId,
            branch: input.branch,
            commitSha: input.commitSha,
            createdAt: new Date().toISOString(),
            files: input.files,
            chunks: input.chunks,
        };

        const cacheDirectory = dirname(this.cachePath);

        await mkdir(cacheDirectory, {
            recursive: true,
            mode: 0o700,
        });

        const temporaryPath = resolve(
            cacheDirectory,
            `.docs-cache-${randomUUID()}.tmp`,
        );

        try {
            await writeFile(
                temporaryPath,
                JSON.stringify(data),
                {
                    encoding: 'utf8',
                    mode: 0o600,
                },
            );

            await rename(temporaryPath, this.cachePath);
        } catch (error) {
            await unlink(temporaryPath).catch(() => undefined);
            throw error;
        }
    }
}
