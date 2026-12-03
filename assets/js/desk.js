// Pliny — the writing desk. Signs in with a Cicero account (same Supabase project).
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const C = window.PLINY_CONFIG;
const sb = createClient(C.supabaseUrl, C.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: "pliny-auth" } });
const app = document.getElementById("app");
const S = { session: null, member: null, topics: [], threads: [], letters: {}, current: null };

// ---------- tiny DOM helper (text is always set as text, never HTML) ----------
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "html") el.innerHTML = v; // only ever used with our own static strings
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : String(kid));
  return el;
}
const fmt = d => new Date(d).toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric", year: "numeric" });
const fmtShort = d => new Date(d).toLocaleDateString(undefined, { month: "long", day: "numeric" });
const store = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} } };
const friendly = e => (e && (e.message || e.error_description)) || "Something went wrong. Please try again.";
const ENVELOPE = `<svg viewBox="0 0 120 84" aria-hidden="true"><rect x="2" y="2" width="116" height="80" rx="4" fill="none" stroke="#E8DCCB" stroke-width="3"/><path d="M6 6 L60 46 L114 6" fill="none" stroke="#E8DCCB" stroke-width="3" stroke-linejoin="round"/><path d="M6 78 L46 40 M114 78 L74 40" fill="none" stroke="#E8DCCB" stroke-width="2" opacity=".6"/><circle cx="60" cy="46" r="13" fill="#E8DCCB"/><circle cx="60" cy="46" r="7" fill="none" stroke="#2E1630" stroke-width="2"/></svg>`;

// ---------- boot ----------
sb.auth.onAuthStateChange((_e, session) => {
  const was = S.session?.user?.id; S.session = session;
  if ((session?.user?.id || null) !== (was || null)) boot();
});
document.getElementById("sign-out").addEventListener("click", async () => { await sb.auth.signOut(); location.hash = ""; });
document.getElementById("open-settings").addEventListener("click", openSettings);
window.addEventListener("hashchange", () => { if (S.member) showThread(location.hash.slice(1) || null); });

async function boot() {
  const { data } = await sb.auth.getSession(); S.session = data.session;
  document.getElementById("acct").hidden = !S.session;
  if (!S.session) return renderSignIn();
  const { data: m } = await sb.from("pliny_members").select("*").eq("user_id", S.session.user.id).maybeSingle();
  S.member = m;
  if (!m || !m.adult_confirmed) return renderSetup();
  document.getElementById("who").textContent = m.name;
  await loadDesk();
}
boot();

// ---------- sign in with Cicero ----------
function renderSignIn() {
  const err = h("p", { class: "err", hidden: true });
  const email = h("input", { id: "email", type: "email", required: true, autocomplete: "email", inputmode: "email" });
  const go = h("button", { class: "btn" }, "Email me a code");
  const form = h("form", { class: "paper card", onsubmit: async ev => {
    ev.preventDefault(); err.hidden = true; go.disabled = true; go.textContent = "Sending…";
    const { error } = await sb.auth.signInWithOtp({ email: email.value.trim(), options: { shouldCreateUser: true } });
    go.disabled = false; go.textContent = "Email me a code";
    if (error) { err.textContent = friendly(error); err.hidden = false; return; }
    renderCode(email.value.trim());
  } },
    h("p", { class: "eyebrow", style: "color:var(--muted-ink)" }, "Sign in with Cicero"),
    h("h2", {}, "Come in and sit down."),
    h("p", {}, "Pliny uses your Cicero account. Enter your email and we'll send you a sign-in code. If you don't have a Cicero account yet, this makes one."),
    h("div", { class: "field" }, h("label", { for: "email" }, "Email"), email),
    err, go,
    h("p", { class: "ok", style: "margin-top:1.4rem;font-size:1rem" }, "The email comes from Cicero, Pliny's sister. Pliny is for adults (18+).")
  );
  app.replaceChildren(h("div", { style: "display:grid;place-items:center;padding:3rem 0 6rem" }, form));
  email.focus();
}
function renderCode(addr) {
  const err = h("p", { class: "err", hidden: true });
  const code = h("input", { id: "code", type: "text", class: "code-input", inputmode: "numeric", autocomplete: "one-time-code", pattern: "[0-9]{6,10}", maxlength: "10", required: true });
  const go = h("button", { class: "btn" }, "Sign in");
  const form = h("form", { class: "paper card", onsubmit: async ev => {
    ev.preventDefault(); err.hidden = true; go.disabled = true;
    const { error } = await sb.auth.verifyOtp({ email: addr, token: code.value.trim(), type: "email" });
    go.disabled = false;
    if (error) { err.textContent = /expired|invalid/i.test(error.message) ? "That code didn't work. Check it, or send a new one." : friendly(error); err.hidden = false; }
  } },
    h("h2", {}, "Check your email."),
    h("p", {}, "We sent a code to ", h("strong", {}, addr), ". Type it here. (The email also has a sign-in link; that one opens Cicero, so use the code for Pliny.)"),
    h("div", { class: "field" }, h("label", { for: "code" }, "Code"), code),
    err,
    h("div", { style: "display:flex;gap:1rem;flex-wrap:wrap;align-items:center" }, go, h("button", { type: "button", class: "linkish", onclick: renderSignIn }, "Use a different email"))
  );
  app.replaceChildren(h("div", { style: "display:grid;place-items:center;padding:3rem 0 6rem" }, form));
  code.focus();
}

