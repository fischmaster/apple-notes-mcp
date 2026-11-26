import { execFile } from "node:child_process";

/**
 * Runs a JXA (JavaScript for Automation) script against Notes.app.
 * Arguments are passed as JSON via argv, never interpolated into the script,
 * so note content can't inject code.
 */
function runJxa<T>(body: string, args: unknown): Promise<T> {
  const script = `
    function run(argv) {
      const args = JSON.parse(argv[0]);
      const Notes = Application("Notes");
      ${body}
    }`;
  return new Promise((resolve, reject) => {
    execFile(
      "osascript",
      ["-l", "JavaScript", "-e", script, JSON.stringify(args)],
      { maxBuffer: 64 * 1024 * 1024, timeout: 120_000 },
      (err, stdout, stderr) => {
        if (err) return reject(new Error(stderr.trim() || err.message));
        try {
          resolve(JSON.parse(stdout) as T);
        } catch {
          reject(new Error(`Unexpected osascript output: ${stdout.slice(0, 200)}`));
        }
      },
    );
  });
}

export interface NoteSummary {
  id: string;
  name: string;
  folder: string;
  modified: string;
}

export interface Note extends NoteSummary {
  created: string;
  text: string;
  html: string;
}

const SUMMARY = `
  const summarize = (n) => ({
    id: n.id(),
    name: n.name(),
    folder: n.container().name(),
    modified: n.modificationDate().toISOString(),
  });`;

export const listFolders = () =>
  runJxa<{ name: string; account: string; notes: number }[]>(
    `return JSON.stringify(Notes.accounts().flatMap(a =>
       a.folders().map(f => ({ name: f.name(), account: a.name(), notes: f.notes().length }))));`,
    {},
  );

// Bulk property reads (one Apple Event per property for the whole set) are orders
// of magnitude faster than calling n.name() etc. per note.
const BULK = `
  const bulk = (specifier, limit) => {
    const ids = specifier.id();
    const names = specifier.name();
    const mods = specifier.modificationDate();
    const rows = ids.map((id, i) => ({ id, name: names[i], modified: mods[i].toISOString() }));
    rows.sort((a, b) => b.modified.localeCompare(a.modified));
    return rows.slice(0, limit);
  };
  // Bulk container lookup returns nulls, so resolve folders only for the final page.
  const withFolders = (rows) => rows.map(r => ({
    id: r.id, name: r.name, folder: Notes.notes.byId(r.id).container().name(), modified: r.modified,
  }));`;

export const listNotes = (folder: string | undefined, limit: number) =>
  runJxa<NoteSummary[]>(
    `${BULK}
     const src = args.folder ? Notes.folders.byName(args.folder).notes : Notes.notes;
     return JSON.stringify(withFolders(bulk(src, args.limit)));`,
    { folder, limit },
  );

export const searchNotes = (query: string, limit: number) =>
  runJxa<NoteSummary[]>(
    `${BULK}
     const q = args.query;
     const a = bulk(Notes.notes.whose({ name: { _contains: q } }), args.limit);
     const b = bulk(Notes.notes.whose({ plaintext: { _contains: q } }), args.limit);
     const seen = new Set();
     const out = [...a, ...b].filter(r => !seen.has(r.id) && seen.add(r.id));
     out.sort((x, y) => y.modified.localeCompare(x.modified));
     return JSON.stringify(withFolders(out.slice(0, args.limit)));`,
    { query, limit },
  );

export const readNote = (id: string) =>
  runJxa<Note>(
    `${SUMMARY}
     const n = Notes.notes.byId(args.id);
     return JSON.stringify({
       ...summarize(n),
       created: n.creationDate().toISOString(),
       text: n.plaintext(),
       html: n.body(),
     });`,
    { id },
  );

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Plain text -> Notes HTML: first line becomes the title, blank lines separate paragraphs. */
const toHtml = (title: string, body: string) =>
  `<div><h1>${escapeHtml(title)}</h1></div>` +
  body
    .split("\n")
    .map((l) => `<div>${l.trim() ? escapeHtml(l) : "<br>"}</div>`)
    .join("");

export const createNote = (title: string, body: string, folder?: string) =>
  runJxa<NoteSummary>(
    `${SUMMARY}
     const note = Notes.Note({ body: args.html });
     const target = args.folder ? Notes.folders.byName(args.folder) : Notes.defaultAccount.folders[0];
     target.notes.push(note);
     return JSON.stringify(summarize(note));`,
    { html: toHtml(title, body), folder },
  );

export const appendToNote = (id: string, text: string) =>
  runJxa<NoteSummary>(
    `${SUMMARY}
     const n = Notes.notes.byId(args.id);
     n.body = n.body() + args.html;
     return JSON.stringify(summarize(n));`,
    {
      id,
      html: text
        .split("\n")
        .map((l) => `<div>${l.trim() ? escapeHtml(l) : "<br>"}</div>`)
        .join(""),
    },
  );
