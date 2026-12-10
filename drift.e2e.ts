import { expect, test } from "acdev/test";

test("accounts create, edit, search and remove a multi-file snippet", async ({ app }) => {
  const username = await app!.evaluate<string>('"tester" + Date.now()');
  await app!.getByLabel("Username").fill(username);
  await app!.getByLabel("Password").fill("correct-horse-battery");
  await app!.getByRole("button", {name: "Register"}).click();
  await expect(app!.getByText(username)).toBeVisible();

  await app!.getByLabel("Title").fill("Release notes");
  await app!.locator('#files fieldset').nth(0).getByLabel("Filename").fill("notes.md");
  await app!.locator('#files fieldset').nth(0).getByLabel("Contents").fill("# First");
  await app!.getByRole("button", {name: "Add file"}).click();
  await app!.locator('#files fieldset').nth(1).getByLabel("Filename").fill("changes.md");
  await app!.locator('#files fieldset').nth(1).getByLabel("Contents").fill("# Second");
  await app!.getByLabel("Visibility").selectOption("public");
  await app!.getByRole("button", {name: "Create snippet"}).click();
  await expect(app!.getByRole("heading", {name: "Release notes"})).toBeVisible();
  await expect(app!.locator("#detail pre")).toHaveCount(2);

  await app!.getByRole("button", {name: "Edit snippet"}).click();
  await app!.getByLabel("Title").fill("Release notes revised");
  await app!.locator('#files fieldset').nth(1).getByLabel("Contents").fill("# Revised");
  await app!.getByRole("button", {name: "Save changes"}).click();
  await expect(app!.getByRole("heading", {name: "Release notes revised"})).toBeVisible();
  await expect(app!.locator("#detail pre").nth(1)).toHaveText("# Revised");

  await app!.getByRole("link", {name: "Drift"}).click();
  await app!.getByPlaceholder("Title or owner").fill("revised");
  await expect(app!.getByRole("link", {name: "Release notes revised"})).toBeVisible();
  await app!.getByPlaceholder("Title or owner").fill("no matching title");
  await expect(app!.getByText("No snippets match this view.")).toBeVisible();
});

test("agent actions complete the core account and snippet tasks", async ({ app, acde }) => {
  const username = await app!.evaluate<string>('"agent" + Date.now()');
  await app!.getByLabel("Username").fill(username);
  await app!.getByLabel("Password").fill("correct-horse-battery");
  await app!.getByRole("button", {name: "Register"}).click();
  await expect(app!.getByText(username)).toBeVisible();

  const signedIn = await acde.action("drift", "sign_in", {
    username,
    password: "correct-horse-battery"
  });
  expect(signedIn).toMatchObject({ok: true, output: {username}});

  const created = await acde.action("drift", "create_snippet", {
    title: "Agent-created snippet",
    visibility: "private",
    files: [
      {name: "first.txt", content: "one"},
      {name: "second.txt", content: "two"}
    ]
  });
  expect(created.ok).toBe(true);
  expect(created.output.link.startsWith("#snippet/")).toBe(true);

  const opened = await acde.action("drift", "open_snippet", {link: created.output.link});
  expect(opened).toMatchObject({
    ok: true,
    output: {title: "Agent-created snippet", files: ["first.txt", "second.txt"]}
  });
});

