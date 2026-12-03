// Pliny — the writing desk. Signs in with a Cicero account (same Supabase project).
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { stampsFor, stampHTML, iconHTML, byNo, RARITY, POOL } from "./stamps.js?v=5d4341c";
import { FACES, GROUNDS, groundColour, faceSrc } from "./marks.js?v=5d4341c";

const C = window.PLINY_CONFIG;
const sb = createClient(C.supabaseUrl, C.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storageKey: "pliny-auth" } });
const app = document.getElementById("app");
const S = { session: null, member: null, topics: [], threads: [], letters: {}, current: null, album: [] };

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
const fmtTime = d => new Date(d).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
const POSTS = [
  { v: "leisurely", t: "Leisurely", d: "About five days. Time for an idea to ripen." },
  { v: "regular", t: "Regular", d: "About three days, arriving in the morning." },
  { v: "brisk", t: "Brisk", d: "The next day. Never sooner than about a day." },
];
const PRICING = "https://cicero.fedoruk.ca/pricing.html";
const PLAN_NAME = { starter: "Starter", pro: "Pro", ultra: "Ultra" };
function postPicker(name, current) {
  const briskOk = !!S.plan?.brisk;
  if (!briskOk && current === "brisk") current = "regular";
  return h("fieldset", { class: "post-pick" }, h("legend", {}, "Pick your post"),
    POSTS.map(o => {
      const locked = o.v === "brisk" && !briskOk;
      return h("label", { class: locked ? "locked" : null }, h("input", { type: "radio", name, value: o.v, checked: o.v === (current || "regular"), disabled: locked }),
        h("span", { class: "pt" }, o.t, locked ? h("a", { class: "plan-tag", href: PRICING, target: "_blank", rel: "noopener" }, "Pro and Ultra") : null),
        h("span", { class: "pd" }, o.d));
    }));
}
// Each correspondence is dealt three stamps from the Pliny Post issue (always the same three).
// Hover, focus or tap one and it opens into the full stamp: a small easter egg.
function stampRow(th) {
  const left = Math.max(0, th.stamps_left ?? 0);
  const row = h("span", { class: "stamps", title: `${left} express stamp${left === 1 ? "" : "s"} left. One brings a reply in about a day.` });
  const dealt = (th.stamp_nos?.length && th.stamp_nos.every(byNo)) ? th.stamp_nos.map(byNo) : stampsFor(th.id);
  dealt.forEach((p, i) => {
    const slot = i + 1, used = i >= left, inverted = !!th.stamp_inverted?.[i];
    const have = () => S.album.some(a => a.thread_id === th.id && a.slot === slot);
    const label = `${RARITY[p.rarity]}${inverted ? ", misprint" : ""}: ${p.name}`;
    const el = h("span", { class: "pst" + (used ? " is-used" : "") + (inverted ? " is-rare" : p.rarity !== "common" ? " is-" + p.rarity.replace(" ", "") : ""), tabindex: "0", role: "button",
      "aria-label": `Express stamp, ${used ? "used" : "unused"}. ${label}, ${p.caption.toLowerCase()}. Press to open.` });
    el.innerHTML = iconHTML(used ? "used" : "fresh", 22);
    const btn = h("button", { type: "button", class: "collect" });
    const drawBtn = () => {
      const got = have(), any = S.album.some(a => a.stamp_no === p.no);
      btn.disabled = got;
      btn.textContent = got ? "In your album" : any ? "Add another to my album" : "Add to my album";
    };
    btn.addEventListener("click", async ev => {
      ev.stopPropagation(); btn.disabled = true; btn.textContent = "Adding…";
      const { data, error } = await sb.rpc("pliny_collect", { p_thread: th.id, p_slot: slot });
      if (error) { btn.textContent = friendly(error); return; }
      S.album.push({ thread_id: th.id, slot, stamp_no: data.stamp_no, inverted: data.inverted });
      drawBtn(); toast(`${p.name} is in your album. ${data.count} of ${POOL.length} collected.`);
    });
    drawBtn();
    const pop = h("span", { class: "pst-pop" },
      h("span", { class: "pst-card", html: stampHTML(p, inverted), "aria-hidden": "true" }),
      h("span", { class: "pst-bar" },
        h("span", { class: "rar r-" + (inverted ? "misprint" : p.rarity.replace(" ", "")) }, inverted ? `Misprint · ${RARITY[p.rarity]}` : RARITY[p.rarity]),
        btn));
    el.append(pop);
    el.addEventListener("click", ev => { ev.stopPropagation(); const was = el.classList.contains("open"); document.querySelectorAll(".pst.open").forEach(x => x.classList.remove("open")); if (!was) el.classList.add("open"); });
    el.addEventListener("keydown", ev => { if (ev.target === el && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); el.click(); } });
    row.append(el);
  });
  return row;
}
// A problem shared by a friend: problem.html leaves {number, code} here before sending people to the desk.
function beginPending() { try { return JSON.parse(store.get("pliny-begin") || "null"); } catch { return null; } }

