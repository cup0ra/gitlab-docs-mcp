export interface MarkdownChunk {
    path: string;
    heading: string;
    content: string;
    startLine: number;
    endLine: number;
}

interface SourceLine {
    text: string;
    lineNumber: number;
    protected: boolean;
}

interface Fence {
    marker: '`' | '~';
    length: number;
}

const MAX_CHUNK_LENGTH = 2000;
const CHUNK_OVERLAP_LINES = 3;

export const MARKDOWN_CHUNKER_VERSION = 2;

export function splitMarkdownIntoChunks(
    path: string,
    markdown: string,
): MarkdownChunk[] {
    const sourceLines = markdown.split('\n');
    const sections: MarkdownChunk[] = [];
    const headingStack: Array<string | undefined> = [];

    let currentLines: SourceLine[] = [];
    let activeFence: Fence | null = null;

    const flushSection = (): void => {
        const parts = splitSection(currentLines);
        const baseHeading =
            headingStack
                .filter((heading): heading is string => Boolean(heading))
                .join(' > ') || 'Document';

        parts.forEach((part, index) => {
            sections.push({
                path,
                heading:
                    parts.length > 1
                        ? `${baseHeading} [${index + 1}/${parts.length}]`
                        : baseHeading,
                content: part.map((line) => line.text).join('\n'),
                startLine: part[0].lineNumber,
                endLine: part[part.length - 1].lineNumber,
            });
        });

        currentLines = [];
    };

    sourceLines.forEach((text, index) => {
        const lineNumber = index + 1;

        if (activeFence) {
            currentLines.push({
                text,
                lineNumber,
                protected: true,
            });

            if (isClosingFence(text, activeFence)) {
                activeFence = null;
            }

            return;
        }

        const openingFence = getOpeningFence(text);

        if (openingFence) {
            activeFence = openingFence;
            currentLines.push({
                text,
                lineNumber,
                protected: true,
            });
            return;
        }

        const headingMatch = text.match(/^(#{1,6})\s+(.+)$/);

        if (headingMatch) {
            flushSection();

            const level = headingMatch[1].length;
            const title = headingMatch[2].trim();

            headingStack.length = level;
            headingStack[level - 1] = title;
            return;
        }

        currentLines.push({
            text,
            lineNumber,
            protected: false,
        });
    });

    flushSection();

    return sections;
}

function splitSection(lines: SourceLine[]): SourceLine[][] {
    const normalizedLines = trimBlankLines(lines);

    if (normalizedLines.length === 0) {
        return [];
    }

    markTableLines(normalizedLines);

    const parts: SourceLine[][] = [];
    let current: SourceLine[] = [];
    let currentLength = 0;
    let hasNewContent = false;

    const pushCurrent = (): void => {
        const normalizedCurrent = trimBlankLines(current);

        if (normalizedCurrent.length > 0) {
            parts.push(normalizedCurrent);
        }

        current = getSafeOverlap(current);
        currentLength = getContentLength(current);
        hasNewContent = false;
    };

    normalizedLines.forEach((line) => {
        const separatorLength = current.length > 0 ? 1 : 0;
        const projectedLength =
            currentLength + separatorLength + line.text.length;
        const canSplitBeforeLine = !line.protected;

        if (
            projectedLength > MAX_CHUNK_LENGTH &&
            current.length > 0 &&
            canSplitBeforeLine
        ) {
            pushCurrent();
        }

        currentLength +=
            (current.length > 0 ? 1 : 0) + line.text.length;
        current.push(line);

        if (line.text.trim() !== '') {
            hasNewContent = true;
        }
    });

    const finalPart = trimBlankLines(current);

    if (finalPart.length > 0 && hasNewContent) {
        parts.push(finalPart);
    }

    return parts;
}

function trimBlankLines(lines: SourceLine[]): SourceLine[] {
    let start = 0;
    let end = lines.length;

    while (start < end && lines[start].text.trim() === '') {
        start++;
    }

    while (end > start && lines[end - 1].text.trim() === '') {
        end--;
    }

    return lines.slice(start, end);
}

function getSafeOverlap(lines: SourceLine[]): SourceLine[] {
    const overlap: SourceLine[] = [];

    for (
        let index = lines.length - 1;
        index >= 0 && overlap.length < CHUNK_OVERLAP_LINES;
        index--
    ) {
        const line = lines[index];

        if (line.protected) {
            break;
        }

        overlap.unshift(line);
    }

    return trimBlankLines(overlap);
}

function getContentLength(lines: SourceLine[]): number {
    if (lines.length === 0) {
        return 0;
    }

    return lines.reduce(
        (length, line, index) =>
            length + line.text.length + (index > 0 ? 1 : 0),
        0,
    );
}

function getOpeningFence(line: string): Fence | null {
    const match = line.match(/^\s*(`{3,}|~{3,})/);

    if (!match) {
        return null;
    }

    return {
        marker: match[1][0] as Fence['marker'],
        length: match[1].length,
    };
}

function isClosingFence(line: string, fence: Fence): boolean {
    const markerPattern = fence.marker === '`' ? '`' : '~';
    const match = line.match(
        new RegExp(`^\\s*(${markerPattern}{${fence.length},})\\s*$`),
    );

    return Boolean(match);
}

function markTableLines(lines: SourceLine[]): void {
    for (let index = 0; index < lines.length - 1; index++) {
        if (lines[index].protected || lines[index + 1].protected) {
            continue;
        }

        if (
            !lines[index].text.includes('|') ||
            !isTableDelimiter(lines[index + 1].text)
        ) {
            continue;
        }

        lines[index].protected = true;
        lines[index + 1].protected = true;

        let tableIndex = index + 2;

        while (
            tableIndex < lines.length &&
            lines[tableIndex].text.trim() !== '' &&
            lines[tableIndex].text.includes('|')
        ) {
            lines[tableIndex].protected = true;
            tableIndex++;
        }

        index = tableIndex - 1;
    }
}

function isTableDelimiter(line: string): boolean {
    return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(
        line,
    );
}
