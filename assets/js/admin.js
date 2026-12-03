// Pliny — the postmaster's desk (admins only; every action is checked again by the database).
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";

const C = window.PLINY_CONFIG;
const sb = createClient(C.supabaseUrl, C.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "pliny-auth" } });
const root = document.getElementById("pm");
const REASON = { answer: "Gave away the answer", wrong: "Mathematics is wrong", tone: "Unkind or inappropriate", other: "Something else" };
const SETTINGS = [
  ["letters_per_day", "Letters per person per day", "6"],
  ["new_members_per_day", "New desks per day", "40"],
  ["monthly_budget_usd", "Monthly spending ceiling (USD)", "25"],
  ["price_in_per_mtok", "Model price, input (USD per million tokens)", "3"],
  ["price_out_per_mtok", "Model price, output (USD per million tokens)", "15"],
  ["admin_email", "Postmaster's email", ""],
];
const fmt = d => new Date(d).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const friendly = e => (e?.message || String(e)).replace(/^.*?:\s*/, "");

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "value") el.value = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat()) if (k != null) el.append(k);
  return el;
}
async function act(action, id, value = null) {
  const { error } = await sb.rpc("pliny_admin_act", { p_action: action, p_id: String(id), p_value: value });
  if (error) { alert(friendly(error)); return false; }
  return true;
}

async function load() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { root.replaceChildren(h("p", { class: "empty" }, "Sign in on ", h("a", { href: "/desk.html" }, "your desk"), " first.")); return; }
  const { data: o, error } = await sb.rpc("pliny_admin_overview");
  if (error) { root.replaceChildren(h("p", { class: "empty" }, "This page is for the postmaster.")); return; }
  render(o);
}

function render(o) {
  const st = o.settings || {};
  const budget = Number(st.monthly_budget_usd || 25), spend = Number(o.month_spend || 0);
  const paused = st.paused === "yes", over = budget > 0 && spend >= budget;
  const pct = budget > 0 ? Math.min(100, (spend / budget) * 100) : 0;
  const openReports = o.reports.filter(r => r.status === "open");

  const tile = (n, label, sub) => h("div", { class: "pm-tile" }, h("b", {}, String(n)), h("span", {}, label), sub ? h("small", {}, sub) : null);

  const banner = (paused || over) ? h("div", { class: "pm-banner" },
    h("p", {}, paused ? "The postman is paused. Letters are waiting, not lost." : `This month's ceiling is reached ($${spend.toFixed(2)} of $${budget}). Letters are waiting.`),
    paused ? h("button", { class: "btn", type: "button", onclick: async () => { if (await act("setting", "paused", "")) load(); } }, "Resume the postman") : null) : null;

  const settings = h("form", { class: "pm-settings", onsubmit: async ev => {
    ev.preventDefault();
    for (const [k] of SETTINGS) {
      const v = ev.target.elements[k].value.trim();
      if (v !== (st[k] || "")) await act("setting", k, v);
    }
    load();
  } },
    SETTINGS.map(([k, label, ph]) => h("label", {}, h("span", {}, label), h("input", { name: k, value: st[k] || "", placeholder: ph, inputmode: k === "admin_email" ? "email" : "decimal" }))),
    h("div", { class: "row" },
      h("button", { class: "btn", type: "submit" }, "Save settings"),
      paused ? null : h("button", { class: "btn ghost", type: "button", onclick: async () => { if (confirm("Pause the postman? No new letters are written until you resume.")) { if (await act("setting", "paused", "yes")) load(); } } }, "Pause the postman")));

  const reportRow = r => h("li", { class: "pm-item" + (r.status === "open" ? " open" : "") },
    h("div", {},
      h("p", { class: "pm-what" }, h("b", {}, REASON[r.reason] || r.reason), ` · N° ${r.number} ${r.title} · ${r.name || "someone"} · ${fmt(r.created_at)}`),
      r.note ? h("p", { class: "pm-note" }, `“${r.note}”`) : null,
      r.status === "resolved" ? h("p", { class: "pm-res" }, "Resolved" + (r.resolution ? `: ${r.resolution}` : "")) : null),
    h("div", { class: "pm-actions" },
      h("button", { class: "btn ghost", type: "button", onclick: () => openThread(r.thread_id, r.letter_id) }, "Read"),
      r.status === "open" ? h("button", { class: "btn", type: "button", onclick: async () => {
        const note = prompt("What did you do? (optional, for your own records)", "") ;
        if (note === null) return;
        if (await act("resolve", r.id, note)) load();
      } }, "Resolve") : null));

  const failedRow = f => h("li", { class: "pm-item open" },
    h("div", {}, h("p", { class: "pm-what" }, h("b", {}, "Pliny couldn't write a reply"), ` · N° ${f.number} ${f.title} · ${f.name} · ${f.attempts} tries`)),
    h("div", { class: "pm-actions" },
      h("button", { class: "btn ghost", type: "button", onclick: () => openThread(f.thread_id) }, "Read"),
      h("button", { class: "btn", type: "button", onclick: async () => { if (await act("retry", f.thread_id)) load(); } }, "Try again")));

  root.replaceChildren(
    h("section", { class: "pm-head" },
      h("p", { class: "eyebrow" }, "The postmaster's desk"),
      h("h1", {}, openReports.length ? `${openReports.length} report${openReports.length === 1 ? "" : "s"} to read.` : "All quiet at the post office."),
      banner),
    h("section", { class: "pm-tiles" },
      tile(o.members, "desks", `${o.members_today} new today`),
      tile(o.open_threads, "open correspondences"),
      tile(o.letters_today, "letters written today"),
      tile(o.waiting, "waiting for Pliny"),
      h("div", { class: "pm-tile wide" },
        h("b", {}, `$${spend.toFixed(2)}`), h("span", {}, `spent this month of $${budget} · ${o.month_letters} letters and postcards written`),
        h("div", { class: "bar" }, h("i", { style: `width:${pct}%` })))),
    h("section", { class: "pm-sec" }, h("h2", {}, "Reports"),
      o.reports.length ? h("ul", { class: "pm-list" }, o.reports.map(reportRow)) : h("p", { class: "fine" }, "No one has reported a letter. Readers see “Something wrong with this letter?” under each of Pliny's letters.")),
    o.failed.length ? h("section", { class: "pm-sec" }, h("h2", {}, "Letters Pliny couldn't write"), h("ul", { class: "pm-list" }, o.failed.map(failedRow))) : null,
    h("section", { class: "pm-sec" }, h("h2", {}, "Limits and spending"),
      h("p", { class: "fine" }, "Spending is estimated from the tokens each letter uses and the prices below. Check the prices against Anthropic's current pricing. When the ceiling is reached, Pliny stops writing until next month or until you raise it, and you get one email."),
      settings));
}

