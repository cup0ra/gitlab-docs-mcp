#!/usr/bin/env node

import {McpServer} from '@modelcontextprotocol/sdk/server/mcp.js';
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';

import dotenv from 'dotenv';
import {z} from 'zod';

import {DocsCache} from './cache/docs-cache.js';
import {GitLabClient} from './gitlab/gitlab.client.js';
import {DocsService} from './services/docs.service.js';
import {GitLabDocsIndexService} from './services/gitlab-docs-index.service.js';

const packageMetadata: unknown = JSON.parse(readFileSync(
    new URL('../package.json', import.meta.url),
    'utf8',
));
const packageVersion = z.object({
    version: z.string().min(1),
}).parse(packageMetadata).version;

dotenv.config({
    path: resolve(process.cwd(), '.env'),
    quiet: true,
});

const {
    GITLAB_URL,
    GITLAB_TOKEN,
    GITLAB_PROJECT_ID,
    GITLAB_BRANCH = 'main',
} = process.env;
const cachePath = process.env.GITLAB_DOCS_CACHE_PATH?.trim()
    || '.docs-cache.json';

if (!GITLAB_URL || !GITLAB_TOKEN || !GITLAB_PROJECT_ID) {
    throw new Error(
        'GITLAB_URL, GITLAB_TOKEN and GITLAB_PROJECT_ID are required',
    );
}

const server = new McpServer({
    name: 'gitlab-docs-mcp',
    version: packageVersion,
});

const gitlabClient = new GitLabClient(
    GITLAB_URL,
    GITLAB_TOKEN,
    GITLAB_PROJECT_ID,
);

const docsCache = new DocsCache(
    resolve(process.cwd(), cachePath),
);

const docsIndexService = new GitLabDocsIndexService(
    gitlabClient,
    docsCache,
    GITLAB_BRANCH,
);

const docsService = new DocsService(
    gitlabClient,
    () => docsIndexService.getSnapshot(),
);

const textResult = (value: unknown) => ({
    content: [
        {
            type: 'text' as const,
            text:
                typeof value === 'string'
                    ? value
                    : JSON.stringify(value, null, 2),
        },
    ],
});

const errorResult = (
    error: unknown,
    fallbackMessage: string,
) => ({
    isError: true,
    content: [
        {
            type: 'text' as const,
            text:
                error instanceof Error
                    ? error.message
                    : fallbackMessage,
        },
    ],
});

server.tool(
    'search_docs',
    `Search the project's GitLab documentation.

Optionally restrict the search to a specific file or directory using path.
Use this tool for project features, architecture, business logic, APIs,
configuration, or implementation details.`,
    {
        query: z
            .string()
            .trim()
            .min(1)
            .describe('Question or keywords to search'),
        path: z
            .string()
            .trim()
            .min(1)
            .optional()
            .describe(
                'Optional repository file or directory path',
            ),
        limit: z
            .number()
            .int()
            .min(1)
            .max(10)
            .default(5),
    },
    async ({query, path, limit}) => {
        try {
            return textResult(
                docsIndexService.search(
                    query,
                    limit,
                    2000,
                    path,
                ),
            );
        } catch (error) {
            return errorResult(
                error,
                'Documentation search failed',
            );
        }
    },
);

server.tool(
    'read_doc',
    `Read a Markdown document from the exact GitLab commit used by the index.

At most 400 lines are returned per call. If truncated is true, call read_doc
again with the next startLine.`,
    {
        path: z
            .string()
            .trim()
            .min(1)
            .refine(
                (path) => path.toLowerCase().endsWith('.md'),
                'Only .md files are allowed',
            ),
        startLine: z.number().int().positive().optional(),
        endLine: z.number().int().positive().optional(),
    },
    async ({path, startLine, endLine}) => {
        try {
            return textResult(
                await docsService.read(
                    path,
                    startLine,
                    endLine,
                ),
            );
        } catch (error) {
            return errorResult(
                error,
                'Failed to read documentation',
            );
        }
    },
);

server.tool(
    'list_docs',
    'List Markdown paths from the same GitLab snapshot used by the search index',
    {},
    async () => {
        try {
            return textResult(docsService.list());
        } catch (error) {
            return errorResult(
                error,
                'Failed to list documentation',
            );
        }
    },
);

server.tool(
    'refresh_docs_index',
    'Force a rebuild from the current configured GitLab branch',
    {},
    async () => {
        try {
            return textResult({
                status: 'ok',
                ...await docsIndexService.buildIndex(true),
            });
        } catch (error) {
            return errorResult(
                error,
                'Failed to rebuild documentation index',
            );
        }
    },
);

server.tool(
    'docs_index_status',
    'Return documentation index source, snapshot and build statistics',
    {},
    async () => textResult(docsIndexService.getStats()),
);

const transport = new StdioServerTransport();

await docsIndexService.buildIndex(false);
await server.connect(transport);