// ---------- first visit ----------
function renderSetup() {
  const err = h("p", { class: "err", hidden: true });
  const name = h("input", { id: "name", type: "text", maxlength: "60", required: true, autocomplete: "given-name", value: S.member?.name || "" });
  const adult = h("input", { type: "checkbox", required: true });
  const notices = h("input", { type: "checkbox", checked: true });
  const go = h("button", { class: "btn" }, "Set up my desk");
  const form = h("form", { class: "paper card", onsubmit: async ev => {
    ev.preventDefault(); err.hidden = true; go.disabled = true;
    const row = { user_id: S.session.user.id, name: name.value.trim(), adult_confirmed: adult.checked, email_notices: notices.checked };
    const { error } = await sb.from("pliny_members").upsert(row);
    go.disabled = false;
    if (error) { err.textContent = friendly(error); err.hidden = false; return; }
    S.member = row; document.getElementById("who").textContent = row.name; await loadDesk(true);
  } },
    h("p", { class: "eyebrow", style: "color:var(--muted-ink)" }, "Welcome"),
    h("h2", {}, "Before the first letter."),
    h("div", { class: "field" }, h("label", { for: "name" }, "What should Pliny call you?"), name),
    h("label", { class: "check" }, adult, h("span", {}, "I am 18 or older.")),
    h("label", { class: "check" }, notices, h("span", {}, "Email me when a letter arrives.")),
    err, go
  );
  app.replaceChildren(h("div", { style: "display:grid;place-items:center;padding:3rem 0 6rem" }, form));
  name.focus();
}

// ---------- the desk ----------
async function loadDesk(openPicker = false) {
  const [{ data: topics }, { data: threads }] = await Promise.all([
    sb.from("pliny_topics").select("slug,title,subject,blurb,sort").order("sort"),
    sb.from("pliny_threads").select("id,topic_slug,status,created_at").order("created_at", { ascending: false }),
  ]);
  S.topics = topics || []; S.threads = threads || [];
  if (S.threads.length) {
    const { data: ls } = await sb.from("pliny_letters").select("id,thread_id,author,created_at,deliver_at").in("thread_id", S.threads.map(t => t.id)).order("created_at");
    S.lastBy = {}; for (const l of ls || []) S.lastBy[l.thread_id] = l;
  }
  const want = location.hash.slice(1);
  const pick = S.threads.find(t => t.id === want) || S.threads.find(t => t.status === "open");
  showThread(pick?.id || null);
  if (openPicker || !S.threads.length) openNewThread();
}
const topicOf = slug => S.topics.find(t => t.slug === slug) || { title: slug, subject: "" };
function seenKey(id) { return "pliny-seen-" + id; }

function drawer() {
  const open = S.threads.filter(t => t.status === "open"), closed = S.threads.filter(t => t.status !== "open");
  const item = t => {
    const tp = topicOf(t.topic_slug), last = S.lastBy?.[t.id];
    const unread = last && last.author === "pliny" && store.get(seenKey(t.id)) !== last.id;
    const state = !last ? "" : last.author === "student" ? "Your letter is with the post" : unread ? "A new letter" : "Your turn to write";
    return h("li", {}, h("a", { href: "#" + t.id, "aria-current": S.current === t.id ? "page" : null },
      h("span", { class: "t" }, tp.title, unread ? h("span", { class: "dot", title: "New letter" }) : null),
      h("span", { class: "s" }, state)));
  };
  return h("aside", { class: "drawer" },
    h("p", { class: "eyebrow", style: "margin:0" }, "Your correspondences"),
    open.length ? h("ul", {}, open.map(item)) : h("p", { style: "margin:0;color:var(--muted)" }, "None open yet."),
    open.length < 3 ? h("button", { class: "btn ghost", onclick: openNewThread }, "Begin another") : null,
    closed.length ? h("details", {}, h("summary", {}, `Closed (${closed.length})`), h("ul", {}, closed.map(item))) : null
  );
}

