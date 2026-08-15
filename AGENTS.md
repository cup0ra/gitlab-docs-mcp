# GitLab Documentation MCP Server

## Project Goal

This project implements a custom Model Context Protocol (MCP) server for searching project documentation stored as Markdown files in a GitLab repository.

The primary goal is to allow AI clients such as Claude Code to find and read relevant project documentation without loading the entire GitLab repository into the model context.

The intended workflow is:

User question
→ Claude
→ MCP `search_docs`
→ local search index
→ relevant Markdown chunks
→ optionally `read_doc`
→ Claude answer

The MCP server should minimize the amount of documentation sent to the LLM context.

---

## Technology Stack

- Node.js
- TypeScript
- Model Context Protocol SDK
- Zod
- MiniSearch
- GitLab REST API
- stdio MCP transport
- dotenv for local development

---

## Current Data Source

Documentation is stored in a GitLab repository.

Configuration is provided through environment variables:

- `GITLAB_URL`
- `GITLAB_TOKEN`
- `GITLAB_PROJECT_ID`
- `GITLAB_BRANCH`
- `GITLAB_DOCS_CACHE_PATH` (optional)

Do not hardcode credentials or access tokens.

Never commit `.env` files or GitLab access tokens.

---

## Architecture

The current architecture is approximately:

Claude Code
|
| MCP / stdio
v
MCP Server
|
+-- search_docs
+-- read_doc
+-- list_docs
+-- refresh_docs_index
+-- docs_index_status
|
v
GitLabDocsIndexService
|
+-- DocsIndex / MiniSearch
+-- Markdown chunking
+-- DocsCache
|
v
GitLabClient
|
v
GitLab REST API
|
v
Markdown documentation repository

Keep MCP-specific code separated from GitLab access, indexing, parsing, and caching logic.

---

## MCP Tools

### search_docs

Primary documentation search tool.

Searches the local MiniSearch index and returns only the most relevant Markdown chunks.

Input:

- `query` — required search query
- `path` — optional repository path used to restrict search to a directory or specific Markdown file
- `limit` — optional result limit

Examples:

Search globally:

{
"query": "advanced search",
"limit": 5
}

Search inside a directory:

{
"query": "advanced search",
"path": "Business OKF/features/search",
"limit": 5
}

Search inside a specific file:

{
"query": "query builder",
"path": "Business OKF/features/search/advanced-search.md"
}

The tool should return a small number of relevant chunks rather than entire documents.

---

### read_doc

Reads a specific Markdown document or line range directly from GitLab.

Input:

- `path`
- `startLine` — optional
- `endLine` — optional

Typical workflow:

search_docs
→ identify relevant chunk
→ read_doc for additional surrounding context

Prefer small line ranges instead of returning entire large documents.

Only Markdown files should be readable through this tool.

---

### list_docs

Lists Markdown documentation available in the GitLab repository.

It should not load file contents into the LLM context.

---

### refresh_docs_index

Forces rebuilding the documentation search index from GitLab.

Typical use case:

Documentation changed in GitLab
→ refresh_docs_index
→ download current Markdown
→ rebuild chunks
→ rebuild MiniSearch index
→ update cache

---

### docs_index_status

Returns diagnostic information about the current documentation index.

Useful information includes:

- number of indexed files
- number of chunks
- GitLab commit SHA
- index source
- last update time

---

## GitLab Client

GitLab-specific HTTP logic belongs in `GitLabClient`.

Responsibilities include:

- repository tree retrieval
- pagination
- retrieving Markdown files
- retrieving branch commit SHA
- GitLab authentication
- GitLab API error handling

MCP tools should not construct GitLab REST URLs directly.

The client must support repositories containing more than 100 files.

Use pagination when retrieving repository trees.

---

## Search Index

MiniSearch is used as an in-memory full-text search index.

Indexed fields include:

- `heading`
- `content`
- `path`

Ranking should prioritize approximately:

heading > path > content

Search should support:

- prefix matching
- fuzzy matching
- relevance ranking
- result limits
- optional path restriction

Do not return unlimited search results.

---

## Markdown Chunking

Markdown documents are split into smaller chunks before indexing.

Primary splitting strategy:

1. Split by Markdown headings.
2. Preserve heading hierarchy.
3. Split oversized sections into smaller chunks.
4. Keep a small overlap between large sub-chunks.
5. Avoid splitting Markdown tables when possible.
6. Avoid splitting fenced code blocks when possible.

