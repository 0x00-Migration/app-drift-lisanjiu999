const $ = id => document.getElementById(id);
const auth = $("auth"), editor = $("editor"), detail = $("detail");
let token = localStorage.getItem("drift-token") || "";
let routeVersion = 0;

async function api(path, body) {
  const response = await fetch("/api/" + path, {
    method: body === undefined ? "GET" : "POST",
    headers: {Authorization: "Bearer " + token, "Content-Type": "application/json"},
    body: JSON.stringify(body)
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), {status: response.status});
  return result;
}

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function run(action) {
  $("status").textContent = "";
  Promise.resolve().then(action).catch(error => { $("status").textContent = error.message; });
}

function addFile() {
  const box = element("fieldset", "");
  box.innerHTML = '<label>Filename<input name="filename" required maxlength="180"></label><label>Contents<textarea rows="4" maxlength="200000"></textarea></label>';
  const remove = element("button", "Remove file");
  remove.type = "button";
  remove.onclick = () => { if ($("files").children.length > 1) box.remove(); };
  box.append(remove);
  $("files").append(box);
}

const shareHash = id => "#snippet/" + id;

async function route() {
  const version = ++routeVersion;
  const id = /^#snippet\/([a-f0-9-]{36})$/.exec(location.hash)?.[1];
  $("home").hidden = Boolean(id);
  detail.hidden = !id;
  detail.replaceChildren();
  if (!id) {
    const posts = await api("posts");
    if (version !== routeVersion) return;
    $("snippets").replaceChildren(...posts.map(post => {
      const row = element("li", "");
      const link = element("a", post.title);
      link.href = shareHash(post.id);
      row.append(link, " · " + post.visibility + " · " + post.owner);
      return row;
    }));
    return;
  }
  async function open(password) {
    const post = await api("posts/" + id, {password});
    if (version !== routeVersion) return;
    const link = document.createElement("input");
    link.readOnly = true;
    link.value = shareHash(id);
    link.setAttribute("aria-label", "Snippet share link");
    link.onclick = () => link.select();
    detail.replaceChildren(element("h2", post.title), link);
    for (const file of post.files) detail.append(element("h3", file.name), element("pre", file.content));
  }
  try { await open(""); } catch (error) {
    if (version !== routeVersion) return;
    if (error.status !== 403) throw error;
    const form = element("form", "");
    form.innerHTML = '<label>Share password<input type="password" required maxlength="128"></label><button>Unlock snippet</button>';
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
  await route();
}

auth.onsubmit = event => {
  event.preventDefault();
  run(async () => {
    const result = await api(event.submitter.value, Object.fromEntries(new FormData(auth)));
    token = result.token;
    localStorage.setItem("drift-token", token);
    auth.reset();
    await refresh();
  });
};
$("logout").onclick = () => run(async () => {
  await api("logout", {});
  token = "";
  localStorage.removeItem("drift-token");
  editor.reset();
  $("files").replaceChildren();
  addFile();
  editor.elements.visibility.onchange();
  await refresh();
});
$("open").onsubmit = event => {
  event.preventDefault();
  run(async () => {
    const match = /(?:^|#)(?:snippet\/)?([a-f0-9-]{36})$/i.exec(event.target.elements.link.value.trim());
    if (!match) throw new Error("Enter a Drift share link.");
    const hash = shareHash(match[1].toLowerCase());
    if (hash === location.hash) await route();
    else location.hash = hash;
  });
};
editor.elements.visibility.onchange = () => {
  const protectedShare = editor.elements.visibility.value === "password";
  $("share-password").hidden = !protectedShare;
  editor.elements.password.required = protectedShare;
};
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
      const {id} = await api("posts", fields);
      editor.reset();
      editor.elements.visibility.onchange();
      $("files").replaceChildren();
      addFile();
      location.hash = shareHash(id);
    } finally { submit.disabled = false; }
  });
};
window.addEventListener("hashchange", () => run(route));
addFile();
run(refresh);