// "Something wrong with this letter?": goes to the postmaster's desk.
function reportLink(l) {
  return h("p", { class: "report-link" }, h("button", { type: "button", class: "linkish", onclick: () => openReport(l) }, "Something wrong with this letter?"));
}
function openReport(l) {
  const dlg = document.getElementById("report"), form = document.getElementById("report-form"), err = document.getElementById("report-err");
  form.reset(); err.hidden = true; form.querySelector("button[type=submit]").disabled = false;
  form.onsubmit = async ev => {
    ev.preventDefault();
    const reason = form.querySelector("input[name=reason]:checked")?.value;
    if (!reason) { err.textContent = "Choose what went wrong."; err.hidden = false; return; }
    form.querySelector("button[type=submit]").disabled = true;
    const { error } = await sb.rpc("pliny_report", { p_letter: l.id, p_reason: reason, p_note: document.getElementById("report-note").value });
    if (error) { err.textContent = friendly(error); err.hidden = false; form.querySelector("button[type=submit]").disabled = false; return; }
    dlg.close(); toast("Thank you. The postmaster will read it.");
  };
  dlg.showModal();
}
// Share a problem: a link that shows a friend the problem and who sent it.
async function shareProblem(tp, btn) {
  btn.disabled = true;
  const { data: code, error } = await sb.rpc("pliny_invite", { p_number: tp.number });
  btn.disabled = false;
  if (error) { toast(friendly(error)); return; }
  const url = `${location.origin}/problem.html?i=${encodeURIComponent(code)}`;
  const text = `I'm writing to Pliny about problem N° ${tp.number}, ${tp.title}. Try it too?`;
  if (navigator.share) { try { await navigator.share({ title: `Pliny · N° ${tp.number}`, text, url }); return; } catch (e) { if (e.name === "AbortError") return; } }
  try { await navigator.clipboard.writeText(url); toast("Link copied. Send it to a friend."); }
  catch { prompt("Copy this link and send it to a friend:", url); }
}
function toast(msg) {
  let t = document.getElementById("toast");
  if (!t) { t = h("div", { id: "toast", role: "status" }); document.body.append(t); }
  t.textContent = msg; t.classList.add("show");
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove("show"), 3600);
}
document.addEventListener("click", () => document.querySelectorAll(".pst.open").forEach(x => x.classList.remove("open")));
document.addEventListener("keydown", e => { if (e.key === "Escape") document.querySelectorAll(".pst.open").forEach(x => { x.classList.remove("open"); x.blur(); }); });
const tinyStamp = (state = "fresh") => h("span", { class: "tiny-stamp", html: iconHTML(state, 16), "aria-hidden": "true" });
const ENVELOPE = `<svg viewBox="0 0 120 84" aria-hidden="true"><rect x="2" y="2" width="116" height="80" rx="4" fill="none" stroke="#E8DCCB" stroke-width="3"/><path d="M6 6 L60 46 L114 6" fill="none" stroke="#E8DCCB" stroke-width="3" stroke-linejoin="round"/><path d="M6 78 L46 40 M114 78 L74 40" fill="none" stroke="#E8DCCB" stroke-width="2" opacity=".6"/><circle cx="60" cy="46" r="13" fill="#E8DCCB"/><circle cx="60" cy="46" r="7" fill="none" stroke="#2E1630" stroke-width="2"/></svg>`;

