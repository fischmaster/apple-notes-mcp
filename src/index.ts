#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import * as notes from "./notes.js";

const server = new McpServer({ name: "apple-notes", version: "0.1.0" });

const ok = (data: unknown) => ({
  content: [{ type: "text" as const, text: typeof data === "string" ? data : JSON.stringify(data, null, 2) }],
});

// Wrap handlers so Notes/AppleScript failures come back as tool errors, not crashes.
const safe =
  <A>(fn: (a: A) => Promise<unknown>) =>
  async (a: A) => {
    try {
      return ok(await fn(a));
    } catch (e) {
      return { isError: true, content: [{ type: "text" as const, text: (e as Error).message }] };
    }
  };

server.registerTool(
  "list_folders",
  { description: "List all Apple Notes folders with note counts.", annotations: { readOnlyHint: true } },
  safe(() => notes.listFolders()),
);

server.registerTool(
  "list_notes",
  {
    description: "List notes (most recently modified first), optionally within one folder. Returns ids, not content.",
    inputSchema: {
      folder: z.string().optional().describe("Folder name; omit for all notes"),
      limit: z.number().int().min(1).max(200).default(25),
    },
    annotations: { readOnlyHint: true },
  },
  safe(({ folder, limit }) => notes.listNotes(folder, limit)),
);

server.registerTool(
  "search_notes",
  {
    description: "Search notes by title or body text (case-insensitive substring). Returns ids; use read_note for content.",
    inputSchema: {
      query: z.string().min(1),
      limit: z.number().int().min(1).max(100).default(20),
    },
    annotations: { readOnlyHint: true },
  },
  safe(({ query, limit }) => notes.searchNotes(query, limit)),
);

server.registerTool(
  "read_note",
  {
    description: "Read a note's full plain-text content by id (from list_notes/search_notes).",
    inputSchema: { id: z.string().describe("Note id, e.g. x-coredata://...") },
    annotations: { readOnlyHint: true },
  },
  safe(async ({ id }) => {
    const { html: _html, ...rest } = await notes.readNote(id);
    return rest;
  }),
);

server.registerTool(
  "create_note",
  {
    description: "Create a new note. Plain text body; the title becomes the note's first line.",
    inputSchema: {
      title: z.string().min(1),
      body: z.string().default(""),
      folder: z.string().optional().describe("Folder name; defaults to the default account's first folder"),
    },
  },
  safe(({ title, body, folder }) => notes.createNote(title, body, folder)),
);

server.registerTool(
  "append_to_note",
  {
    description: "Append plain text to the end of an existing note. Non-destructive.",
    inputSchema: { id: z.string(), text: z.string().min(1) },
  },
  safe(({ id, text }) => notes.appendToNote(id, text)),
);

await server.connect(new StdioServerTransport());
