// Pliny — the stamp album. Shows every stamp collected from the desk, and empty mounts for the rest.
import { createClient } from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm";
import { POOL, RARITY, stampHTML } from "./stamps.js?v=6305845";

const C = window.PLINY_CONFIG;
const sb = createClient(C.supabaseUrl, C.supabaseKey, { auth: { persistSession: true, autoRefreshToken: true, storageKey: "pliny-auth" } });
const root = document.getElementById("album");
const TIERS = ["common", "scarce", "rare", "very rare"];
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    root.innerHTML = `<section class="album-head"><p class="eyebrow">Your stamp album</p><h1>Sign in to see your album.</h1>
      <p><a class="btn" href="/desk.html">Go to your desk</a></p></section>`;
    return;
  }
  const [{ data: rows }, { data: me }] = await Promise.all([
    sb.from("pliny_album").select("stamp_no,inverted,collected_at").order("collected_at"),
    sb.from("pliny_members").select("name").eq("user_id", session.user.id).maybeSingle(),
  ]);
  render(rows || [], me?.name);
}

function render(rows, name) {
  const have = {}, misprints = {};
  for (const r of rows) {
    (have[r.stamp_no] ||= { n: 0, first: r.collected_at }).n++;
    if (r.inverted) misprints[r.stamp_no] = (misprints[r.stamp_no] || 0) + 1;
  }
  const got = Object.keys(have).length;
  const tier = t => {
    const all = POOL.filter(p => p.rarity === t);
    return `<li><span class="rar r-${t.replace(" ", "")}">${RARITY[t]}</span> <b>${all.filter(p => have[p.no]).length}</b> of ${all.length}</li>`;
  };
  const slot = p => {
    const h = have[p.no];
    const mark = { common: 0, scarce: 1, rare: 2, "very rare": 3 }[p.rarity];
    if (!h) return `<li class="mount missing r-${p.rarity.replace(" ", "")}" aria-label="Stamp ${p.no}, ${RARITY[p.rarity].toLowerCase()}, not yet found">
      <div class="hole"><span class="no">${p.no}</span><span class="marks">${"<i></i>".repeat(mark)}</span><span class="q">Not yet found</span></div>
      <p class="cap">${RARITY[p.rarity]}</p></li>`;
    return `<li class="mount" aria-label="Stamp ${p.no}, ${esc(p.name)}, ${RARITY[p.rarity].toLowerCase()}${h.n > 1 ? `, ${h.n} copies` : ""}">
      <div class="hold">${stampHTML(p)}${h.n > 1 ? `<span class="dupes">×${h.n}</span>` : ""}</div>
      <p class="cap"><span class="no">${p.no}</span> ${esc(p.name)} · <span class="r">${RARITY[p.rarity]}</span></p></li>`;
  };
  const mis = Object.keys(misprints).map(Number);
  root.innerHTML = `
  <section class="album-head">
    <p class="eyebrow">${name ? esc(name) + "'s" : "Your"} stamp album</p>
    <h1>${got ? `${got} of ${POOL.length} stamps <em>collected.</em>` : `An empty album, <em>for now.</em>`}</h1>
    <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${POOL.length}" aria-valuenow="${got}"><span style="width:${(got / POOL.length) * 100}%"></span></div>
    <ul class="tiers">${TIERS.map(tier).join("")}${mis.length ? `<li><span class="rar r-misprint">Misprints</span> <b>${mis.length}</b></li>` : ""}</ul>
    <p class="lede">Each correspondence is dealt three stamps from the Pliny Post issue. Open one on your desk and add it to your album. Rarer stamps turn up less often, and once in a long while a stamp comes printed upside down.</p>
  </section>
  ${mis.length ? `<section class="leaf misprint-leaf"><h2>Misprints</h2><p class="fine">Printed upside down. Keep these somewhere safe.</p>
    <ol class="mounts">${mis.map(n => { const p = POOL[n - 1]; return `<li class="mount"><div class="hold">${stampHTML(p, true)}${misprints[n] > 1 ? `<span class="dupes">×${misprints[n]}</span>` : ""}</div><p class="cap"><span class="no">${n}</span> ${esc(p.name)} · <span class="r">Inverted</span></p></li>`; }).join("")}</ol></section>` : ""}
  <section class="leaf"><h2>The issue</h2><ol class="mounts">${POOL.map(slot).join("")}</ol></section>`;
}
boot();