async function showThread(id) {
  S.current = id;
  if (!id) {
    app.replaceChildren(h("div", { class: "desk" }, drawer(), h("section", { class: "empty" },
      h("img", { src: "/assets/img/mark-offwhite.svg", alt: "" }),
      h("p", {}, "Your desk is clear. Begin a correspondence and Pliny's first letter will arrive at once."),
      h("button", { class: "btn", onclick: openNewThread }, "Begin a correspondence"))));
    return;
  }
  const th = S.threads.find(t => t.id === id);
  if (!th) return showThread(null);
  const { data: letters, error } = await sb.from("pliny_letters").select("id,author,body,photos,created_at,deliver_at").eq("thread_id", id).order("created_at");
  if (error) { app.replaceChildren(h("p", { class: "empty" }, friendly(error))); return; }
  const tp = topicOf(th.topic_slug);
  const last = letters[letters.length - 1];
  if (last) { S.lastBy[id] = last; if (last.author === "pliny") store.set(seenKey(id), last.id); }

  // signed links for enclosed photos
  const paths = letters.flatMap(l => l.photos || []);
  const urls = {};
  if (paths.length) { const { data } = await sb.storage.from("pliny-photos").createSignedUrls(paths, 3600); for (const d of data || []) if (d.signedUrl) urls[d.path] = d.signedUrl; }

  const letterEls = letters.map(l => {
    const mine = l.author === "student";
    return h("article", { class: "paper letter" + (mine ? " mine" : ""), id: "l-" + l.id },
      h("div", { class: "letter-head" }, h("span", { class: "who" }, mine ? "Your letter" : "From Pliny"), h("time", { datetime: mine ? l.created_at : l.deliver_at }, fmt(mine ? l.created_at : l.deliver_at))),
      h("div", { class: "body" }, l.body),
      (l.photos || []).length ? h("div", { class: "photos" }, l.photos.map(p => urls[p] ? h("a", { href: urls[p], target: "_blank", rel: "noopener" }, h("img", { src: urls[p], alt: "Photo enclosed with your letter" })) : null)) : null,
      mine ? null : h("div", { class: "seal", "aria-hidden": "true" }, h("img", { src: "/assets/img/mark-offwhite.svg", alt: "" })));
  });

  let tail;
  if (th.status !== "open") tail = h("p", { class: "empty", style: "padding:1rem 0" }, "This correspondence is closed. Its letters stay here, and you can print them as a bound collection.");
  else if (last?.author === "student") tail = h("div", { class: "waiting" },
    h("div", { class: "env", html: ENVELOPE }),
    h("div", {}, h("h3", {}, "Sealed and sent."), h("p", {}, `You wrote on ${fmtShort(last.created_at)}. Pliny usually replies in two to four days, in the morning. You'll get an email when the letter arrives.`)));
  else tail = composer(th);

  app.replaceChildren(h("div", { class: "desk" }, drawer(), h("section", {},
    h("header", { style: "margin-bottom:2.4rem" },
      h("p", { class: "eyebrow" }, tp.subject),
      h("h1", { class: "thread-title" }, tp.title),
      h("div", { class: "thread-meta" },
        h("span", {}, `Begun ${fmtShort(th.created_at)}`),
        h("a", { href: `/collection.html?t=${th.id}`, target: "_blank" }, "Bound collection"),
        th.status === "open" ? h("button", { class: "linkish", onclick: () => closeThread(th) }, "Close this correspondence") : null)),
    h("div", { class: "stack" }, letterEls, tail))));
  if (location.hash.slice(1) !== id) history.replaceState(null, "", "#" + id);
}

