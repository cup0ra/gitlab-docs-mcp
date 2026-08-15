import type {GitLabDocsSource} from './gitlab-docs-index.service.js';
import type {DocsSnapshot} from './gitlab-docs-index.service.js';

const MAX_READ_LINES = 400;

export interface DocReadResult {
    path: string;
    ref: string;
    startLine: number;
    endLine: number;
    totalLines: number;
    truncated: boolean;
    content: string;
}

type SnapshotProvider = () => DocsSnapshot | null;

export class DocsService {
    constructor(
        private readonly gitlabClient: GitLabDocsSource,
        private readonly getSnapshot: SnapshotProvider,
    ) {}

    async read(
        path: string,
        startLine?: number,
        endLine?: number,
    ): Promise<DocReadResult> {
        const normalizedPath = this.normalizePath(path);
        const snapshot = this.requireSnapshot();

        if (!snapshot.files.includes(normalizedPath)) {
            throw new Error(
                'Markdown document was not found in the current documentation index',
            );
        }

        const content = await this.gitlabClient.getFile(
            normalizedPath,
            snapshot.commitSha,
        );
        const lines = content.split('\n');
        const from = startLine ?? 1;
        const requestedTo = endLine ?? lines.length;

        if (from > requestedTo) {
            throw new Error(
                'startLine cannot be greater than endLine',
            );
        }

        if (from > lines.length) {
            throw new Error(
                `startLine exceeds document length (${lines.length} lines)`,
            );
        }

        const to = Math.min(
            requestedTo,
            lines.length,
            from + MAX_READ_LINES - 1,
        );

        return {
            path: normalizedPath,
            ref: snapshot.commitSha,
            startLine: from,
            endLine: to,
            totalLines: lines.length,
            truncated: to < Math.min(requestedTo, lines.length),
            content: lines.slice(from - 1, to).join('\n'),
        };
    }

    list(): string[] {
        return [...this.requireSnapshot().files];
    }

    private requireSnapshot(): DocsSnapshot {
        const snapshot = this.getSnapshot();

        if (!snapshot) {
            throw new Error(
                'Documentation index is not ready',
            );
        }

        return snapshot;
    }

    private normalizePath(path: string): string {
        const normalizedPath = path
            .trim()
            .replace(/^\/+/, '')
            .replace(/\/+$/, '');

        if (
            !normalizedPath ||
            !normalizedPath.toLowerCase().endsWith('.md')
        ) {
            throw new Error('Only .md files are allowed');
        }

        return normalizedPath;
    }
}
