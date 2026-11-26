# apple-notes-mcp

A local [MCP](https://modelcontextprotocol.io) server that gives Claude access to your Apple Notes on macOS. It talks to Notes.app through `osascript` (JXA) over stdio.

## Requirements

- macOS with Notes.app
- Node.js 20+

## Setup

```sh
npm install
npm run build
```

### Claude Code

```sh
claude mcp add apple-notes --scope user -- node /absolute/path/to/apple-notes-mcp/build/index.js
```

### Claude Desktop

Add to `~/Library/Application Support/Claude/claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "apple-notes": {
      "command": "node",
      "args": ["/absolute/path/to/apple-notes-mcp/build/index.js"]
    }
  }
}
```

On first use macOS asks whether the host app (terminal or Claude Desktop) may control Notes. Allow it. If you dismissed the prompt, enable it under System Settings → Privacy & Security → Automation.

## Tools

| Tool | Description |
|---|---|
| `list_folders` | List all folders with note counts. |
| `list_notes` | List notes, most recently modified first. Optional `folder` and `limit` (default 25, max 200). Returns ids, not content. |
| `search_notes` | Case-insensitive substring search over title and body. Optional `limit` (default 20, max 100). |
| `read_note` | Read a note's plain-text content by `id`. |
| `create_note` | Create a note from `title`, `body` and optional `folder`. |
| `append_to_note` | Append plain text to the end of an existing note by `id`. |

Typical flow: `search_notes` or `list_notes` to get an id, then `read_note`.

There is deliberately no delete or overwrite tool, so Claude cannot destroy a note.

## Development

```sh
npm run build   # compile src/ to build/
npm start       # run the server on stdio
```

Source layout:

- `src/index.ts` — MCP tool definitions
- `src/notes.ts` — Notes.app access via JXA

Notes on the implementation:

- Arguments are passed to `osascript` as JSON via argv, never interpolated into the script, so note content cannot inject code.
- JXA makes one Apple Event per property access. Listing and search therefore read properties in bulk and resolve folder names only for the final page of results.

## Limitations

- Local only; works on the Mac where Notes.app runs.
- Rich content (checklists, tables, attachments, drawings) is returned as plain text. Appended text is added as plain paragraphs.
- Password-locked notes cannot be read.
- Search scans the whole library, so it is slower on very large libraries (about 4s on a few thousand notes).
