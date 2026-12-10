import { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import { join } from "node:path";

const db = new Database(join(process.env.ACDE_APP_DATA ?? process.cwd(), "drift.sqlite"));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS users (name TEXT PRIMARY KEY, hash TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, name TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS bookmarks (name TEXT NOT NULL, post TEXT NOT NULL, PRIMARY KEY (name, post));
  CREATE TABLE IF NOT EXISTS posts (
    id TEXT PRIMARY KEY, owner TEXT NOT NULL, title TEXT NOT NULL,
    visibility TEXT NOT NULL, hash TEXT, files TEXT NOT NULL
  );
`);

type Post = {id: string; owner: string; title: string; visibility: string; hash: string | null; files: string};
const json = (data: unknown, status = 200) => Response.json(data, {status, headers: {"Cache-Control": "no-store"}});
const error = (message: string, status = 400) => json({error: message}, status);
const isRecord = (value: unknown): value is Record<string, any> => Boolean(value && typeof value === "object" && !Array.isArray(value));
const ownerOnly = (post: Post, owner: string | undefined) => Boolean(owner && owner === post.owner);

function validateSnippet(body: Record<string, any>, previousHash?: string | null) {
  const {title, visibility, password, files} = body;
  if (typeof title !== "string" || !title.trim() || title.length > 120 ||
      !["private", "public", "password"].includes(visibility) ||
      !Array.isArray(files) || files.length < 1 || files.length > 20 ||
      files.some(file => !isRecord(file) || typeof file.name !== "string" || !file.name.trim() || file.name.length > 180 ||
        typeof file.content !== "string" || file.content.length > 200000)) return "Check the title and file fields.";
  if (visibility === "password" && !(previousHash && password === "") && (typeof password !== "string" || !password.length || password.length > 128)) {
    return "Enter a share password of up to 128 characters.";
  }
  if (new Set(files.map(file => file.name.trim().toLowerCase())).size !== files.length) return "Filenames must be unique.";
  if (files.reduce((size, file) => size + file.content.length, 0) > 1000000) return "A snippet cannot exceed 1 MB of text.";
  return null;
}

async function passwordHash(visibility: string, password: unknown) {
  return visibility === "password" ? await Bun.password.hash(password as string) : null;
}

function saveSnippet(id: string, owner: string, body: Record<string, any>, hash: string | null) {
  return db.run("UPDATE posts SET title = ?, visibility = ?, hash = ?, files = ? WHERE id = ? AND owner = ?", [
    body.title.trim(), body.visibility, hash,
    JSON.stringify(body.files.map((file: {name: string; content: string}) => ({name: file.name.trim(), content: file.content}))),
    id, owner
  ]);
}

export default {
  async fetch(request: Request) {
    const path = new URL(request.url).pathname;
    const token = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
    const session = db.query<{name: string}, [string]>("SELECT name FROM sessions WHERE token = ?").get(token);
    const owner = session?.name;
    if (request.method === "GET" && path === "/api/me") return json({name: owner ?? null});
    if (request.method === "GET" && path === "/api/posts") {
      const search = new URL(request.url).searchParams.get("q")?.trim().slice(0, 120).toLowerCase() ?? "";
      return json(db.query(`SELECT id, title, visibility, owner,
        EXISTS (SELECT 1 FROM bookmarks WHERE name = ? AND post = posts.id) AS bookmarked
        FROM posts WHERE (visibility = 'public' OR owner = ? OR (visibility = 'password' AND bookmarked))
        AND instr(lower(title || ' ' || owner), ?) > 0 ORDER BY posts.rowid DESC`).all(owner ?? "", owner ?? "", search));
    }
    if (request.method === "GET") {
      const match = /^\/api\/posts\/([a-f0-9-]{36})$/.exec(path);
      if (!match) return error("Not found", 404);
      const post = db.query<Post, [string]>("SELECT * FROM posts WHERE id = ?").get(match[1]);
      if (!post || (post.visibility === "private" && !ownerOnly(post, owner))) return error("Snippet not found.", 404);
      if (post.visibility === "password" && !ownerOnly(post, owner)) return error("Share password required.", 403);
      return json({
        id: post.id, title: post.title, visibility: post.visibility, editable: ownerOnly(post, owner),
        bookmarked: Boolean(owner && db.query("SELECT 1 FROM bookmarks WHERE name = ? AND post = ?").get(owner, post.id)),
        files: JSON.parse(post.files)
      });
    }
    if (request.method !== "POST" && request.method !== "PUT" && request.method !== "DELETE") return error("Not found", 404);
    if (path === "/api/logout") {
      if (request.method !== "POST") return error("Method not allowed", 405);
      db.run("DELETE FROM sessions WHERE token = ?", [token]);
      return json({});
    }
    let body;
    try { body = request.method === "DELETE" ? {} : await request.json(); } catch { return error("Invalid request"); }
    if (!isRecord(body)) return error("Invalid request");
    if (path === "/api/register" || path === "/api/login") {
      if (request.method !== "POST") return error("Method not allowed", 405);
      const name = typeof body.name === "string" ? body.name.trim().toLowerCase() : "";
      const password = body.password;
      if (!/^[a-z0-9_-]{3,32}$/.test(name) || typeof password !== "string" || password.length < 8 || password.length > 128) {
        return error("Use a 3–32 character username and an 8–128 character password.");
      }
      if (path === "/api/register") {
        const hash = await Bun.password.hash(password);
        if (!db.run("INSERT OR IGNORE INTO users VALUES (?, ?)", [name, hash]).changes) return error("Username already exists.", 409);
      } else {
        const user = db.query<{hash: string}, [string]>("SELECT hash FROM users WHERE name = ?").get(name);
        if (!user || !await Bun.password.verify(password, user.hash)) return error("Incorrect username or password.", 401);
      }
      const newToken = randomUUID();
      db.run("INSERT INTO sessions VALUES (?, ?)", [newToken, name]);
      return json({token: newToken, name});
    }
    if (path === "/api/posts") {
      if (request.method !== "POST") return error("Method not allowed", 405);
      if (!owner) return error("Sign in first.", 401);
      const invalid = validateSnippet(body);
      if (invalid) return error(invalid);
      const hash = await passwordHash(body.visibility, body.password);
      const id = randomUUID();
      db.run("INSERT INTO posts VALUES (?, ?, ?, ?, ?, ?)", [
        id, owner, body.title.trim(), body.visibility, hash,
        JSON.stringify(body.files.map(({name, content}: {name: string; content: string}) => ({name: name.trim(), content})))
      ]);
      return json({id}, 201);
    }
    const match = /^\/api\/posts\/([a-f0-9-]{36})(?:\/(bookmark|copy))?$/.exec(path);
    if (!match) return error("Not found", 404);
    const [, id, operation] = match;
    const post = db.query<Post, [string]>("SELECT * FROM posts WHERE id = ?").get(id);
    if (!post) return error("Snippet not found.", 404);
    if (operation === "bookmark") {
      if (request.method !== "POST" || !owner) return error("Sign in first.", 401);
      if (post.visibility === "private" && !ownerOnly(post, owner)) return error("Snippet not found.", 404);
      if (body.bookmarked === true && post.visibility === "password" && !ownerOnly(post, owner) &&
          (typeof body.password !== "string" || body.password.length > 128 || !await Bun.password.verify(body.password, post.hash!))) {
        return error("Share password required or incorrect.", 403);
      }
      if (body.bookmarked === true) db.run("INSERT OR IGNORE INTO bookmarks VALUES (?, ?)", [owner, post.id]);
      else if (body.bookmarked === false) db.run("DELETE FROM bookmarks WHERE name = ? AND post = ?", [owner, post.id]);
      else return error("Choose whether to add or remove the bookmark.");
      return json({bookmarked: Boolean(db.query("SELECT 1 FROM bookmarks WHERE name = ? AND post = ?").get(owner, id))});
    }
    if (operation === "copy") {
      if (request.method !== "POST" || !owner) return error("Sign in first.", 401);
      if (!ownerOnly(post, owner)) return error("Only the owner can copy this snippet.", 403);
      const copy = {
        title: `Copy of ${post.title}`.slice(0, 120),
        visibility: "private",
        files: JSON.parse(post.files)
      };
      const newId = randomUUID();
      db.run("INSERT INTO posts VALUES (?, ?, ?, 'private', NULL, ?)", [newId, owner, copy.title, post.files]);
      return json({id: newId}, 201);
    }
    if (request.method === "DELETE") {
      if (!owner) return error("Sign in first.", 401);
      if (!ownerOnly(post, owner)) return error("Only the owner can delete this snippet.", 403);
      db.transaction(() => {
        db.run("DELETE FROM bookmarks WHERE post = ?", [id]);
        db.run("DELETE FROM posts WHERE id = ? AND owner = ?", [id, owner]);
      })();
      return json({deleted: true});
    }
    if (request.method === "PUT") {
      if (!owner) return error("Sign in first.", 401);
      if (!ownerOnly(post, owner)) return error("Only the owner can edit this snippet.", 403);
      const invalid = validateSnippet(body, post.hash);
      if (invalid) return error(invalid);
      const hash = body.visibility === "password" && body.password === "" ? post.hash : await passwordHash(body.visibility, body.password);
      const updated = db.transaction(() => {
        const result = saveSnippet(id, owner, body, hash);
        if (body.visibility === "private") db.run("DELETE FROM bookmarks WHERE post = ? AND name <> ?", [id, owner]);
        return result.changes;
      })();
      return updated ? json({id}) : error("Snippet not found.", 404);
    } else if (request.method === "POST") {
      if (post.visibility === "private" && !ownerOnly(post, owner)) return error("Snippet not found.", 404);
      if (post.visibility === "password" && !ownerOnly(post, owner) &&
          (typeof body.password !== "string" || body.password.length > 128 || !await Bun.password.verify(body.password, post.hash!))) {
        return error("Share password required or incorrect.", 403);
      }
    } else return error("Method not allowed", 405);
    return json({
      id: post.id, title: post.title, visibility: post.visibility, editable: ownerOnly(post, owner),
      bookmarked: Boolean(owner && db.query("SELECT 1 FROM bookmarks WHERE name = ? AND post = ?").get(owner, post.id)),
      files: JSON.parse(post.files)
    });
  }
};