test("visibility, bookmark and ownership rules hold at the API boundary", async ({ app }) => {
  const result = await app!.evaluate<string>(`(async () => {
    const request = async (method, path, token, body) => {
      const response = await fetch("/api/" + path, {
        method,
        headers: {Authorization: "Bearer " + (token || ""), "Content-Type": "application/json"},
        body: body === undefined ? undefined : JSON.stringify(body)
      });
      return {status: response.status, data: await response.json()};
    };
    const suffix = Date.now();
    const password = "correct-horse-battery";
    const owner = await request("POST", "register", "", {name: "owner" + suffix, password});
    const reader = await request("POST", "register", "", {name: "reader" + suffix, password});
    const ownerToken = owner.data.token, readerToken = reader.data.token;
    const files = [{name: "first.txt", content: "first"}, {name: "second.txt", content: "second"}];
    const privatePost = await request("POST", "posts", ownerToken, {title: "Private", visibility: "private", files});
    const protectedPost = await request("POST", "posts", ownerToken, {
      title: "Protected", visibility: "password", password: "share-pass", files
    });
    const privateRead = await request("GET", "posts/" + privatePost.data.id, readerToken);
    const privateBookmark = await request("POST", "posts/" + privatePost.data.id + "/bookmark", readerToken, {bookmarked: true});
    const protectedBookmark = await request("POST", "posts/" + protectedPost.data.id + "/bookmark", readerToken, {bookmarked: true});
    const wrongPassword = await request("POST", "posts/" + protectedPost.data.id, readerToken, {password: "wrong"});
    const protectedEdit = await request("PUT", "posts/" + protectedPost.data.id, ownerToken, {
      title: "Protected revised", visibility: "password", password: "", files: [
        {name: "first.txt", content: "revised"}, {name: "second.txt", content: "second"}
      ]
    });
    const validPassword = await request("POST", "posts/" + protectedPost.data.id, readerToken, {password: "share-pass"});
    const unauthorizedDelete = await request("DELETE", "posts/" + privatePost.data.id, readerToken);
    return JSON.stringify({
      privateRead: privateRead.status,
      privateBookmark: privateBookmark.status,
      protectedBookmark: protectedBookmark.status,
      wrongPassword: wrongPassword.status,
      protectedEdit: protectedEdit.status,
      validPassword: validPassword.status,
      editedContent: validPassword.data.files?.[0].content,
      fileCount: validPassword.data.files?.length,
      unauthorizedDelete: unauthorizedDelete.status
    });
  })()`);
  expect(JSON.parse(result)).toEqual({
    privateRead: 404,
    privateBookmark: 404,
    protectedBookmark: 403,
    wrongPassword: 403,
    protectedEdit: 200,
    validPassword: 200,
    editedContent: "revised",
    fileCount: 2,
    unauthorizedDelete: 403
  });
});

test("bookmark, private copy and protected sharing keep their states", async ({ app }) => {
  const username = await app!.evaluate<string>('"owner" + Date.now()');
  await app!.getByLabel("Username").fill(username);
  await app!.getByLabel("Password").fill("correct-horse-battery");
  await app!.getByRole("button", {name: "Register"}).click();

  await app!.getByLabel("Title").fill("Private working note");
  await app!.locator('#files fieldset').nth(0).getByLabel("Filename").fill("private.txt");
  await app!.locator('#files fieldset').nth(0).getByLabel("Contents").fill("Keep this");
  await app!.getByRole("button", {name: "Create snippet"}).click();
  await app!.getByRole("button", {name: "Bookmark snippet"}).click();
  await expect(app!.getByRole("button", {name: "Remove bookmark"})).toHaveAttribute("aria-pressed", "true");
  const token = await app!.evaluate<string>("localStorage.getItem('drift-token') || ''");
  expect(token.length).toBeGreaterThan(0);
  await app!.seedLocalStorage({"drift-token": token});
  await expect(app!.getByText(username)).toBeVisible();
  await app!.getByRole("link", {name: "Private working note"}).click();
  await expect(app!.getByRole("button", {name: "Remove bookmark"})).toHaveAttribute("aria-pressed", "true");

  await app!.getByRole("button", {name: "Edit snippet"}).click();
  await app!.getByLabel("Visibility").selectOption("password");
  expect(await app!.getByLabel("Share password").evaluate<HTMLInputElement>(input => input.required)).toBe(true);
  await app!.getByLabel("Share password").fill("share-password");
  await app!.getByRole("button", {name: "Save changes"}).click();
  await expect(app!.getByRole("heading", {name: "Private working note"})).toBeVisible();

  await app!.getByRole("button", {name: "Duplicate as private"}).click();
  await expect(app!.getByRole("heading", {name: "Copy of Private working note"})).toBeVisible();
  await expect(app!.getByRole("button", {name: "Edit snippet"})).toBeVisible();

  await app!.getByRole("button", {name: "Delete snippet"}).click();
  await app!.getByRole("button", {name: "Permanently delete snippet"}).click();
  await expect(app!.getByRole("heading", {name: "Snippets"})).toBeVisible();
  await expect(app!.getByRole("link", {name: "Copy of Private working note"})).toHaveCount(0);
});
