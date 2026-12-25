"use strict";
(async () => {
const {config, cafes:savedCafes, city} = JSON.parse(document.getElementById("data").textContent);
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const fmt = v => v == null ? "—" : String(Math.round(v * 100) / 100);
const day = iso => iso.split("-").reverse().join(".");
const phone = matchMedia("(max-width:760px)"), calm = matchMedia("(prefers-reduced-motion:reduce)");
const METRICS = {score:"ציון", coffee:"קפה", croissant:"מאפה", space:"חלל", price:"מחיר"};
const PARTS = ["coffee", "croissant", "space", "price"];

/* ---------- הדירוגים: ישר מהגיליון, ואם הוא לא זמין, מהעותק השמור ---------- */
function parseCsv(text){
  const rows = [[]]; let cell = "", quoted = false;
  for(let i = 0; i < text.length; i++){
    const c = text[i];
    if(quoted) c !== '"' ? cell += c : text[i + 1] === '"' ? (cell += c, i++) : quoted = false;
    else if(c === '"') quoted = true;
    else if(c === ","){ rows.at(-1).push(cell); cell = ""; }
    else if(c === "\n"){ rows.at(-1).push(cell); cell = ""; rows.push([]); }
    else if(c !== "\r") cell += c;
  }
  rows.at(-1).push(cell);
  return rows;
}
function readSheet(text){
  const [head, ...rows] = parseCsv(text.replace(/^\uFEFF/, "")), at = {};
  const names = {date:"תאריך הביקור", name:"שם בית הקפה", coffee:"איכות הקפה", croissant:"איכות הקרואסון", space:"חלל ישיבה ושירות",
    price:"מחיר", score:"ציון סופי", notes:"הערות ומשתתפים", address:"adress", lat:"lat", lng:"lng", placeId:"place_id"};
  for(const k in names){
    at[k] = head.findIndex(h => h.trim() === names[k]);
    if(at[k] < 0 && k !== "placeId") throw new Error("חסרה עמודה: " + names[k]);
  }
  const places = new Map();
  for(const r of rows){
    const get = k => (r[at[k]] || "").trim(), num = k => get(k) === "" || isNaN(get(k)) ? null : +get(k);
    const d = get("date").match(/^(\d{1,2})[./](\d{1,2})[./](\d{2}|\d{4})$/), marks = {};
    PARTS.forEach(k => marks[k] = num(k));
    const score = num("score") ?? (PARTS.every(k => marks[k] != null) ? PARTS.reduce((n, k) => n + marks[k] * config.weights[k] / 100, 0) : null);
    if(!get("name") || !d || score == null || num("lat") == null || num("lng") == null) continue;
    const visit = {date:`${d[3].padStart(4, "20")}-${d[2].padStart(2, "0")}-${d[1].padStart(2, "0")}`,
      score:Math.round((score + 1e-9) * 100) / 100, ...marks, notes:get("notes") === "לא צוין" ? "" : get("notes")};
    const place = {address:get("address"), lat:num("lat"), lng:num("lng"), placeId:get("placeId") || null};
    places.set(get("name"), [...(places.get(get("name")) || []), {visit, place}]);
  }
  return [...places].map(([name, list]) => {
    list.sort((a, b) => b.visit.date.localeCompare(a.visit.date));
    return {name, ...list[0].place, placeId:list.find(x => x.place.placeId)?.place.placeId || null, visits:list.map(x => x.visit)};
  });
}
const visitsIn = list => list.reduce((n, c) => n + c.visits.length, 0);
async function loadCafes(){
  const base = `https://docs.google.com/spreadsheets/d/${config.sheet.id}`, gid = config.sheet.gid;
  for(const url of [`${base}/export?format=csv&gid=${gid}`, `${base}/gviz/tq?tqx=out:csv&headers=1&gid=${gid}`]){
    try{
      const res = await fetch(url, {cache:"no-store", signal:AbortSignal.timeout(4000)});
      if(!res.ok) throw new Error(res.status);
      const live = readSheet(await res.text());
      if(visitsIn(live) < visitsIn(savedCafes)) throw new Error("בגיליון פחות ביקורים מבעותק השמור");
      const known = new Map(savedCafes.map(c => [c.name, c]));
      for(const c of live){
        const k = known.get(c.name);
        if(!c.placeId && k?.placeId && metres(c, k) < 200) Object.assign(c, {placeId:k.placeId, lat:k.lat, lng:k.lng});
      }
      return live;
    }catch(e){ console.warn("הגיליון:", e.message); }
  }
  return null;
}
function metres(a, b){
  return Math.hypot((a.lat - b.lat) * 111000, (a.lng - b.lng) * 94400);
}
const far = m => m < 950 ? `${Math.max(50, Math.round(m / 50) * 50)} מ׳` : `${(m / 1000).toFixed(1)} ק״מ`;

/* ---------- מצב ---------- */
let cafes = savedCafes, metric = "score", sort = "score", query = "", chosen = null, visitAt = 0, me = null, only = new Set(), band = null;
config.bands.forEach((b, i) => document.documentElement.style.setProperty(`--b${i}`, b.color));
const valueOf = (c, m = metric) => c.visits[0][m];
const bandOf = v => config.bands.find(b => v >= b.min - 1e-9) || config.bands.at(-1);
/* שפת הסימון של כל האתר: נקודה בצבע הציון, ולידה המספר */
const step = v => v == null ? config.bands.length - 1 : config.bands.indexOf(bandOf(v));
const dot = v => `<i class="sym s${step(v)}"></i>`;
const edge = i => i === config.bands.length - 1 ? "#7C8CA3" : "#FFFFFF";
const AXIS = [5, 9];
const along = v => Math.min(100, Math.max(0, (v - AXIS[0]) / (AXIS[1] - AXIS[0]) * 100));
const mean = list => list.reduce((a, b) => a + b, 0) / (list.length || 1);
const rank = c => 1 + cafes.filter(o => valueOf(o, "score") > valueOf(c, "score")).length;
const CHIPS = {
  good:["8 ומעלה", c => valueOf(c) >= 8],
  year:[() => `ביקורי ${lastYear()}`, c => c.visits.some(v => v.date.startsWith(lastYear()))],
  again:["חזרנו לשם", c => c.visits.length > 1]
};
const lastYear = () => cafes.flatMap(c => c.visits.map(v => v.date.slice(0, 4))).sort().at(-1);

/* ---------- מפה ---------- */
maplibregl.setRTLTextPlugin(new URL("vendor/rtl-text.js", location.href).href, false).catch(() => {});
let map = null;
const pins = new Map();
const cityBox = () => cafes.reduce((b, c) => b.extend([c.lng, c.lat]), new maplibregl.LngLatBounds());
const room = () => phone.matches ? {top:96, bottom:Math.min(innerHeight * .62, innerHeight - sheetY() - 60) + 12, left:26, right:26} : {top:80, bottom:60, left:100, right:60};
try{
  map = new maplibregl.Map({container:"map", style:basemap(city), bounds:cityBox(), fitBoundsOptions:{padding:phone.matches ? {top:100, bottom:innerHeight * .46, left:24, right:24} : {top:80, bottom:60, left:100, right:60}},
    minZoom:10, maxZoom:18.5, maxBounds:[[34.85, 31.58], [35.58, 31.98]], attributionControl:false, dragRotate:false, pitchWithRotate:false});
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.AttributionControl({compact:true}), "bottom-left");
  map.on("click", () => chosen && phone.matches && snap("peek"));
  let queued = false;
  map.on("move", () => { if(!queued){ queued = true; requestAnimationFrame(() => { queued = false; declutter(); }); } });
}catch(e){
  console.error(e);
  $("#map").innerHTML = '<p class="empty nomap">הדפדפן הזה לא מצליח להציג את המפה. הדירוג עצמו עובד כרגיל.</p>';
}

function drawPins(){
  if(!map) return;
  pins.forEach(p => p.marker.remove()); pins.clear();
  const ruler = document.createElement("canvas").getContext("2d");
  ruler.font = "600 13px Plex, Arial";
  for(const c of cafes){
    const el = document.createElement("div");
    el.className = "pin"; el.tabIndex = 0; el.setAttribute("role", "button");
    el.innerHTML = `<i class="sym"></i><span class="lab"><b></b><em>${esc(c.name)}</em></span>`;
    const marker = new maplibregl.Marker({element:el, anchor:"center"}).setLngLat([c.lng, c.lat]).addTo(map);
    el.setAttribute("aria-label", `${c.name}, ציון ${fmt(valueOf(c, "score"))}`);
    el.addEventListener("click", e => { e.stopPropagation(); choose(c, false); });
    el.addEventListener("keydown", e => { if(e.key === "Enter" || e.key === " "){ e.preventDefault(); choose(c, false); } });
    el.addEventListener("mouseenter", () => heat(c, true)); el.addEventListener("mouseleave", () => heat(c, false));
    pins.set(c.name, {c, el, marker, wide:ruler.measureText(c.name).width + 6});
  }
}
function paintPins(shown){
  const visible = new Set(shown.map(c => c.name));
  pins.forEach(p => {
    const v = valueOf(p.c);
    p.off = !visible.has(p.c.name) && p.c !== chosen;
    p.el.querySelector(".sym").className = `sym s${step(v)}`;
    p.r = 8;
    p.el.style.display = p.off ? "none" : "";
    p.el.querySelector("b").textContent = fmt(v);
    p.el.classList.toggle("on", p.c === chosen);
  });
  declutter();
}
/* מרחוק רואים רק נקודות. כשמתקרבים מופיע הציון ואחריו השם, בצד שבו יש מקום פנוי.
   הגבוהים בוחרים ראשונים */
function declutter(){
  if(!map) return;
  const list = [...pins.values()].filter(p => !p.off).map(p => ({p, at:map.project([p.c.lng, p.c.lat])}))
    .sort((a, b) => (b.p.c === chosen) - (a.p.c === chosen) || (valueOf(b.p.c) ?? 0) - (valueOf(a.p.c) ?? 0));
  const taken = list.map(({p, at}) => { const r = p.r + (p.c === chosen ? 6 : 1); return {p, box:[at.x - r, at.y - r, at.x + r, at.y + r]}; });
  const free = (b, own) => taken.every(({p, box:o}) => p === own || b[2] < o[0] || b[0] > o[2] || b[3] < o[1] || b[1] > o[3]);
  const zoom = map.getZoom(), numbers = zoom >= 13.3, near = zoom >= 14.4;
  list.forEach(({p, at}, i) => {
    const on = p.c === chosen, gap = p.r + (on ? 8 : 4), num = on ? 44 : 33, tall = on ? 25 : 17;
    const spots = (w, h) => ({
      r:[at.x + gap, at.y - h / 2, at.x + gap + w, at.y + h / 2], l:[at.x - gap - w, at.y - h / 2, at.x - gap, at.y + h / 2],
      t:[at.x - w / 2, at.y - gap - h, at.x + w / 2, at.y - gap], b:[at.x - w / 2, at.y + gap, at.x + w / 2, at.y + gap + h]});
    const find = (w, h) => Object.entries(spots(w, h)).sort((x, y) => on ? "btrl".indexOf(x[0]) - "btrl".indexOf(y[0]) : 0).find(([, b]) => free(b, p));
    let named = on || near, spot = named ? find(Math.max(num, p.wide), tall + 15) : null;
    if(!spot && !on){ named = false; spot = numbers ? find(num, tall) : null; }
    if(!spot && on) spot = ["b", spots(Math.max(num, p.wide), tall + 15).b];
    if(spot) taken.push({p:null, box:spot[1]});
    p.el.className = p.el.className.replace(/ (at-\w|named|shown)/g, "") + (spot ? ` shown at-${spot[0]}${named ? " named" : ""}` : "");
    p.el.style.zIndex = on ? 999 : 500 - i;
  });
}
function heat(c, on){
  pins.get(c.name)?.el.classList.toggle("hot", on);
  $(`#cafes [data-name="${CSS.escape(c.name)}"]`)?.classList.toggle("hot", on);
}
const glide = opts => map?.[calm.matches ? "jumpTo" : "flyTo"]({...opts, speed:1.1, maxDuration:2600, essential:true});

/* ---------- רשימה ---------- */
function shownCafes(){
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const list = cafes.filter(c => (band == null || step(valueOf(c)) === band) && [...only].every(k => CHIPS[k][1](c)) &&
    words.every(w => `${c.name} ${c.address} ${c.visits.map(v => v.notes).join(" ")}`.toLowerCase().includes(w)));
  const by = {
    score:(a, b) => (valueOf(b) ?? 0) - (valueOf(a) ?? 0), worst:(a, b) => (valueOf(a) ?? 99) - (valueOf(b) ?? 99),
    date:(a, b) => b.visits[0].date.localeCompare(a.visits[0].date), name:(a, b) => a.name.localeCompare(b.name, "he"),
    near:(a, b) => me ? metres(a, me) - metres(b, me) : 0
  }[sort];
  return list.sort((a, b) => by(a, b) || a.name.localeCompare(b.name, "he"));
}
function drawList(){
  const list = shownCafes(), all = list.length === cafes.length;
  $("#count").textContent = all ? `${cafes.length} מקומות, ${visitsIn(cafes)} ביקורים. מישהו צריך לעשות את זה.` : `${list.length} מתוך ${cafes.length} מקומות`;
  /* ציון שווה, מקום שווה */
  const place = i => sort === "score" && i && valueOf(list[i]) === valueOf(list[i - 1]) ? place(i - 1) : i + 1;
  $("#cafes").innerHTML = list.length ? list.map((c, i) => `<li><button data-name="${esc(c.name)}">
      <span class="at">${place(i)}</span>
      <span><strong>${esc(c.name)}</strong><small>${sort === "near" && me ? `${far(metres(c, me))} ממך` : day(c.visits[0].date)}${c.visits.length > 1 ? `, ${c.visits.length} ביקורים` : ""}</small></span>
      <span class="line"><i class="sym s${step(valueOf(c))}" style="right:${along(valueOf(c)).toFixed(1)}%"></i></span><b class="val">${fmt(valueOf(c))}</b></button></li>`).join("")
    : `<li class="empty">לא מצאנו. או שעוד לא היינו שם, או שהיינו ומעדיפים לא לדבר על זה.<br><button id="clear">לנקות את הסינון</button></li>`;
  $("#clear")?.addEventListener("click", () => { only.clear(); band = null; query = $("#search").value = ""; drawAll(); });
  paintPins(list);
}
const byName = name => cafes.find(c => c.name === name);
const rowOf = e => byName(e.target.closest("[data-name]")?.dataset.name);
document.addEventListener("click", e => { if(e.target.closest("[data-name]")) choose(rowOf(e), true); });
["mouseover", "mouseout"].forEach(t => $("#cafes").addEventListener(t, e => { const c = rowOf(e); c && heat(c, t === "mouseover"); }));

function drawControls(){
  $("#metric").innerHTML = Object.entries(METRICS).map(([k, label]) => `<button data-metric="${k}" aria-pressed="${k === metric}">${label}</button>`).join("");
  $("#chips").innerHTML = Object.entries(CHIPS).map(([k, [label]]) =>
    `<button data-only="${k}" aria-pressed="${only.has(k)}">${typeof label === "function" ? label() : label}</button>`).join("");
  const counts = config.bands.map((_, i) => cafes.filter(c => step(valueOf(c)) === i).length), most = Math.max(...counts);
  $("#legend").innerHTML = `<p>${metric === "price" ? "מחיר, גבוה זה זול" : METRICS[metric]}</p>` + config.bands.map((b, i, all) => {
    const last = i === all.length - 1, label = last ? `מתחת ל-${all[i - 1].min}` : `${b.min} ומעלה`;
    return `<button data-band="${i}" aria-pressed="${band === i}" aria-label="${label}, ${counts[i]} מקומות"><i class="sym s${i}"></i><b>${last ? `<${all[i - 1].min}`.replace("<", "&lt;") : `${b.min}+`}</b><u style="width:${counts[i] / most * 100}%"></u><span>${counts[i]}</span></button>`;
  }).join("");
}
$("#legend").addEventListener("click", e => {
  const b = e.target.closest("[data-band]"); if(!b) return;
  band = band === +b.dataset.band ? null : +b.dataset.band;
  if(chosen) leave();
  drawAll(); $(`[data-band="${b.dataset.band}"]`).focus({preventScroll:true});
});
$("#metric").addEventListener("click", e => { const k = e.target.dataset.metric; if(k){ metric = k; band = null; drawAll(); $(`[data-metric=${k}]`).focus({preventScroll:true}); } });
$("#chips").addEventListener("click", e => { const k = e.target.dataset.only; if(k){ only.has(k) ? only.delete(k) : only.add(k); drawAll(); $(`[data-only=${k}]`).focus({preventScroll:true}); } });
$("#search").addEventListener("input", e => { query = e.target.value.trim(); drawList(); });
$("#search").addEventListener("focus", () => phone.matches && snap("full"));
$("#sort").addEventListener("change", e => {
  sort = e.target.value;
  if(sort === "near" && !me) findMe(() => drawList());
  drawList(); $("#cafes").scrollTop = 0;
});

/* ---------- כרטיס ---------- */
function choose(c, fly){
  if(!c) return;
  chosen = c; visitAt = 0;
  drawCafe(); showPanel("cafe");
  if(phone.matches) snap("half");
  paintPins(shownCafes());
  history.replaceState(null, "", "?cafe=" + encodeURIComponent(c.name));
  const zoom = Math.max(map?.getZoom() ?? 0, fly ? 15.2 : 14);
  glide({center:[c.lng, c.lat], zoom, padding:phone.matches ? {top:90, bottom:innerHeight * .5, left:0, right:0} : {top:0, bottom:0, left:0, right:0}});
}
function leave(){
  chosen = null;
  history.replaceState(null, "", location.pathname);
  showPanel("list"); drawList();
}
function drawCafe(){
  const c = chosen, v = c.visits[visitAt], before = c.visits[visitAt + 1], latest = visitAt === 0;
  const url = "https://www.google.com/maps/search/?api=1&query=" + (c.placeId ? `${encodeURIComponent(c.name)}&query_place_id=${c.placeId}` : `${c.lat},${c.lng}`);
  const change = before ? Math.round((v.score - before.score) * 100) / 100 : 0;
  const near = cafes.filter(o => o !== c).map(o => [o, metres(o, c)]).sort((a, b) => a[1] - b[1]).slice(0, 3);
  $("#cafe").innerHTML = `
    <button class="back" id="back"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>לדירוג</button>
    <h2>${esc(c.name)}</h2>
    ${c.address ? `<p class="where"><span>${esc(c.address)}</span>${me ? `, ${far(metres(c, me))} ממך` : ""}</p>` : ""}
    <div class="verdict"><b class="s${step(v.score)}">${fmt(v.score)}</b><p>${esc(bandOf(v.score).verdict)}
      <small>${latest ? `מקום ${rank(c)} מתוך ${cafes.length}` : "ביקור קודם"}, ${day(v.date)}</small>
      ${before ? `<small class="${change > 0 ? "up" : change < 0 ? "down" : ""}">${change ? `${change > 0 ? "עלה" : "ירד"} ב-${fmt(Math.abs(change))} מהביקור הקודם` : "בדיוק כמו בביקור הקודם"}</small>` : ""}</p></div>
    ${standing(c, v.score)}
    <div class="acts"><a href="${esc(url)}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24"><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.500C5 14.800 12 21 12 21z"/><circle cx="12" cy="9.500" r="2.300"/></svg>גוגל מפות</a>
      <button id="share"><svg viewBox="0 0 24 24"><path d="M12 15V4M8 7.500 12 3.500l4 4M5 13v6.500h14V13"/></svg>שיתוף</button></div>
    ${c.visits.length > 1 ? `<h3>חזרנו לוודא</h3><div class="when">${c.visits.map((x, i) => `<button data-visit="${i}" aria-pressed="${i === visitAt}">${dot(x.score)}<b class="num">${fmt(x.score)}</b><small>${day(x.date)}</small></button>`).reverse().join("")}</div>` : ""}
    <h3>ממה זה מורכב</h3>
    <div class="marks">${PARTS.map(k => {
      const avg = mean(cafes.map(o => o.visits[0][k]).filter(x => x != null));
      return `<div class="mark"><span>${METRICS[k]}</span><span class="bar"><i style="width:${(v[k] ?? 0) * 10}%"></i><s style="right:${(v[k] ?? 0) * 10}%"></s><u style="right:${avg * 10}%"></u></span><b class="num">${fmt(v[k])}</b></div>`;
    }).join("")}</div>
    <p class="hint"><i></i>הממוצע של כל המקומות. במחיר, גבוה פירושו נעים לכיס.</p>
    ${v.notes ? `<h3>מהפרוטוקול</h3><p class="note">${esc(v.notes)}</p>` : ""}
    <h3>לא רחוק משם</h3>
    <div class="near">${near.map(([o, m]) => `<button data-name="${esc(o.name)}">${dot(valueOf(o, "score"))}<b class="num">${fmt(valueOf(o, "score"))}</b><span>${esc(o.name)}</span><small>${far(m)}</small></button>`).join("")}</div>`;
  $("#cafe").scrollTop = 0;
}
$("#cafe").addEventListener("click", async e => {
  if(e.target.closest("#back")) return leave();
  const visit = e.target.closest("[data-visit]");
  if(visit){ visitAt = +visit.dataset.visit; return drawCafe(); }
  if(e.target.closest("#share")){
    const c = chosen, data = {title:c.name, text:`${c.name}: ${fmt(valueOf(c, "score"))} בדירוג הרשמי. ${bandOf(valueOf(c, "score")).verdict}.`, url:location.href};
    try{
      if(navigator.share && phone.matches) await navigator.share(data);
      else{ await navigator.clipboard.writeText(`${data.text}\n${data.url}`); toast("הקישור הועתק"); }
    }catch(err){ if(err.name !== "AbortError") toast("לא הצלחנו להעתיק. אפשר להעתיק את הכתובת מהדפדפן"); }
  }
});

/* איפה המקום עומד בין כולם: כל קו דק הוא מקום אחר */
function standing(c, score){
  const x = v => (100 - along(v)) * 3.64;
  return `<svg class="stand" viewBox="-8 0 380 44" role="img" aria-label="הציון ביחס לכל המקומות"><path d="M0 22H364" stroke="#B9C0CC"/>
    ${cafes.filter(o => o !== c).map(o => `<path d="M${x(valueOf(o, "score")).toFixed(1)} 15V29" stroke="#8E99AB" stroke-width="1.200" opacity=".7"/>`).join("")}
    <circle cx="${x(score).toFixed(1)}" cy="22" r="8" fill="${bandOf(score).color}" stroke="#1B2440" stroke-width="2"/>
    ${[5, 6, 7, 8, 9].map(n => `<text x="${x(n)}" y="43">${n}</text>`).join("")}</svg>`;
}

/* ---------- מספרים ---------- */
function drawStats(){
  const all = cafes.flatMap(c => c.visits.map((v, i) => ({c, v, change:c.visits[i + 1] ? Math.round((v.score - c.visits[i + 1].score) * 100) / 100 : null})));
  const best = (list, f) => list.reduce((a, b) => f(b) > f(a) ? b : a);
  const has = k => all.filter(x => x.v[k] != null), back = all.filter(x => x.change != null);
  const records = [
    ["הקפה הכי טוב", best(has("coffee"), x => x.v.coffee), x => fmt(x.v.coffee)],
    ["המאפה הכי טוב", best(has("croissant"), x => x.v.croissant * 100 + x.v.score), x => fmt(x.v.croissant)],
    ["הכי כואב בכיס", best(has("price"), x => -x.v.price), x => fmt(x.v.price)],
    ...(back.length ? [["הקאמבק הגדול", best(back, x => x.change), x => "+" + fmt(x.change)]] : []),
    ["עדיף לא לדבר על זה", best(all, x => -x.v.score), x => fmt(x.v.score)]
  ];
  /* כל מקום הוא נקודה. נקודות באותו ציון נערמות */
  const lo = Math.floor(Math.min(...cafes.map(c => valueOf(c, "score")))), W = 364, R = 5.2, X = s => W - 12 - (s - lo) / (9 - lo) * (W - 24), piles = {};
  const dots = [...cafes].sort((a, b) => valueOf(b, "score") - valueOf(a, "score")).map(c => {
    const s = Math.round(valueOf(c, "score") * 10) / 10, n = piles[s] = (piles[s] || 0) + 1;
    return {c, x:X(s), n};
  }), top = Math.max(...Object.values(piles)), H = top * (R * 2 + 1) + 8;
  const years = {}; all.forEach(x => { const y = x.v.date.slice(0, 4); years[y] = (years[y] || 0) + 1; });
  const most = Math.max(...Object.values(years));
  $("#stats").innerHTML = `
    <dl class="tally"><div><dt>מקומות</dt><dd>${cafes.length}</dd></div><div><dt>ביקורים</dt><dd>${all.length}</dd></div><div><dt>ציון ממוצע</dt><dd>${mean(cafes.map(c => valueOf(c, "score"))).toFixed(1)}</dd></div></dl>
    <h3>שיאים</h3><div class="records">${records.map(([t, x, f]) => `<button data-name="${esc(x.c.name)}"><small>${t}</small><strong>${esc(x.c.name)}</strong><em>${f(x)}</em></button>`).join("")}</div>
    <h3>איפה כולם עומדים</h3>
    <svg class="swarm" viewBox="0 0 ${W} ${H + 24}" role="img" aria-label="פיזור הציונים של כל המקומות">
      ${dots.map(d => `<circle data-name="${esc(d.c.name)}" cx="${d.x.toFixed(1)}" cy="${(H - d.n * (R * 2 + 1) + R).toFixed(1)}" r="${R}" fill="${bandOf(valueOf(d.c, "score")).color}" stroke="${step(valueOf(d.c, "score")) === config.bands.length - 1 ? "#7C8CA3" : "#fff"}"><title>${esc(d.c.name)}, ${fmt(valueOf(d.c, "score"))}</title></circle>`).join("")}
      <path d="M0 ${H + 2}H${W}" stroke="#CDD2DC"/>
      ${Array.from({length:10 - lo}, (_, i) => `<text x="${X(lo + i)}" y="${H + 19}">${lo + i}</text>`).join("")}
    </svg>
    <p class="hint">כל נקודה היא מקום, לפי הביקור האחרון. לחיצה פותחת אותו.</p>
    ${strips()}
    ${worth()}
    ${diary(all)}
    <h3>ביקורים בשנה</h3><div class="years">${Object.keys(years).sort().map(y => `<div><span>${y}</span><i style="width:${years[y] / most * 100}%"></i><b>${years[y]}</b></div>`).join("")}</div>`;
}
/* פיזור כל מדד: כל מקום הוא נקודה, שלוש בשורה */
function strips(){
  const X = v => 352 - (v - 1) / 9 * 340, D = 5.8;
  let y = 0;
  const rows = PARTS.map(k => {
    const seen = {}, list = cafes.filter(c => c.visits[0][k] != null), avg = mean(list.map(c => c.visits[0][k]));
    const dots = [...list].sort((a, b) => a.visits[0][k] - b.visits[0][k]).map(c => { const v = c.visits[0][k], n = seen[v] = (seen[v] ?? -1) + 1; return {c, v, n}; });
    const high = (Math.floor(Math.max(...Object.values(seen)) / 3) + 1) * D, base = y + Math.max(high, 26) + 26;
    y = base + 4;
    return `<text class="t" x="364" y="${base - Math.max(high, 26) - 8}">${METRICS[k]}</text><path d="M4 ${base}H360" stroke="#CDD2DC"/>
      ${dots.map(({c, v, n}) => `<circle data-name="${esc(c.name)}" cx="${(X(v) + ([0, -1, 1][n % 3]) * D).toFixed(1)}" cy="${(base - 4 - Math.floor(n / 3) * D).toFixed(1)}" r="2.600" fill="#1B2440"><title>${esc(c.name)}, ${fmt(v)}</title></circle>`).join("")}
      <path d="M${X(avg).toFixed(1)} ${base - Math.max(high, 26) - 2}V${base + 4}" stroke="#D4AF37" stroke-width="2.500"/><text class="g" x="${X(avg).toFixed(1)}" y="${base - Math.max(high, 26) - 8}">${avg.toFixed(1)}</text>`;
  }).join("");
  return `<h3>במה אנחנו נדיבים</h3><svg class="plot" viewBox="0 0 364 ${(y + 16).toFixed(0)}" role="img" aria-label="פיזור הציונים בכל מדד">${rows}
    ${[1, 4, 7, 10].map(n => `<text x="${X(n)}" y="${(y + 13).toFixed(0)}">${n}</text>`).join("")}</svg>
    <p class="hint">כל נקודה היא מקום. הקו הזהוב הוא הממוצע.</p>`;
}
/* מחיר מול איכות */
function worth(){
  const list = cafes.filter(c => c.visits[0].price != null && c.visits[0].coffee != null && c.visits[0].croissant != null)
    .map(c => ({c, p:c.visits[0].price, q:(c.visits[0].coffee + c.visits[0].croissant) / 2}));
  const lo = Math.floor(Math.min(...list.map(d => d.q))), X = p => 354 - (p - 1) / 9 * 326, Y = q => 214 - (q - lo) / (10 - lo) * 196;
  const mp = mean(list.map(d => d.p)), mq = mean(list.map(d => d.q)), sum = f => list.reduce((n, d) => n + f(d), 0);
  const link = sum(d => (d.p - mp) * (d.q - mq)) / Math.sqrt(sum(d => (d.p - mp) ** 2) * sum(d => (d.q - mq) ** 2));
  const say = link < -.3 ? "כן. מי שמשלם יותר, מקבל יותר." : link < -.1 ? "קצת. לא מספיק כדי להרגיש טוב עם החשבון." : link < .1 ? "לא. אין שום קשר, בדקנו." : "להפך. הזולים אפילו טובים יותר.";
  return `<h3>יקר יותר, טוב יותר?</h3><p class="say">${say}</p><svg class="plot" viewBox="0 0 364 246" role="img" aria-label="מחיר מול איכות הקפה והמאפה">
    <path d="M28 ${Y(mq).toFixed(1)}H354M${X(mp).toFixed(1)} 14V214" stroke="#D4AF37" stroke-dasharray="3 4"/><path d="M28 14V214H354" fill="none" stroke="#CDD2DC"/>
    ${list.map(d => `<circle data-name="${esc(d.c.name)}" cx="${X(d.p).toFixed(1)}" cy="${Y(d.q).toFixed(1)}" r="5.500" fill="${bandOf(valueOf(d.c, "score")).color}" stroke="${edge(step(valueOf(d.c, "score")))}" fill-opacity=".9"><title>${esc(d.c.name)}</title></circle>`).join("")}
    <text class="t" x="354" y="236">יקר</text><text x="191" y="236">מחיר</text><text class="e" x="28" y="236">זול</text>
    <text x="13" y="24">טוב</text><text x="13" y="212">פחות</text></svg>
    <p class="hint">איכות היא הממוצע של הקפה והמאפה. לחיצה על נקודה פותחת את המקום.</p>`;
}
/* יומן: כל ביקור הוא נקודה בחודש שלו */
function diary(all){
  const years = [...new Set(all.map(x => x.v.date.slice(0, 4)))].sort(), months = ["ינו", "פבר", "מרץ", "אפר", "מאי", "יוני", "יולי", "אוג", "ספט", "אוק", "נוב", "דצמ"];
  const X = m => 364 - 46 - m * 27.200, most = y => Math.max(1, ...months.map((_, m) => all.filter(x => x.v.date.startsWith(`${y}-${String(m + 1).padStart(2, "0")}`)).length));
  let y0 = 20;
  const rows = years.map(y => {
    const high = most(y) * 13 + 12, base = y0 + high - 10; y0 += high;
    return `<text class="t" x="364" y="${base + 4}">${y}</text><path d="M4 ${base + 8}H${X(0) + 12}" stroke="#E3E5EA"/>` + months.map((_, m) =>
      all.filter(x => x.v.date.startsWith(`${y}-${String(m + 1).padStart(2, "0")}`)).sort((a, b) => a.v.date.localeCompare(b.v.date)).map((x, n) =>
        `<circle data-name="${esc(x.c.name)}" cx="${X(m).toFixed(1)}" cy="${base - n * 13}" r="5.300" fill="${bandOf(x.v.score).color}" stroke="${edge(step(x.v.score))}"><title>${esc(x.c.name)}, ${day(x.v.date)}</title></circle>`).join("")).join("");
  }).join("");
  return `<h3>היומן</h3><svg class="plot" viewBox="0 0 364 ${y0 + 4}" role="img" aria-label="כל הביקורים לפי חודש">${months.map((m, i) => `<text x="${X(i)}" y="12">${m}</text>`).join("")}${rows}</svg>
    <p class="hint">כל נקודה היא ביקור, בצבע הציון שלו.</p>`;
}
function drawAbout(){
  const a = config.about, tone = ["#1B2440", "#4C6A8F", "#8A6A0B", "#5B6477"];
  $("#about").innerHTML = `
    <img src="assets/about.jpg" alt="המדרגים" width="900" height="675">
    <h2>${esc(a.title)}</h2>${a.paragraphs.map(p => `<p>${esc(p)}</p>`).join("")}<p class="kick">${esc(a.kicker)}</p>
    <h3>איך נקבע הציון</h3><p>כל ביקור מקבל ארבעה ציונים מ-1 עד 10, והציון הסופי הוא ממוצע משוקלל שלהם.</p>
    <div class="weights">${PARTS.map((k, i) => `<span style="flex:${config.weights[k]};background:${tone[i]}">${METRICS[k]}<small>${config.weights[k]}%</small></span>`).join("")}</div>
    <h3>איך קוראים את הצבעים</h3><ul class="bands">${config.bands.map((b, i, all) =>
      `<li><i class="sym s${i}"></i><b>${i === all.length - 1 ? `עד ${all[i - 1].min}` : b.min}</b>${esc(b.verdict)}</li>`).join("")}</ul>
    <p class="hint">הצבע במפה הוא של הביקור האחרון, לא של הממוצע. מקומות משתפרים, מקומות מידרדרים.</p>`;
}

/* ---------- לוח ---------- */
function showPanel(id){
  ["list", "stats", "about", "cafe"].forEach(x => $("#" + x).hidden = x !== id);
  $$(".tabs button").forEach(b => b.setAttribute("aria-selected", String(b.id === "tab-" + (id === "cafe" ? "list" : id))));
  $("#sheet").classList.toggle("has-cafe", id === "cafe");
}
$$(".tabs button").forEach(b => b.addEventListener("click", () => {
  const id = b.id.slice(4);
  if(chosen){ chosen = null; history.replaceState(null, "", location.pathname); drawList(); }
  if(id === "stats") drawStats();
  showPanel(id);
  if(phone.matches && $("#sheet").dataset.at === "peek") snap("half");
}));
$(".tabs").addEventListener("keydown", e => {
  const step = {ArrowLeft:1, ArrowRight:-1}[e.key], tabs = $$(".tabs button");
  if(step){ const next = tabs[(tabs.indexOf(e.target) + step + 3) % 3]; next.focus(); next.click(); }
});

/* בטלפון הלוח נגרר מלמטה ונעצר בשלושה גבהים */
const tall = () => innerHeight - 60;
const stops = () => ({full:0, half:Math.round(tall() - innerHeight * .5), peek:tall() - 132});
function sheetY(){ return 60 + (stops()[$("#sheet").dataset.at] ?? 0); }
function snap(at){
  $("#sheet").dataset.at = at;
  $("#sheet").style.setProperty("--y", stops()[at] + "px");
}
{
  const sheet = $("#sheet"); let from = null, dragged = false;
  const start = e => { if(!phone.matches) return; dragged = false; from = {y:e.clientY, base:stops()[sheet.dataset.at], moved:0}; e.currentTarget.setPointerCapture(e.pointerId); };
  const move = e => {
    if(!from) return;
    from.moved = e.clientY - from.y;
    if(Math.abs(from.moved) < 5) return;
    dragged = true; sheet.classList.add("drag");
    sheet.style.setProperty("--y", Math.min(stops().peek, Math.max(0, from.base + from.moved)) + "px");
  };
  const end = () => {
    if(!from) return;
    sheet.classList.remove("drag");
    const y = from.base + from.moved * 1.4, order = Object.entries(stops());
    if(Math.abs(from.moved) >= 5) snap(order.sort((a, b) => Math.abs(a[1] - y) - Math.abs(b[1] - y))[0][0]);
    from = null;
  };
  for(const el of [$("#grip"), $(".brand")]){
    el.addEventListener("pointerdown", e => { if(!e.target.closest(".crest")) start(e); });
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
  }
  $("#grip").addEventListener("click", () => { if(phone.matches && !dragged) snap({peek:"half", half:"full", full:"peek"}[sheet.dataset.at]); });
  addEventListener("resize", () => snap(sheet.dataset.at));
}

/* ---------- כלים ---------- */
let toastTimer;
function toast(text){
  $("#toast").textContent = text; $("#toast").classList.add("on");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $("#toast").classList.remove("on"), 3200);
}
let meMarker = null, waiting = [];
function gotMe(p){
  me = {lat:p.coords.latitude, lng:p.coords.longitude};
  if(map){
    if(!meMarker){ const el = document.createElement("div"); el.className = "me"; meMarker = new maplibregl.Marker({element:el}).setLngLat([me.lng, me.lat]).addTo(map); }
    meMarker.setLngLat([me.lng, me.lat]);
  }
  waiting.splice(0).forEach(f => f());
}
function findMe(then){
  if(me) return then();
  if(!navigator.geolocation) return toast("הדפדפן לא מאפשר לאתר מיקום");
  waiting.push(then);
  navigator.geolocation.getCurrentPosition(gotMe, e => { waiting = []; toast(e.code === 1 ? "אין הרשאה למיקום. אפשר לאשר אותה בהגדרות הדפדפן" : "לא הצלחנו לאתר את המיקום"); }, {enableHighAccuracy:true, timeout:10000});
}
navigator.geolocation?.watchPosition(gotMe, () => {}, {enableHighAccuracy:true, maximumAge:10000});
$("#locate").addEventListener("click", () => findMe(() => {
  if(!map) return;
  if(me.lat < 31.6 || me.lat > 31.96 || me.lng < 34.87 || me.lng > 35.56) return toast("אתם רחוקים מירושלים. יש על זה קנס");
  glide({center:[me.lng, me.lat], zoom:16, padding:phone.matches ? {top:90, bottom:innerHeight - sheetY(), left:0, right:0} : {top:0, bottom:0, left:0, right:0}});
}));
$("#zoomIn").addEventListener("click", () => map?.zoomIn());
$("#zoomOut").addEventListener("click", () => map?.zoomOut());
$("#home").addEventListener("click", () => {
  if(!map) return;
  map.setPadding({top:0, bottom:0, left:0, right:0});
  map.fitBounds(cityBox(), {padding:room(), duration:calm.matches ? 0 : 1100});
});
$("#crest").addEventListener("click", () => $("#logo").showModal());
$("#logo").addEventListener("click", () => $("#logo").close());
document.addEventListener("keydown", e => { if(e.key === "Escape" && chosen && !$("#logo").open) leave(); });

/* ---------- התחלה ---------- */
function drawAll(){ drawControls(); drawList(); }
await document.fonts?.load("600 13px Plex").catch(() => {});
snap("half"); drawPins(); drawAll(); drawAbout();
const wanted = new URLSearchParams(location.search).get("cafe");
if(byName(wanted)) choose(byName(wanted), true);

const tidy = list => JSON.stringify(list.map(c => [c.name, c.address, c.visits.map(v => ({...v, notes:v.notes.replace(/\s+/g, " ")}))]).sort((a, b) => a[0] < b[0] ? -1 : 1));
const live = await loadCafes();
if(live && tidy(live) !== tidy(savedCafes)){
  const open = chosen?.name;
  cafes = live; chosen = byName(open) || null;
  drawPins(); drawAll();
  if(chosen) drawCafe(); else if(open) leave();
  if(!$("#stats").hidden) drawStats();
}
if(!chosen && byName(wanted)) choose(byName(wanted), true);
document.documentElement.dataset.ready = live ? "sheet" : "saved";
})();
