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

export default {
  async fetch(request: Request) {
    const path = new URL(request.url).pathname;
    const token = request.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
    const session = db.query<{name: string}, [string]>("SELECT name FROM sessions WHERE token = ?").get(token);
    const owner = session?.name;
    if (request.method === "GET" && path === "/api/me") return json({name: owner ?? null});
    if (request.method === "GET" && path === "/api/posts") {
      return json(db.query(`SELECT id, title, visibility, owner,
        EXISTS (SELECT 1 FROM bookmarks WHERE name = ? AND post = posts.id) AS bookmarked
        FROM posts WHERE visibility = 'public' OR owner = ? OR bookmarked ORDER BY posts.rowid DESC`).all(owner ?? "", owner ?? ""));
    }
    if (request.method !== "POST") return error("Not found", 404);
    if (path === "/api/logout") {
      db.run("DELETE FROM sessions WHERE token = ?", [token]);
      return json({});
    }
    let body;
    try { body = await request.json(); } catch { return error("Invalid request"); }
    if (!body || typeof body !== "object") return error("Invalid request");
    if (path === "/api/register" || path === "/api/login") {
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
      if (!owner) return error("Sign in first.", 401);
      const {title, visibility, password, files} = body;
      if (typeof title !== "string" || !title.trim() || title.length > 120 ||
          !["private", "public", "password"].includes(visibility) ||
          !Array.isArray(files) || files.length < 1 || files.length > 20 ||
          files.some(file => !file || typeof file.name !== "string" || !file.name.trim() || file.name.length > 180 ||
            typeof file.content !== "string" || file.content.length > 200000)) return error("Check the title and file fields.");
      if (visibility === "password" && (typeof password !== "string" || !password.length || password.length > 128)) {
        return error("Enter a share password of up to 128 characters.");
      }
      const hash = visibility === "password" ? await Bun.password.hash(password) : null;
      const id = randomUUID();
      db.run("INSERT INTO posts VALUES (?, ?, ?, ?, ?, ?)", [
        id, owner, title.trim(), visibility, hash, JSON.stringify(files.map(({name, content}) => ({name, content})))
      ]);
      return json({id}, 201);
    }
    const match = /^\/api\/posts\/([a-f0-9-]{36})$/.exec(path);
    if (match) {
      const post = db.query<Post, [string]>("SELECT * FROM posts WHERE id = ?").get(match[1]);
      if (!post || (post.visibility === "private" && owner !== post.owner)) return error("Snippet not found.", 404);
      if (post.hash && owner !== post.owner &&
          (typeof body.password !== "string" || body.password.length > 128 || !await Bun.password.verify(body.password, post.hash))) {
        return error("Share password required or incorrect.", 403);
      }
      if (typeof body.bookmarked === "boolean") {
        if (!owner) return error("Sign in first.", 401);
        if (body.bookmarked) db.run("INSERT OR IGNORE INTO bookmarks VALUES (?, ?)", [owner, post.id]);
        else db.run("DELETE FROM bookmarks WHERE name = ? AND post = ?", [owner, post.id]);
      }
      const {id, title, visibility, files} = post;
      const bookmarked = Boolean(owner && db.query("SELECT 1 FROM bookmarks WHERE name = ? AND post = ?").get(owner, id));
      return json({id, title, visibility, bookmarked, files: JSON.parse(files)});
    }
    return error("Not found", 404);
  }
};