// ---------- personal marks ----------
// A member's mark: their chosen coin face on their chosen ground. It sits beside their name and seals their letters.
function markEl(face, bg, cls = "mark") {
  return h("span", { class: cls, style: `background:${groundColour(bg)}`, "aria-hidden": "true" }, h("img", { src: faceSrc(face || 1), alt: "" }));
}
function setWho() {
  const who = document.getElementById("who"), m = S.member;
  who.replaceChildren(m.avatar_face ? markEl(m.avatar_face, m.avatar_bg, "mark mark-sm") : "", h("span", {}, m.name));
}
// The chooser: eight faces, six grounds, and a large preview of the seal they make.
function markPicker(prefix, face, bg) {
  const st = { face: face || FACES[Math.floor(Math.random() * FACES.length)], bg: bg || GROUNDS[Math.floor(Math.random() * GROUNDS.length)].k };
  const preview = h("div", { class: "mark-preview" });
  const faces = h("div", { class: "mark-faces", role: "radiogroup", "aria-label": "Face" });
  const grounds = h("div", { class: "mark-grounds", role: "radiogroup", "aria-label": "Colour" });
  const draw = () => {
    preview.replaceChildren(markEl(st.face, st.bg, "mark mark-lg"));
    faces.replaceChildren(...FACES.map(n => h("label", { class: "mark-opt" },
      h("input", { type: "radio", name: prefix + "-face", value: n, checked: n === st.face, "aria-label": `Face ${n}`, onchange: () => { st.face = n; draw(); } }),
      markEl(n, st.bg))));
    grounds.replaceChildren(...GROUNDS.map(g => h("label", { class: "ground-opt", title: g.name },
      h("input", { type: "radio", name: prefix + "-bg", value: g.k, checked: g.k === st.bg, "aria-label": g.name, onchange: () => { st.bg = g.k; draw(); } }),
      h("span", { class: "swatch", style: `background:${g.c}` }))));
  };
  draw();
  const el = h("fieldset", { class: "mark-pick" }, h("legend", {}, "Your mark"),
    h("p", { class: "fine", style: "margin:0 0 .8rem" }, "Choose a face and a colour. It seals every letter you send."),
    h("div", { class: "mark-pick-body" }, preview, h("div", {}, faces, grounds)));
  return { el, value: () => ({ avatar_face: st.face, avatar_bg: st.bg }) };
}
// For members who set up their desk before marks existed: choose once, then on to the desk.
function renderChooseMark() {
  const pick = markPicker("first"), err = h("p", { class: "err", hidden: true }), go = h("button", { class: "btn" }, "Seal it");
  const form = h("form", { class: "paper card", onsubmit: async ev => {
    ev.preventDefault(); go.disabled = true; err.hidden = true;
    const v = pick.value();
    const { error } = await sb.from("pliny_members").update(v).eq("user_id", S.session.user.id);
    go.disabled = false;
    if (error) { err.textContent = friendly(error); err.hidden = false; return; }
    Object.assign(S.member, v); boot();
  } }, h("p", { class: "eyebrow", style: "color:var(--muted-ink)" }, "Something new"), h("h2", {}, "Choose your mark."), pick.el, err, go);
  app.replaceChildren(h("div", { style: "display:grid;place-items:center;padding:3rem 0 6rem" }, form));
}

// ---------- boot ----------
sb.auth.onAuthStateChange((event, session) => {
  if (event === "SIGNED_OUT") { location.replace("/"); return; } // signed out here or in another tab: back to the front page
  const was = S.session?.user?.id; S.session = session;
  if ((session?.user?.id || null) !== (was || null)) boot();
});
document.getElementById("sign-out").addEventListener("click", async ev => {
  ev.currentTarget.disabled = true;
  try { await sb.auth.signOut(); } finally { location.replace("/"); }
});
document.getElementById("open-settings").addEventListener("click", openSettings);
window.addEventListener("hashchange", () => { if (S.member) showThread(location.hash.slice(1) || null); });

async function boot() {
  if (await redeemCiceroToken()) { /* the auth listener reboots once the session lands */ }
  const { data } = await sb.auth.getSession(); S.session = data.session;
  document.getElementById("acct").hidden = !S.session;
  if (!S.session) return renderSignIn();
  const { data: plan } = await sb.rpc("pliny_my_plan");
  S.plan = plan || { plan: "starter", open: 1, stamps: 2, brisk: false };
  const { data: m } = await sb.from("pliny_members").select("*").eq("user_id", S.session.user.id).maybeSingle();
  S.member = m;
  if (!m || !m.adult_confirmed) return renderSetup();
  if (!m.avatar_face) return renderChooseMark();
  setWho();
  sb.rpc("pliny_is_admin").then(({ data }) => { document.getElementById("admin-link").hidden = !data; });
  await loadDesk();
  const pending = beginPending();
  if (pending?.number) openNewThread(pending.number);
}
boot();

