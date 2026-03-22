# my-issue

A local, CLI-first issue tracking system optimized for LLM agents and automation workflows.

## Overview

`my-issue` is a Bun-based CLI tool that provides a simple, local, structured Markdown object store for managing issue-like documents. It works well with LLMs, survives outside any one codebase directory, and does not depend on a hosted issue tracker.

## Features

- **Local-first**: Store issues as Markdown files in a `.issues/` directory
- **LLM-optimized**: JSON-first CLI contract with machine-readable error responses
- **Atomic writes**: All mutations are atomic to prevent partial files under concurrent access
- **Optimistic concurrency**: Version-based conflict detection for safe multi-agent usage
- **Flexible metadata**: Support for arbitrary custom frontmatter fields
- **Search & list**: Substring and regex search with deterministic ranking

## Installation

```bash
bun install
```

## Quick Start

```bash
# Initialize a new issue workspace
bun run index.ts init

# Create an issue
echo "# My First Issue\n\nThis is the body." | bun run index.ts create my-first-issue

# List all issues
bun run index.ts list

# Get an issue
bun run index.ts get my-first-issue

# Search issues
bun run index.ts search "first"

# Update metadata
bun run index.ts update-meta my-first-issue --expect-version 1 --set priority=high

# Update body
echo "Updated body content" | bun run index.ts update-body my-first-issue --expect-version 2 --stdin

# Delete an issue
bun run index.ts delete my-first-issue --expect-version 3 --yes
```

## Commands

### `init`
Initialize a new `.issues/` directory in the current repository.

### `create <id>`
Create a new issue. Options:
- `--meta <json>`: JSON metadata object
- `--file <path>`: Read body from file (defaults to stdin)

### `get <id>`
Retrieve an issue. Options:
- `--format <json|markdown>`: Output format (default: json)

### `list`
List all issues sorted by `updatedAt` desc. Options:
- `--format <json|text>`: Output format (default: json)

### `search <query>`
Search issues by id, title, or body. Options:
- `--regex`: Use regex matching instead of substring
- `--limit <n>`: Limit results

### `update-meta <id>`
Update issue metadata with merge semantics. Options:
- `--expect-version <n>`: Required version for optimistic concurrency
- `--set KEY=VALUE`: Set a metadata field (can be repeated)
- `--unset KEY`: Remove a custom field (can be repeated)

### `update-body <id>`
Update issue body content. Options:
- `--expect-version <n>`: Required version for optimistic concurrency
- `--stdin`: Read from stdin
- `--file <path>`: Read from file

### `delete <id>`
Delete an issue. Options:
- `--expect-version <n>`: Required version for optimistic concurrency
- `--yes`: Confirm deletion

### `validate [id]`
Validate issue(s). Options:
- `--all`: Validate all issues in the workspace

## Issue Format

Each issue is a Markdown file with YAML frontmatter:

```markdown
---
title: Issue Title
createdAt: 2024-01-01T00:00:00Z
updatedAt: 2024-01-01T00:00:00Z
version: 1
customField: value
---

Body content in Markdown.
```

## Architecture

The system uses a layered architecture:

- **Domain layer**: Issue entities, IDs, metadata, versions, and error types
- **Codec layer**: Markdown parsing and rendering
- **Repository layer**: Root discovery, filesystem operations, atomic writes
- **Service layer**: Business rules, validation, search, and concurrency
- **CLI layer**: Argument parsing, input/output formatting

## Development

```bash
# Run tests
bun test

# Type check
bunx tsgo
```

## Design Decisions

- Issue IDs map to relative file paths (kebab-case segments)
- Reserved fields: `title`, `createdAt`, `updatedAt`, `version`
- Timestamps in ISO 8601 format
- Version starts at 1 and increments on each mutation
- Atomic writes via temp file + rename
- JSON-first responses with Effect-style envelopes