// ---------- writing back ----------
function composer(th) {
  const key = "pliny-draft-" + th.id;
  const ta = h("textarea", { id: "reply", "aria-label": "Your letter to Pliny", placeholder: `Dear Pliny,\n\n` });
  ta.value = store.get(key) || "";
  ta.addEventListener("input", () => store.set(key, ta.value || null));
  const files = [];
  const previews = h("div", { class: "previews" });
  const err = h("p", { class: "err", hidden: true });
  const fileIn = h("input", { type: "file", accept: "image/*", multiple: true });
  fileIn.addEventListener("change", async () => {
    err.hidden = true;
    for (const f of fileIn.files) {
      if (files.length >= 3) { err.textContent = "You can enclose up to three photos."; err.hidden = false; break; }
      try { const blob = await toJpeg(f); files.push(blob); } catch { err.textContent = `“${f.name}” couldn't be read. Try a JPEG or PNG photo.`; err.hidden = false; }
    }
    fileIn.value = ""; drawPreviews();
  });
  function drawPreviews() {
    previews.replaceChildren(...files.map((b, i) => h("figure", {}, h("img", { src: URL.createObjectURL(b), alt: `Enclosed photo ${i + 1}` }),
      h("button", { type: "button", "aria-label": `Remove photo ${i + 1}`, onclick: () => { files.splice(i, 1); drawPreviews(); } }, "×"))));
  }
  const send = h("button", { class: "btn", type: "submit" }, "Seal and send");
  const form = h("form", { class: "paper compose", onsubmit: async ev => {
    ev.preventDefault(); err.hidden = true;
    if (!ta.value.trim() && !files.length) { err.textContent = "Your letter is empty."; err.hidden = false; return; }
    if (!confirm("Seal and send this letter? Once it's sent you can't change it, and Pliny will reply in a few days.")) return;
    send.disabled = true; send.textContent = "Sealing…";
    try {
      const uid = S.session.user.id, paths = [];
      for (const b of files) {
        const path = `${uid}/${th.id}/${crypto.randomUUID()}.jpg`;
        const { error } = await sb.storage.from("pliny-photos").upload(path, b, { contentType: "image/jpeg" });
        if (error) throw error; paths.push(path);
      }
      const { error } = await sb.rpc("pliny_send", { p_thread: th.id, p_body: ta.value, p_photos: paths });
      if (error) throw error;
      store.set(key, null);
      showThread(th.id);
    } catch (e) { err.textContent = friendly(e); err.hidden = false; send.disabled = false; send.textContent = "Seal and send"; }
  } },
    h("label", { class: "big", for: "reply" }, "Write back"),
    ta,
    h("p", { class: "hint" }, "Half-formed thoughts are welcome. Your draft is kept on this device until you send it."),
    previews,
    h("div", { class: "row" }, h("label", { class: "attach" }, fileIn, "Enclose photos of your working"), send),
    err);
  return form;
}
// Shrink photos to a sensible size and convert to JPEG in the browser (handles PNG, WebP, and HEIC where the browser can read it).
async function toJpeg(file) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  const scale = Math.min(1, 1800 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas"); c.width = Math.round(img.naturalWidth * scale); c.height = Math.round(img.naturalHeight * scale);
  const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
  return await new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error("convert")), "image/jpeg", 0.85));
}

// ---------- new correspondence ----------
function openNewThread() {
  const dlg = document.getElementById("new-thread"), pick = document.getElementById("topic-pick"), err = document.getElementById("new-err");
  err.hidden = true;
  const openSlugs = new Set(S.threads.filter(t => t.status === "open").map(t => t.topic_slug));
  const avail = S.topics.filter(t => !openSlugs.has(t.slug));
  pick.replaceChildren(...(avail.length ? avail.map(t => h("button", { type: "button", onclick: async ev => {
    ev.currentTarget.disabled = true;
    const { data, error } = await sb.rpc("pliny_start", { p_topic: t.slug });
    if (error) { err.textContent = friendly(error); err.hidden = false; ev.currentTarget.disabled = false; return; }
    dlg.close(); location.hash = data; await loadDesk();
  } }, h("span", { class: "s" }, t.subject), h("span", { class: "t" }, t.title), h("span", { class: "b" }, t.blurb))) : [h("p", {}, "You have every correspondence open already.")]));
  if (!dlg.open) dlg.showModal();
}
async function closeThread(th) {
  if (!confirm(`Close “${topicOf(th.topic_slug).title}”? Its letters stay on your desk, but you won't be able to write in it again.`)) return;
  const { error } = await sb.rpc("pliny_close", { p_thread: th.id });
  if (error) return alert(friendly(error));
  await loadDesk();
}

// ---------- settings ----------
function openSettings() {
  if (!S.member) return;
  const dlg = document.getElementById("settings");
  document.getElementById("set-name").value = S.member.name;
  document.getElementById("set-notices").checked = !!S.member.email_notices;
  document.getElementById("set-err").hidden = true;
  dlg.showModal();
}
document.getElementById("settings-form").addEventListener("submit", async ev => {
  if (ev.submitter?.value !== "save") return;
  ev.preventDefault();
  const name = document.getElementById("set-name").value.trim(), notices = document.getElementById("set-notices").checked, err = document.getElementById("set-err");
  const { error } = await sb.from("pliny_members").update({ name, email_notices: notices }).eq("user_id", S.session.user.id);
  if (error) { err.textContent = friendly(error); err.hidden = false; return; }
  S.member.name = name; S.member.email_notices = notices; document.getElementById("who").textContent = name;
  document.getElementById("settings").close();
});
