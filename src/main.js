import { actions } from "acde:actions";

const $ = id => document.getElementById(id);
const auth = $("auth"), editor = $("editor"), detail = $("detail");
let token = localStorage.getItem("drift-token") || "";
let routeVersion = 0;
let editingId = null;
let keepingPassword = false;
let searchTimer;

async function api(path, body, options = {}) {
  let response;
  try {
    response = await fetch("/api/" + path, {
      method: options.method ?? (body === undefined ? "GET" : "POST"),
      headers: {Authorization: "Bearer " + token, "Content-Type": "application/json"},
      body: JSON.stringify(body)
    });
  } catch {
    throw new Error("Drift storage is unavailable. Close and reopen the app, then try again.");
  }
  let result;
  try { result = await response.json(); }
  catch { throw new Error("Drift returned an unreadable response. Try again."); }
  if (!response.ok) throw Object.assign(new Error(result.error), {status: response.status});
  return result;
}

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function run(action) {
  setStatus("");
  Promise.resolve().then(action).catch(error => { $("status").textContent = error.message; });
}

function setStatus(message, kind = "error") {
  const status = $("status");
  status.textContent = message;
  status.dataset.kind = kind;
}

function addFile() {
  const box = element("fieldset", "");
  box.innerHTML = '<legend>File</legend><label>Filename<input name="filename" size="1" required maxlength="180"></label><label>Contents<textarea rows="4" cols="1" maxlength="200000"></textarea></label>';
  const remove = element("button", "Remove file");
  remove.type = "button";
  remove.onclick = () => { if ($("files").children.length > 1) { box.remove(); labelFiles(); } };
  box.append(remove);
  $("files").append(box);
  labelFiles();
}

function labelFiles() {
  Array.from($("files").children).forEach((box, index, files) => {
    box.querySelector("legend").textContent = "File " + (index + 1);
    const remove = box.querySelector("button");
    remove.setAttribute("aria-label", "Remove file " + (index + 1));
    remove.disabled = files.length === 1;
  });
}

