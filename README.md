# GitLab Documentation MCP Server

Read-only Model Context Protocol server that indexes Markdown documentation from
a GitLab repository and returns small, relevant chunks to MCP clients.

## Installation

Run the server directly without a global installation:

```bash
npx -y @cup0ra/gitlab-docs-mcp
```

Or install its CLI globally:

```bash
npm install --global @cup0ra/gitlab-docs-mcp
gitlab-docs-mcp
```

## Requirements

- Node.js 20 or newer
- A GitLab token with read-only repository access
- A GitLab project containing Markdown documentation

## Configuration

Set the following environment variables directly in the MCP client configuration
or in a `.env` file in the process working directory:

```dotenv
GITLAB_URL=https://gitlab.example.com
GITLAB_TOKEN=your-read-only-token
GITLAB_PROJECT_ID=group/project
GITLAB_BRANCH=main
# Optional; relative paths are resolved from the working directory
GITLAB_DOCS_CACHE_PATH=.docs-cache.json
```

`GITLAB_BRANCH` defaults to `main`, and `GITLAB_DOCS_CACHE_PATH` defaults to
`.docs-cache.json`. Never commit `.env`, cache files, or access tokens. Use the
narrowest GitLab token scope that can read the repository.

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

The cache is stored in the process working directory by default, validated before
use, written atomically with owner-only file permissions, and ignored by this
repository. Parent directories are created when necessary. Set
`GITLAB_DOCS_CACHE_PATH` to use another location. If GitLab is temporarily
unavailable during startup, a valid cache for the configured project and branch
is used as a stale fallback and this is exposed by `docs_index_status`.

## Claude Code example

```json
{
  "gitlab-docs": {
    "type": "stdio",
    "command": "npx",
    "args": ["-y", "@cup0ra/gitlab-docs-mcp"],
    "env": {
      "GITLAB_URL": "https://gitlab.example.com",
      "GITLAB_TOKEN": "${GITLAB_PAT}",
      "GITLAB_PROJECT_ID": "group/project",
      "GITLAB_BRANCH": "main"
    }
  }
}
```
