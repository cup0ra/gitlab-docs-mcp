# GitLab Documentation MCP Server

Read-only Model Context Protocol server that indexes Markdown documentation from
a GitLab repository and returns small, relevant chunks to MCP clients.

## Requirements

- Node.js 20 or newer
- A GitLab token with read-only repository access
- A GitLab project containing Markdown documentation

## Configuration

Set the following environment variables directly in the MCP client configuration
or in a local `.env` file at the project root:

```dotenv
GITLAB_URL=https://gitlab.example.com
GITLAB_TOKEN=your-read-only-token
GITLAB_PROJECT_ID=group/project
GITLAB_BRANCH=main
```

`GITLAB_BRANCH` is optional and defaults to `main`. Never commit `.env` or access
tokens. Use the narrowest GitLab token scope that can read the repository.

## Development

```bash
npm install
npm run check
npm run build
npm start
```

`npm run dev` starts the TypeScript source directly. The server uses stdio, so
diagnostic output is written to stderr and stdout remains reserved for MCP.

## MCP tools

- `search_docs` searches the in-memory MiniSearch index. Results are capped at
  2,000 characters each and include source line ranges.
- `read_doc` reads from the exact Git commit indexed by `search_docs`. A call
  returns at most 400 lines and reports whether more lines remain.
- `list_docs` lists Markdown paths from the indexed snapshot without loading file
  contents.
- `refresh_docs_index` forces a new immutable GitLab snapshot and index rebuild.
- `docs_index_status` reports file/chunk counts, branch, commit SHA, source,
  update time and the last build/cache error.

## Index lifecycle

At startup the server resolves the configured branch to a commit SHA. If a
matching, valid cache exists, cached chunks rebuild the in-memory MiniSearch
index. Otherwise the repository tree and every Markdown file are downloaded by
that immutable SHA with concurrency limited to five.

The cache is stored as `.docs-cache.json`, validated before use, written
atomically and ignored by Git. If GitLab is temporarily unavailable during
startup, a valid cache for the configured project and branch is used as a stale
fallback and this is exposed by `docs_index_status`.

## Claude Code example

```json
{
  "gitlab-docs": {
    "type": "stdio",
    "command": "node",
    "args": ["/absolute/path/to/gitlab-docs-mcp/dist/index.js"],
    "env": {
      "GITLAB_URL": "https://gitlab.example.com",
      "GITLAB_TOKEN": "${GITLAB_PAT}",
      "GITLAB_PROJECT_ID": "group/project",
      "GITLAB_BRANCH": "main"
    }
  }
}
```