const shareHash = id => "#snippet/" + id;
const shareId = link => /(?:^|#)(?:snippet\/)?([a-f0-9-]{36})$/i.exec(String(link).trim())?.[1].toLowerCase();
let unlockedShare;

async function route() {
  const version = ++routeVersion;
  const id = /^#snippet\/([a-f0-9-]{36})$/.exec(location.hash)?.[1];
  $("home").hidden = Boolean(id);
  detail.hidden = !id;
  detail.replaceChildren();
  if (!id) {
    const query = $("snippet-search").elements.q.value.trim();
    const posts = await api("posts?q=" + encodeURIComponent(query));
    if (version !== routeVersion) return;
    const visiblePosts = posts.filter(post => !$("bookmarked-only").checked || post.bookmarked);
    const rows = visiblePosts.map(post => {
      const row = element("li", "");
      const link = element("a", post.title);
      link.href = shareHash(post.id);
      row.append(link, " · " + post.visibility + " · " + post.owner);
      return row;
    });
    if (!visiblePosts.length) {
      const empty = element("li", posts.length || query ? "No snippets match this view." : "No snippets yet.");
      empty.id = "empty-state";
      rows.push(empty);
    }
    $("snippets").replaceChildren(...rows);
    return;
  }
  async function open(password) {
    const post = await api("posts/" + id, password ? {password} : undefined);
    if (version !== routeVersion) return;
    const link = document.createElement("input");
    link.readOnly = true;
    link.value = shareHash(id);
    link.setAttribute("aria-label", "Snippet share link");
    link.onclick = () => link.select();
    detail.replaceChildren(element("h2", post.title), link);
    if (token) {
      const bookmark = element("button", post.bookmarked ? "Remove bookmark" : "Bookmark snippet");
      bookmark.setAttribute("aria-pressed", String(post.bookmarked));
      bookmark.onclick = () => run(async () => {
        bookmark.disabled = true;
        try {
          const result = await api("posts/" + id + "/bookmark", {
            password, bookmarked: bookmark.getAttribute("aria-pressed") !== "true"
          });
          bookmark.setAttribute("aria-pressed", String(result.bookmarked));
          bookmark.textContent = result.bookmarked ? "Remove bookmark" : "Bookmark snippet";
          $("status").textContent = result.bookmarked ? "Snippet bookmarked." : "Bookmark removed.";
        } finally {
          bookmark.disabled = false;
        }
      });
      detail.append(bookmark);
    }
    for (const file of post.files) detail.append(element("h3", file.name), element("pre", file.content));
    if (post.editable) {
      const controls = element("nav", "");
      controls.id = "detail-actions";
      const edit = element("button", "Edit snippet");
      edit.onclick = () => {
        editingId = id;
        keepingPassword = post.visibility === "password";
        editor.elements.title.value = post.title;
        editor.elements.visibility.value = post.visibility;
        editor.elements.password.value = "";
        editor.elements.visibility.onchange();
        $("files").replaceChildren();
        for (const file of post.files) {
          addFile();
          const box = $("files").lastElementChild;
          box.querySelector("input").value = file.name;
          box.querySelector("textarea").value = file.content;
        }
        $("editor-title").textContent = "Edit snippet";
        $("create-snippet").textContent = "Save changes";
        $("cancel-edit").hidden = false;
        location.hash = "";
      };
      const copy = element("button", "Duplicate as private");
      copy.onclick = () => run(async () => {
        copy.disabled = true;
        try {
          const result = await api("posts/" + id + "/copy", {});
          location.hash = shareHash(result.id);
        } finally { copy.disabled = false; }
      });
      const remove = element("button", "Delete snippet");
      remove.onclick = () => {
        const confirm = element("button", "Permanently delete snippet");
        const cancel = element("button", "Cancel deletion");
        controls.replaceChildren(element("p", "Delete this snippet and its files?"), cancel, confirm);
        cancel.onclick = () => controls.replaceChildren(edit, copy, remove);
        confirm.onclick = () => run(async () => {
          confirm.disabled = true;
          try {
            await api("posts/" + id, undefined, {method: "DELETE"});
            if (editingId === id) resetEditor();
            if (version === routeVersion) {
              location.hash = "";
              await refresh();
              setStatus("Snippet deleted.", "success");
            }
          } finally { confirm.disabled = false; }
        });
        cancel.focus();
      };
      controls.append(edit, copy, remove);
      detail.append(controls);
    }
  }
  const password = unlockedShare?.id === id ? unlockedShare.password : "";
  unlockedShare = undefined;
  try { await open(password); } catch (error) {
    if (version !== routeVersion) return;
    if (error.status !== 403) throw error;
    const form = element("form", "");
    form.innerHTML = '<label>Share password<input type="password" size="1" required maxlength="128"></label><button type="submit">Unlock snippet</button>';
    form.onsubmit = event => {
      event.preventDefault();
      run(() => open(form.querySelector("input").value));
    };
    detail.replaceChildren(form);
  }
}

async function refresh() {
  const {name} = await api("me");
  $("account").textContent = name || "";
  auth.hidden = Boolean(name);
  $("logout").hidden = !name;
  editor.hidden = !name;
  $("bookmark-filter").hidden = !name;
  await route();
}

auth.onsubmit = event => {
  event.preventDefault();
  run(() => signIn(event.submitter.value, Object.fromEntries(new FormData(auth))));
};
async function signIn(method, fields) {
  const result = await api(method, fields);
  token = result.token;
  localStorage.setItem("drift-token", token);
  auth.reset();
  await refresh();
  return {username: result.name};
}
$("logout").onclick = () => run(async () => {
  await api("logout", {});
  token = "";
  localStorage.removeItem("drift-token");
  $("bookmarked-only").checked = false;
  resetEditor();
  await refresh();
});
$("open").onsubmit = event => {
  event.preventDefault();
  run(async () => {
    const id = shareId(event.target.elements.link.value);
    if (!id) throw new Error("Enter a Drift share link.");
    const hash = shareHash(id);
    if (hash === location.hash) await route();
    else location.hash = hash;
  });
};
editor.elements.visibility.onchange = () => {
  const protectedShare = editor.elements.visibility.value === "password";
  $("share-password").hidden = !protectedShare;
  editor.elements.password.required = protectedShare && !keepingPassword;
  editor.elements.password.placeholder = keepingPassword ? "Leave blank to keep current password" : "";
};
function resetEditor() {
  editingId = null;
  keepingPassword = false;
  editor.reset();
  $("files").replaceChildren();
  addFile();
  editor.elements.visibility.onchange();
  $("editor-title").textContent = "New snippet";
  $("create-snippet").textContent = "Create snippet";
  $("cancel-edit").hidden = true;
}
$("cancel-edit").onclick = resetEditor;
$("add").onclick = () => { if ($("files").children.length < 20) addFile(); };
editor.onsubmit = event => {
  event.preventDefault();
  const submit = event.submitter;
  if (submit.disabled) return;
  submit.disabled = true;
  run(async () => {
    try {
      const fields = Object.fromEntries(new FormData(editor));
      fields.files = [...$("files").children].map(box => ({
        name: box.querySelector("input").value,
        content: box.querySelector("textarea").value
      }));
      const {id} = editingId
        ? await api("posts/" + editingId, fields, {method: "PUT"})
        : await api("posts", fields);
      resetEditor();
      location.hash = shareHash(id);
    } finally { submit.disabled = false; }
  });
};
window.addEventListener("hashchange", () => run(route));
$("bookmarked-only").onchange = () => run(route);
$("snippet-search").onsubmit = event => {
  event.preventDefault();
  clearTimeout(searchTimer);
  run(route);
};
$("snippet-search").oninput = () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { if (!$("home").hidden) run(route); }, 180);
};

function handleAction(name, handler) {
  actions.handle(name, async args => {
    try { return {ok: true, output: await handler(args)}; }
    catch (error) { return {error: {code: "drift_request_failed", message: error.message}}; }
  });
}

handleAction("sign_in", ({username, password}) => signIn("login", {name: username, password}));
handleAction("create_snippet", async fields => {
  const {id} = await api("posts", fields);
  const link = shareHash(id);
  location.hash = link;
  return {link};
});
handleAction("open_snippet", async ({link, password}) => {
  const id = shareId(link);
  if (!id) throw new Error("Enter a Drift share link.");
  const post = await api("posts/" + id, {password});
  unlockedShare = {id, password};
  if (location.hash === shareHash(id)) await route();
  else location.hash = shareHash(id);
  return {title: post.title, files: post.files.map(file => file.name)};
});

addFile();
run(refresh);
