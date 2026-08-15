import {setTimeout as delay} from 'node:timers/promises';

import {z} from 'zod';

const gitLabTreeItemSchema = z.object({
    id: z.string(),
    name: z.string(),
    type: z.enum(['tree', 'blob']),
    path: z.string(),
    mode: z.string(),
});

const gitLabFileSchema = z.object({
    file_name: z.string(),
    file_path: z.string(),
    size: z.number(),
    encoding: z.string(),
    content: z.string(),
    ref: z.string(),
    blob_id: z.string(),
    commit_id: z.string(),
    last_commit_id: z.string(),
});

const gitLabBranchSchema = z.object({
    name: z.string(),
    commit: z.object({
        id: z.string().min(1),
    }),
});

export type GitLabTreeItem = z.infer<typeof gitLabTreeItemSchema>;

type FetchLike = typeof fetch;

export interface GitLabClientOptions {
    fetch?: FetchLike;
    maxAttempts?: number;
    requestTimeoutMs?: number;
}

const RETRYABLE_STATUS_CODES = new Set([
    429,
    502,
    503,
    504,
]);

const DEFAULT_MAX_ATTEMPTS = 3;
const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
const MAX_RETRY_DELAY_MS = 5_000;

export class GitLabClient {
    private readonly baseUrl: string;
    private readonly fetchFn: FetchLike;
    private readonly maxAttempts: number;
    private readonly requestTimeoutMs: number;

    constructor(
        baseUrl: string,
        private readonly token: string,
        private readonly projectId: string,
        options: GitLabClientOptions = {},
    ) {
        this.baseUrl = baseUrl.replace(/\/+$/, '');
        this.fetchFn = options.fetch ?? fetch;
        this.maxAttempts = Math.max(
            1,
            options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
        );
        this.requestTimeoutMs = Math.max(
            1,
            options.requestTimeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS,
        );
    }

    getSourceId(): string {
        return `${this.baseUrl}|${this.projectId}`;
    }

    async getRepositoryTree(
        path?: string,
        recursive = false,
        ref?: string,
    ): Promise<GitLabTreeItem[]> {
        const result: GitLabTreeItem[] = [];

        let page = 1;

        while (true) {
            const params = new URLSearchParams({
                per_page: '100',
                page: String(page),
            });

            if (path) {
                params.set('path', path);
            }

            if (recursive) {
                params.set('recursive', 'true');
            }

            if (ref) {
                params.set('ref', ref);
            }

            const url =
                `${this.baseUrl}/api/v4/projects/` +
                `${encodeURIComponent(this.projectId)}/repository/tree?${params}`;

            const response = await this.request(url);
            const items = z
                .array(gitLabTreeItemSchema)
                .parse(await response.json());

            result.push(...items);

            if (items.length < 100) {
                break;
            }

            page++;
        }

        return result;
    }

    async getFile(
        path: string,
        ref = 'main',
    ): Promise<string> {
        const encodedPath = encodeURIComponent(path);
        const params = new URLSearchParams({ref});

        const url =
            `${this.baseUrl}/api/v4/projects/` +
            `${encodeURIComponent(this.projectId)}` +
            `/repository/files/${encodedPath}?${params}`;

        const response = await this.request(url);
        const file = gitLabFileSchema.parse(
            await response.json(),
        );

        if (file.encoding !== 'base64') {
            throw new Error(
                `Unsupported GitLab file encoding: ${file.encoding}`,
            );
        }

        return Buffer
            .from(file.content, 'base64')
            .toString('utf8');
    }

    async getMarkdownFiles(ref: string): Promise<string[]> {
        const tree = await this.getRepositoryTree(
            undefined,
            true,
            ref,
        );

        return tree
            .filter(
                (item) =>
                    item.type === 'blob' &&
                    item.path.toLowerCase().endsWith('.md'),
            )
            .map((item) => item.path)
            .sort((left, right) => left.localeCompare(right));
    }

    async getBranchCommitSha(
        branch = 'main',
    ): Promise<string> {
        const url =
            `${this.baseUrl}/api/v4/projects/` +
            `${encodeURIComponent(this.projectId)}` +
            `/repository/branches/${encodeURIComponent(branch)}`;

        const response = await this.request(url);
        const data = gitLabBranchSchema.parse(
            await response.json(),
        );

        return data.commit.id;
    }

    private async request(url: string): Promise<Response> {
        let lastError: unknown;

        for (
            let attempt = 1;
            attempt <= this.maxAttempts;
            attempt++
        ) {
            try {
                const response = await this.fetchFn(url, {
                    headers: {
                        'PRIVATE-TOKEN': this.token,
                    },
                    signal: AbortSignal.timeout(
                        this.requestTimeoutMs,
                    ),
                });

                if (response.ok) {
                    return response;
                }

                if (
                    !RETRYABLE_STATUS_CODES.has(response.status) ||
                    attempt === this.maxAttempts
                ) {
                    throw new Error(
                        `GitLab API error: ${response.status} ${response.statusText}`,
                    );
                }

                await delay(
                    this.getRetryDelayMs(response, attempt),
                );
            } catch (error) {
                lastError = error;

                if (
                    error instanceof Error &&
                    error.message.startsWith('GitLab API error:')
                ) {
                    throw error;
                }

                if (attempt === this.maxAttempts) {
                    break;
                }

                await delay(this.getBackoffDelayMs(attempt));
            }
        }

        throw new Error(
            lastError instanceof Error
                ? `GitLab request failed: ${lastError.message}`
                : 'GitLab request failed',
        );
    }

    private getRetryDelayMs(
        response: Response,
        attempt: number,
    ): number {
        const retryAfter = response.headers.get('retry-after');

        if (retryAfter) {
            const seconds = Number(retryAfter);

            if (Number.isFinite(seconds) && seconds >= 0) {
                return Math.min(
                    seconds * 1000,
                    MAX_RETRY_DELAY_MS,
                );
            }
        }

        return this.getBackoffDelayMs(attempt);
    }

    private getBackoffDelayMs(attempt: number): number {
        return Math.min(
            250 * 2 ** (attempt - 1),
            MAX_RETRY_DELAY_MS,
        );
    }
}