// Read a reported or failed correspondence, with the private notes, and act on Pliny's letters.
async function openThread(threadId, focusLetter = null) {
  const dlg = document.getElementById("pm-thread"), body = document.getElementById("pm-thread-body");
  const { data, error } = await sb.rpc("pliny_admin_thread", { p_thread: threadId });
  if (error) { alert(friendly(error)); return; }
  const letters = data.letters || [];
  const lastPlinyLetter = [...letters].reverse().find(l => l.kind === "letter");
  body.replaceChildren(
    h("div", { class: "pm-thread-head" },
      h("div", {}, h("p", { class: "eyebrow ink" }, `N° ${data.topic.number} · ${data.name || ""}`), h("h2", {}, data.topic.title)),
      h("button", { class: "btn ghost", type: "button", onclick: () => dlg.close() }, "Close")),
    h("details", { class: "pm-notes" }, h("summary", {}, "Pliny's private notes for this problem"), h("p", {}, data.topic.notes)),
    h("ol", { class: "pm-letters" }, letters.map(l => h("li", { class: `pm-letter ${l.author}${l.withdrawn ? " withdrawn" : ""}${l.id === focusLetter ? " focus" : ""}`, id: "pm-" + l.id },
      h("p", { class: "pm-meta" }, `${l.author === "pliny" ? (l.kind === "postcard" ? "Pliny's postcard" : "Pliny") : data.name || "Student"} · ${fmt(l.author === "pliny" ? l.deliver_at : l.created_at)}${l.photos ? ` · ${l.photos} photo${l.photos === 1 ? "" : "s"}` : ""}${l.withdrawn ? " · withdrawn" : ""}`),
      h("div", { class: "pm-body" }, l.body),
      l.author === "pliny" && !l.withdrawn ? h("div", { class: "pm-actions" },
        l.id === lastPlinyLetter?.id
          ? h("button", { class: "btn", type: "button", onclick: async () => {
              if (!confirm("Delete this letter and have Pliny write it again? The reader gets the new letter in about 15 minutes, or at its original time if that's later.")) return;
              if (await act("rewrite", l.id)) { dlg.close(); load(); }
            } }, "Have Pliny rewrite it")
          : h("button", { class: "btn ghost", type: "button", onclick: async () => {
              if (!confirm("Withdraw this letter? The reader will no longer see it.")) return;
              if (await act("withdraw", l.id)) openThread(threadId, focusLetter);
            } }, "Withdraw")) : null))));
  if (!dlg.open) dlg.showModal();
  document.getElementById("pm-" + focusLetter)?.scrollIntoView({ block: "center" });
}

load();