// ---------- sign in with Cicero ----------
// The button sends people to cicero.fedoruk.ca/connect.html, which signs them in to Cicero (or uses the session they
// already have there) and returns here with a single-use token for the same account: #cicero_token=...
const CICERO_BTN = `<span class="cic-mark" aria-hidden="true"><i></i></span><span class="cic-text">Sign in with <b>cicero<i></i></b></span>`;
function ciceroHref() {
  const back = location.origin + "/desk.html";
  return `${C.ciceroUrl}/connect.html?app=pliny&return=${encodeURIComponent(back)}`;
}
async function redeemCiceroToken() {
  const m = location.hash.match(/^#cicero_token=([^&]+)/);
  if (!m) return false;
  history.replaceState(null, "", location.pathname);
  app.replaceChildren(h("p", { class: "empty" }, "Signing you in with Cicero…"));
  let { error } = await sb.auth.verifyOtp({ token_hash: decodeURIComponent(m[1]), type: "magiclink" });
  if (error) ({ error } = await sb.auth.verifyOtp({ token_hash: decodeURIComponent(m[1]), type: "email" }));
  if (error) { S.signInError = "That sign-in link has expired or was already used. Please try again."; }
  return true;
}
function renderSignIn() {
  app.replaceChildren(h("div", { class: "signin" },
    h("div", { class: "paper card signin-card" },
      h("img", { class: "signin-mark", src: "/assets/img/mark-aubergine.svg", alt: "" }),
      h("p", { class: "eyebrow ink" }, "Your writing desk"),
      h("h2", {}, "Come in and sit down."),
      h("p", {}, "Pliny uses your Cicero account, so there's no new password to remember. If you don't have one yet, Cicero will make one for you."),
      S.signInError ? h("p", { class: "err" }, S.signInError) : null,
      h("a", { class: "cicero-btn", href: ciceroHref(), html: CICERO_BTN }),
      h("p", { class: "fine" }, "You'll go to cicero.fedoruk.ca to sign in, then come straight back here. Pliny is for adults (18+)."))));
}

// ---------- first visit ----------
function renderSetup() {
  const err = h("p", { class: "err", hidden: true });
  const name = h("input", { id: "name", type: "text", maxlength: "60", required: true, autocomplete: "given-name", value: S.member?.name || "" });
  const adult = h("input", { type: "checkbox", required: true });
  const notices = h("input", { type: "checkbox", checked: true });
  const pick = markPicker("setup", S.member?.avatar_face, S.member?.avatar_bg);
  const go = h("button", { class: "btn" }, "Set up my desk");
  const form = h("form", { class: "paper card", onsubmit: async ev => {
    ev.preventDefault(); err.hidden = true; go.disabled = true;
    const speed = form.querySelector('input[name="setup-post"]:checked')?.value || "regular";
    const row = { user_id: S.session.user.id, name: name.value.trim(), adult_confirmed: adult.checked, email_notices: notices.checked, post_speed: speed, ...pick.value() };
    const { error } = await sb.from("pliny_members").upsert(row);
    go.disabled = false;
    if (error) { err.textContent = friendly(error); err.hidden = false; return; }
    S.member = row; setWho(); await loadDesk(true);
  } },
    h("p", { class: "eyebrow", style: "color:var(--muted-ink)" }, "Welcome"),
    h("h2", {}, "Before the first letter."),
    h("div", { class: "field" }, h("label", { for: "name" }, "What should Pliny call you?"), name),
    pick.el,
    postPicker("setup-post", S.member?.post_speed),
    h("label", { class: "check" }, adult, h("span", {}, "I am 18 or older.")),
    h("label", { class: "check" }, notices, h("span", {}, "Email me when a letter arrives.")),
    err, go
  );
  app.replaceChildren(h("div", { style: "display:grid;place-items:center;padding:3rem 0 6rem" }, form));
  name.focus();
}

// ---------- the desk ----------
async function loadDesk(openPicker = false) {
  const [{ data: topics }, { data: threads }, { data: album }] = await Promise.all([
    sb.from("pliny_topics").select("slug,number,title,blurb").order("number"),
    sb.from("pliny_threads").select("id,topic_slug,status,created_at,stamps_left,reply_due_at,reply_sealed_at,reply_express,postcard_due_at,stamp_nos,stamp_inverted").order("created_at", { ascending: false }),
    sb.from("pliny_album").select("thread_id,slot,stamp_no,inverted"),
  ]);
  S.topics = topics || []; S.threads = threads || []; S.album = album || [];
  if (S.threads.length) {
    const { data: ls } = await sb.from("pliny_letters").select("id,thread_id,author,kind,created_at,deliver_at,recall_until").in("thread_id", S.threads.map(t => t.id)).order("created_at");
    S.lastBy = {}; S.lastPliny = {};
    for (const l of ls || []) { if (l.kind !== "postcard") S.lastBy[l.thread_id] = l; if (l.author === "pliny") S.lastPliny[l.thread_id] = l; }
  }
  const want = location.hash.slice(1);
  const pick = S.threads.find(t => t.id === want) || S.threads.find(t => t.status === "open");
  showThread(pick?.id || null);
  if (openPicker || !S.threads.length) openNewThread();
}
const topicOf = slug => S.topics.find(t => t.slug === slug) || { title: slug, number: "?" };

// Where a letter is on its journey. Stage 0: in your outbox (can be recalled); 1: at Pliny's desk;
// 2: sealed; 3: on the road to you (the last day).
function transit(th, last) {
  if (!last || last.author !== "student") return null;
  const now = Date.now(), due = th.reply_due_at ? new Date(th.reply_due_at) : null;
  let stage = 1;
  if (last.recall_until && new Date(last.recall_until) > now && !th.reply_sealed_at) stage = 0;
  else if (th.reply_sealed_at) stage = due && due - now > 86_400_000 ? 2 : 3;
  const labels = ["In your outbox", "At Pliny's desk", "Sealed", "On the road to you"];
  return { stage, label: labels[stage], due };
}
function seenKey(id) { return "pliny-seen-" + id; }

function drawer() {
  const open = S.threads.filter(t => t.status === "open"), closed = S.threads.filter(t => t.status !== "open");
  const item = t => {
    const tp = topicOf(t.topic_slug), last = S.lastBy?.[t.id], lp = S.lastPliny?.[t.id];
    const unread = lp && store.get(seenKey(t.id)) !== lp.id;
    const tr = transit(t, last);
    const state = !last ? "" : tr ? tr.label + (tr.due ? ` · due ${fmtShort(tr.due)}` : "") : unread ? "A new letter" : "Your turn to write";
    return h("li", {}, h("a", { href: "#" + t.id, "aria-current": S.current === t.id ? "page" : null },
      h("span", { class: "t" }, h("span", { class: "no" }, `N° ${tp.number}`), tp.title, unread ? h("span", { class: "dot", title: "Something new" }) : null),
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
  const { data: letters, error } = await sb.from("pliny_letters").select("id,author,kind,stuck,body,photos,created_at,deliver_at,recall_until").eq("thread_id", id).order("created_at");
  if (error) { app.replaceChildren(h("p", { class: "empty" }, friendly(error))); return; }
  const tp = topicOf(th.topic_slug);
  const last = [...letters].reverse().find(l => l.kind !== "postcard");
  const lastPliny = [...letters].reverse().find(l => l.author === "pliny");
  S.lastBy = S.lastBy || {}; S.lastPliny = S.lastPliny || {};
  if (last) S.lastBy[id] = last;
  if (lastPliny) { S.lastPliny[id] = lastPliny; store.set(seenKey(id), lastPliny.id); }

  // signed links for enclosed photos
  const paths = letters.flatMap(l => l.photos || []);
  const urls = {};
  if (paths.length) { const { data } = await sb.storage.from("pliny-photos").createSignedUrls(paths, 3600); for (const d of data || []) if (d.signedUrl) urls[d.path] = d.signedUrl; }

  const letterEls = letters.map(l => {
    const mine = l.author === "student";
    if (l.kind === "postcard") return h("article", { class: "postcard", id: "l-" + l.id },
      h("div", { class: "pc-text" }, h("div", { class: "letter-head" }, h("span", { class: "who" }, "A postcard from Pliny"), h("time", { datetime: l.deliver_at }, fmt(l.deliver_at))), h("div", { class: "body" }, l.body), reportLink(l)),
      h("div", { class: "pc-side", "aria-hidden": "true" }, h("div", { class: "pc-stamp" }, h("img", { src: "/assets/img/mark-offwhite.svg", alt: "" })), h("div", { class: "pc-lines" }, h("i"), h("i"), h("i"))));
    return h("article", { class: "paper letter" + (mine ? " mine" : ""), id: "l-" + l.id },
      h("div", { class: "letter-head" }, h("span", { class: "who" }, mine ? "Your letter" : "From Pliny"), h("time", { datetime: mine ? l.created_at : l.deliver_at }, fmt(mine ? l.created_at : l.deliver_at))),
      mine && l.stuck ? h("p", { class: "stuck-tag" }, "You said you were stuck") : null,
      h("div", { class: "body" }, l.body),
      (l.photos || []).length ? h("div", { class: "photos" }, l.photos.map(p => urls[p] ? h("a", { href: urls[p], target: "_blank", rel: "noopener" }, h("img", { src: urls[p], alt: "Photo enclosed with your letter" })) : null)) : null,
      mine ? null : reportLink(l),
      mine ? (S.member?.avatar_face ? markEl(S.member.avatar_face, S.member.avatar_bg, "seal seal-mine") : null)
           : h("div", { class: "seal", "aria-hidden": "true" }, h("img", { src: "/assets/img/mark-offwhite.svg", alt: "" })));
  });

  let tail;
  if (th.status !== "open") tail = h("p", { class: "empty", style: "padding:1rem 0" }, "This correspondence is closed. Its letters stay here, and you can print them as a bound collection.");
  else if (last?.author === "student") tail = tracker(th, last);
  else tail = composer(th);

  app.replaceChildren(h("div", { class: "desk" }, drawer(), h("section", {},
    h("header", { class: "thread-head" },
      h("p", { class: "eyebrow" }, `Problem N° ${tp.number}`),
      h("h1", { class: "thread-title" }, tp.title),
      h("div", { class: "thread-meta" },
        h("span", {}, `Begun ${fmtShort(th.created_at)}`),
        th.status === "open" ? stampRow(th) : null,
        h("a", { href: `/collection.html?t=${th.id}`, target: "_blank" }, "Bound collection"),
        h("button", { type: "button", class: "linkish", onclick: ev => shareProblem(tp, ev.currentTarget) }, "Share this problem"),
        th.status === "open" ? h("button", { class: "linkish", onclick: () => closeThread(th) }, "Close this correspondence") : null)),
    h("div", { class: "stack" }, letterEls, tail))));
  if (location.hash.slice(1) !== id) history.replaceState(null, "", "#" + id);
}

// ---------- a letter in transit ----------
function tracker(th, last) {
  const tr = transit(th, last), err = h("p", { class: "err", hidden: true });
  const steps = ["Posted", "At Pliny's desk", "Sealed", "On the road", "Arrives"];
  const when = tr.due ? `${fmt(tr.due)}, about ${fmtTime(tr.due)}` : "soon";
  const say = [
    `Your letter is in your outbox until ${fmtTime(last.recall_until)}. Until then you can take it back and revise it.`,
    "Pliny has your letter and is reading it slowly, the way it deserves.",
    "Pliny's reply is written and sealed, waiting for the post.",
    "Pliny's reply is on the road to you. Not long now.",
  ][tr.stage];
  const act = async (fn, btn) => {
    err.hidden = true; btn.disabled = true;
    try { await fn(); } catch (e) { err.textContent = friendly(e); err.hidden = false; btn.disabled = false; }
  };
  const recallBtn = tr.stage === 0 ? h("button", { class: "btn ghost", onclick: ev => act(async () => {
    const { data, error } = await sb.rpc("pliny_recall", { p_thread: th.id });
    if (error) throw error;
    store.set("pliny-draft-" + th.id, data.body === "(A photo of my work is enclosed.)" ? "" : data.body);
    S.kept = S.kept || {}; S.kept[th.id] = { photos: data.photos || [], stuck: data.stuck, express: data.express };
    await loadDesk();
  }, ev.currentTarget) }, "Take it back and revise") : null;
  const canExpress = !th.reply_express && (th.stamps_left ?? 0) > 0 && !(S.member.post_speed === "brisk" && S.plan?.brisk) && tr.due && tr.due - Date.now() > 30 * 3_600_000;
  const expressBtn = canExpress ? h("button", { class: "btn ghost", onclick: ev => act(async () => {
    if (!confirm(`Use one of this correspondence's express stamps? Pliny's reply will come in about a day instead. You'll have ${th.stamps_left - 1} left.`)) { ev.target.disabled = false; return; }
    const { error } = await sb.rpc("pliny_express", { p_thread: th.id });
    if (error) throw error;
    await loadDesk();
  }, ev.currentTarget) }, tinyStamp(), `Affix an express stamp (${th.stamps_left} left)`) : null;
  if (tr.stage === 0) { const ms = new Date(last.recall_until) - Date.now() + 1500; setTimeout(() => { if (S.current === th.id) loadDesk(); }, Math.min(ms, 2 ** 31 - 1)); }
  return h("div", { class: "tracker paper" },
    h("div", { class: "tr-top" },
      h("div", { class: "env", html: ENVELOPE }),
      h("div", {},
        h("p", { class: "eyebrow ink" }, "Your letter's journey"),
        h("h3", {}, tr.label + "."),
        h("p", {}, say))),
    h("ol", { class: "route-track", "aria-label": "Where your letter is" },
      steps.map((s, i) => h("li", { class: i < tr.stage + 1 ? "done" : i === tr.stage + 1 ? "next" : "", "aria-current": i === tr.stage + 1 ? "step" : null }, h("i"), h("span", {}, s)))),
    h("p", { class: "arrive" }, h("span", {}, "Expected to arrive"), h("strong", {}, when),
      th.reply_express ? h("span", { class: "express-tag" }, tinyStamp("used"), "Express") : null),
    th.postcard_due_at ? h("p", { class: "pc-note" }, `You said you were stuck, so a postcard with a nudge will come first, on ${fmt(th.postcard_due_at)}.`) : null,
    recallBtn || expressBtn ? h("div", { class: "row" }, recallBtn, expressBtn) : null,
    err);
}

// ---------- writing back ----------
function composer(th) {
  const key = "pliny-draft-" + th.id;
  const ta = h("textarea", { id: "reply", "aria-label": "Your letter to Pliny", placeholder: `Dear Pliny,\n\n` });
  ta.value = store.get(key) || "";
  ta.addEventListener("input", () => store.set(key, ta.value || null));
  const files = [];
  const kept = S.kept?.[th.id] || { photos: [] }; // photos from a recalled letter, already uploaded
  const keptUrls = {};
  if (kept.photos.length) sb.storage.from("pliny-photos").createSignedUrls(kept.photos, 3600).then(({ data }) => { for (const d of data || []) keptUrls[d.path] = d.signedUrl; drawPreviews(); });
  const previews = h("div", { class: "previews" });
  const err = h("p", { class: "err", hidden: true });
  const fileIn = h("input", { type: "file", accept: "image/*", multiple: true });
  fileIn.addEventListener("change", async () => {
    err.hidden = true;
    for (const f of fileIn.files) {
      if (files.length + kept.photos.length >= 3) { err.textContent = "You can enclose up to three photos."; err.hidden = false; break; }
      try { const blob = await toJpeg(f); files.push(blob); } catch { err.textContent = `“${f.name}” couldn't be read. Try a JPEG or PNG photo.`; err.hidden = false; }
    }
    fileIn.value = ""; drawPreviews();
  });
  function drawPreviews() {
    previews.replaceChildren(
      ...kept.photos.map((p, i) => h("figure", {}, keptUrls[p] ? h("img", { src: keptUrls[p], alt: `Enclosed photo` }) : h("span", { class: "ph" }),
        h("button", { type: "button", "aria-label": "Remove photo", onclick: () => { kept.photos.splice(i, 1); drawPreviews(); } }, "×"))),
      ...files.map((b, i) => h("figure", {}, h("img", { src: URL.createObjectURL(b), alt: `Enclosed photo ${i + 1}` }),
        h("button", { type: "button", "aria-label": `Remove photo ${i + 1}`, onclick: () => { files.splice(i, 1); drawPreviews(); } }, "×"))));
  }
  const send = h("button", { class: "btn", type: "submit" }, "Seal and send");
  const brisk = S.member.post_speed === "brisk" && !!S.plan?.brisk;
  const stuck = h("input", { type: "checkbox", checked: !!kept.stuck });
  let stuckTouched = !!kept.stuck;
  stuck.addEventListener("change", () => { stuckTouched = true; });
  ta.addEventListener("input", () => { if (!stuckTouched) stuck.checked = /\b(i'?m|i am|feel|still|really|quite|bit) (so |completely |totally )?stuck\b/i.test(ta.value); });
  const express = h("input", { type: "checkbox", checked: !!kept.express && (th.stamps_left ?? 0) > 0 });
  const postName = POSTS.find(o => o.v === (S.member.post_speed || "regular")).t.toLowerCase();
  if (kept.photos.length) drawPreviews();
  const form = h("form", { class: "paper compose", onsubmit: async ev => {
    ev.preventDefault(); err.hidden = true;
    if (!ta.value.trim() && !files.length && !kept.photos.length) { err.textContent = "Your letter is empty."; err.hidden = false; return; }
    if (!confirm("Seal and send this letter? For three hours afterwards you can take it back and revise it. After that it's on Pliny's desk.")) return;
    send.disabled = true; send.textContent = "Sealing…";
    try {
      const uid = S.session.user.id, paths = [...kept.photos];
      for (const b of files) {
        const path = `${uid}/${th.id}/${crypto.randomUUID()}.jpg`;
        const { error } = await sb.storage.from("pliny-photos").upload(path, b, { contentType: "image/jpeg" });
        if (error) throw error; paths.push(path);
      }
      const { error } = await sb.rpc("pliny_send", { p_thread: th.id, p_body: ta.value, p_photos: paths, p_stuck: stuck.checked, p_express: express.checked });
      if (error) throw error;
      store.set(key, null); if (S.kept) delete S.kept[th.id];
      await loadDesk();
    } catch (e) { err.textContent = friendly(e); err.hidden = false; send.disabled = false; send.textContent = "Seal and send"; }
  } },
    h("label", { class: "big", for: "reply" }, "Write back"),
    ta,
    h("p", { class: "hint" }, "Half-formed thoughts are welcome. Your draft is kept on this device until you send it."),
    previews,
    h("div", { class: "options" },
      h("label", { class: "check" }, stuck, h("span", {}, h("b", {}, "I'm stuck. "),
        brisk ? "Pliny will know, and your brisk post brings the full letter tomorrow anyway." : "Pliny will send a postcard with one small nudge the next morning. The full letter still comes on its usual schedule.")),
      !brisk && (th.stamps_left ?? 0) > 0 ? h("label", { class: "check" }, express, h("span", {}, tinyStamp(), h("b", {}, " Use an express stamp. "),
        `The reply comes in about a day instead of by ${postName} post. ${th.stamps_left} of ${th.stamp_nos?.length || 3} left in this correspondence.`)) : null),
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
// The problems are numbered 1 to 150 so people can refer to them ("I'm on N° 42"). Offer the next few
// you haven't begun, a way to jump to any number, a surprise, and the whole list.
function openNewThread(preset = null) {
  const dlg = document.getElementById("new-thread"), pick = document.getElementById("topic-pick"), err = document.getElementById("new-err");
  err.hidden = true;
  const begun = new Set(S.threads.map(t => t.topic_slug));
  const openSlugs = new Set(S.threads.filter(t => t.status === "open").map(t => t.topic_slug));
  const fresh = S.topics.filter(t => !begun.has(t.slug));
  const limit = S.plan?.open ?? 1;
  const full = S.threads.filter(t => t.status === "open").length >= limit;
  const begin = async (t, btn) => {
    err.hidden = true; if (btn) btn.disabled = true;
    const { data, error } = await sb.rpc("pliny_start", { p_number: t.number });
    if (error) { err.textContent = friendly(error); err.hidden = false; if (btn) btn.disabled = false; return; }
    const pending = beginPending();
    if (pending?.number === t.number) { if (pending.code) sb.rpc("pliny_invite_begun", { p_code: pending.code }); store.set("pliny-begin", null); }
    dlg.close(); location.hash = data; await loadDesk();
  };
  const card = t => h("button", { type: "button", class: "pick-card", disabled: openSlugs.has(t.slug) || full, onclick: ev => begin(t, ev.currentTarget) },
    h("span", { class: "s" }, `N° ${t.number}`), h("span", { class: "t" }, t.title), h("span", { class: "b" }, t.blurb));

  const num = h("input", { type: "number", min: "1", max: String(S.topics.length || 150), inputmode: "numeric", "aria-label": "Problem number", placeholder: "42" });
  const preview = h("div", { class: "num-preview" });
  const showNum = () => {
    const t = S.topics.find(x => x.number === Number(num.value));
    preview.replaceChildren(t ? card(t) : num.value ? h("p", { class: "fine" }, `There's no N° ${num.value}. The problems run from 1 to ${S.topics.length}.`) : "");
  };
  num.addEventListener("input", showNum);

  const surprise = h("button", { type: "button", class: "btn ghost", disabled: full || !fresh.length, onclick: ev => begin(fresh[Math.floor(Math.random() * fresh.length)], ev.currentTarget) }, "Let Pliny choose");

  pick.replaceChildren(...[
    full ? h("p", { class: "err" }, ...({
      starter: ["Starter keeps one correspondence open at a time. Close it to begin another, or ", h("a", { href: PRICING, target: "_blank", rel: "noopener" }, "move to Pro or Ultra"), " for three or four."],
      pro: ["Pro keeps up to three correspondences open. Close one to begin another, or ", h("a", { href: PRICING, target: "_blank", rel: "noopener" }, "move to Ultra"), " for four."],
      ultra: ["You have four correspondences open, the most at once. Close one to begin another."],
    }[S.plan?.plan || "starter"])) : null,
    fresh.length ? h("div", {}, h("p", { class: "eyebrow ink" }, "Next in order"), h("div", { class: "topic-pick-grid" }, fresh.slice(0, 3).map(card))) : null,
    h("div", { class: "num-go" },
      h("label", {}, h("span", { class: "eyebrow ink" }, "Or go to a number"), h("span", { class: "nf" }, h("span", { class: "no" }, "N°"), num)),
      h("div", { class: "or" }, surprise)),
    preview,
    h("details", { class: "browse" }, h("summary", {}, `Browse all ${S.topics.length}`),
      h("ol", { class: "browse-list" }, S.topics.map(t => h("li", {}, h("button", { type: "button", disabled: openSlugs.has(t.slug) || full, title: t.blurb, onclick: ev => begin(t, ev.currentTarget) },
        h("span", { class: "no" }, `N° ${t.number}`), h("span", {}, t.title), begun.has(t.slug) ? h("span", { class: "seen" }, openSlugs.has(t.slug) ? "open" : "begun before") : null)))))].filter(Boolean));
  if (preset) { num.value = String(preset); showNum(); setTimeout(() => preview.scrollIntoView({ block: "nearest" }), 50); }
  dlg.addEventListener("close", () => store.set("pliny-begin", null), { once: true });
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
  document.getElementById("set-post").replaceChildren(postPicker("set-post-speed", S.member.post_speed));
  openSettings.pick = markPicker("set", S.member.avatar_face, S.member.avatar_bg);
  document.getElementById("set-mark").replaceChildren(openSettings.pick.el);
  document.getElementById("set-plan").replaceChildren(
    h("span", {}, "Your plan: ", h("b", {}, PLAN_NAME[S.plan?.plan] || "Starter"), ` · ${S.plan?.open ?? 1} open at once · ${S.plan?.stamps ?? 2} express stamps each`),
    h("a", { href: PRICING, target: "_blank", rel: "noopener" }, S.plan?.plan === "ultra" ? "Manage on Cicero" : "Change plan on Cicero"));
  document.getElementById("set-err").hidden = true;
  dlg.showModal();
}
document.getElementById("settings-form").addEventListener("submit", async ev => {
  if (ev.submitter?.value !== "save") return;
  ev.preventDefault();
  const name = document.getElementById("set-name").value.trim(), notices = document.getElementById("set-notices").checked, err = document.getElementById("set-err");
  const post_speed = document.querySelector('input[name="set-post-speed"]:checked')?.value || "regular";
  const mark = openSettings.pick.value();
  const { error } = await sb.from("pliny_members").update({ name, email_notices: notices, post_speed, ...mark }).eq("user_id", S.session.user.id);
  if (error) { err.textContent = friendly(error); err.hidden = false; return; }
  Object.assign(S.member, { name, email_notices: notices, post_speed }, mark); setWho();
  if (S.current) showThread(S.current);
  document.getElementById("settings").close();
});