Example:

# Authentication
## Tokens
### Refresh Token

should produce a heading path similar to:

Authentication > Tokens > Refresh Token

Each chunk should contain:

- `path`
- `heading`
- `content`
- `startLine`
- `endLine`

Large sections may produce:

Authentication > Tokens [1/3]
Authentication > Tokens [2/3]
Authentication > Tokens [3/3]

Line ranges must correspond to the actual source document.

---

## Context Efficiency

Context efficiency is a core requirement.

Never solve documentation search by returning the entire repository to the LLM.

Preferred workflow:

search_docs
→ top relevant chunks
→ read_doc only when additional context is required

Search results should have controlled maximum content size.

If a result is truncated, expose that fact so the AI client can call `read_doc`.

---

## Index Building

The MCP server builds a local search index from GitLab Markdown documentation.

Downloading files should use limited concurrency.

Do not send hundreds of simultaneous requests to GitLab.

A small concurrency value such as 5 is preferred unless there is a reason to change it.

---

## Caching

The documentation index may be cached locally. By default, the cache is stored
as `.docs-cache.json` in the process working directory. The location can be
overridden with `GITLAB_DOCS_CACHE_PATH`.

GitLab branch commit SHA is used to determine whether documentation changed.

Startup flow:

Get current GitLab commit SHA
→ compare with cached commit SHA

If unchanged:

load cached chunks
→ rebuild in-memory MiniSearch index

If changed:

retrieve Markdown files from GitLab
→ chunk documents
→ rebuild index
→ update cache

`refresh_docs_index` should be able to force rebuilding regardless of the cached commit SHA.

Cache files must not be committed to Git.

---

## Security

Security requirements:

- Never expose GitLab tokens through MCP responses.
- Never log GitLab tokens.
- Never commit tokens.
- Only allow documentation files that are intentionally supported.
- `read_doc` should only read Markdown documentation.
- Validate all user/tool input with Zod.
- Treat repository paths as untrusted input.
- Do not introduce write access to GitLab unless explicitly required.

The MCP is currently intended to be read-only.

---

## Claude Integration

The server currently uses stdio transport for local Claude Code integration.

Example MCP configuration:

{
"gitlab-docs": {
"type": "stdio",
"command": "npx",
"args": [
"-y",
"@cup0ra/gitlab-docs-mcp"
],
"env": {
"GITLAB_URL": "https://git.epam.com",
"GITLAB_TOKEN": "${GITLAB_PAT}",
"GITLAB_PROJECT_ID": "epm-idev/ui-documentation",
"GITLAB_BRANCH": "main"
}
}
}

For local development, `node /absolute/path/to/dist/index.js` remains supported.
Do not hardcode developer-specific absolute paths in application source code.

---

## Future Direction

Possible future improvements include:

- Streamable HTTP transport
- remote/shared MCP deployment
- authentication for remote MCP
- incremental indexing
- GitLab webhook-based index refresh
- improved ranking
- better Markdown table chunking
- metadata filtering
- multiple GitLab repositories
- multiple documentation scopes
- persistent search indexes
- semantic/vector search if lexical search becomes insufficient

Do not introduce these prematurely unless they solve a concrete requirement.

---

## Development Principles

When modifying this project:

1. Inspect the existing implementation before making changes.
2. Preserve working behavior unless a change is required.
3. Prefer small incremental changes.
4. Keep TypeScript strict.
5. Avoid `any`.
6. Keep GitLab API logic inside `GitLabClient`.
7. Keep Markdown parsing independent from MCP transport.
8. Keep search/index logic independent from GitLab transport.
9. Keep MCP tools thin.
10. Avoid unnecessary dependencies.
11. Keep the server read-only unless explicitly requested otherwise.
12. Optimize for small LLM context usage.
13. Run the TypeScript build after meaningful changes.
14. Do not expose secrets in logs, errors, tests, or generated files.

---

## Working With Codex

Before changing code:

1. Inspect the repository structure.
2. Read this `AGENTS.md`.
3. Inspect the relevant existing implementation.
4. Explain significant architectural changes before implementing them when the request is exploratory.
5. Do not rewrite already working components without a concrete reason.

The source code is the source of truth. If this document disagrees with the implementation, inspect the implementation and point out the discrepancy before changing behavior.

The main product requirement is:

> Allow Claude to efficiently search and read relevant GitLab Markdown documentation without loading the entire documentation repository into the model context.
