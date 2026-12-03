// Pliny — a shared problem. Shows the problem a friend sent and lets the visitor begin it on their own desk.
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const C = window.PLINY_CONFIG;
const sb = createClient(C.supabaseUrl, C.supabaseKey, { auth: { persistSession: true, storageKey: "pliny-auth" } });
const root = document.getElementById("invite");
const q = new URLSearchParams(location.search);

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null) el.append(k);
  return el;
}

async function boot() {
  let p = null;
  const code = q.get("i");
  if (code) {
    const { data } = await sb.rpc("pliny_invite_info", { p_code: code });
    p = data;
  } else if (Number(q.get("n"))) {
    const { data } = await sb.from("pliny_topics").select("number,title,blurb").eq("number", Number(q.get("n"))).eq("active", true).maybeSingle();
    p = data;
  }
  if (!p) {
    root.replaceChildren(h("section", { class: "invite-card paper" },
      h("p", { class: "eyebrow ink" }, "Pliny"),
      h("h1", {}, "This envelope is empty."),
      h("p", {}, "The link may be mistyped. You can still choose a problem of your own."),
      h("p", {}, h("a", { class: "btn", href: "/desk.html" }, "Go to the writing desk"))));
    return;
  }
  const begin = () => {
    try { localStorage.setItem("pliny-begin", JSON.stringify({ number: p.number, code: code || null })); } catch {}
    location.href = "/desk.html";
  };
  document.title = `N° ${p.number}, ${p.title} · Pliny`;
  root.replaceChildren(
    h("section", { class: "invite-card paper" },
      h("p", { class: "eyebrow ink" }, p.from ? `${p.from} sent you a problem` : "A problem for you"),
      h("p", { class: "inv-no" }, `N° ${p.number}`),
      h("h1", {}, p.title),
      h("p", { class: "inv-blurb" }, p.blurb),
      p.from ? h("p", { class: "inv-from" }, `${p.from} is writing to Pliny about this one. You could too.`) : null,
      h("div", { class: "row" },
        h("button", { class: "btn", type: "button", onclick: begin }, `Begin N° ${p.number} with Pliny`),
        h("a", { class: "linkish", href: "/" }, "What is Pliny?")),
      h("div", { class: "seal", "aria-hidden": "true" }, h("img", { src: "/assets/img/mark-offwhite.svg", alt: "" }))),
    h("section", { class: "invite-how" },
      h("p", {}, "Pliny is a correspondent, not a tutor. You write a letter about the problem, with half-formed ideas welcome. A reply arrives in a day or a few, never with the answer, always with one good question. You'll sign in with a free Cicero account.")));
}
boot();
