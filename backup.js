/* ୨ৎ ˖᯽ ݁˖ જ ˚ ༘♡ ⋆｡˚ ੈ✩‧₊˚⋆˚❀ ༉ ‧₊˚.୨ৎ ˖᯽ ݁˖ જ ˚ ༘♡ ⋆｡˚ ੈ✩‧₊˚⋆˚❀ ༉ ‧₊˚.
   BACKUP (TEMPORARY) — copy one garden into a file and load it back, for moving the site to a new address
   ୨ৎ ˖᯽ ݁˖ જ ˚ ༘♡ ⋆｡˚ ੈ✩‧₊˚⋆˚❀ ༉ ‧₊˚.୨ৎ ˖᯽ ݁˖ જ ˚ ༘♡ ⋆｡˚ ੈ✩‧₊˚⋆˚❀ ༉ ‧₊˚.*/

// the panel only shows when the URL ends in #backup. a #hash doesn't change
// which room a garden is in (an extra ?query would).
// saves plants, seeds and season settings. audio isn't copied — the file keeps
// the links to it. tag presses and index card positions aren't saved.
// to remove once the move is done: delete this file, plus its import,
// setupBackup() call and reloadFromChannels() in water.js

const FORMAT = "sound-garden-backup";
const PATTERN_IDS = ["lattice", "array", "furrow"];

// plain data, not the synced store's proxy objects
const plain = value => JSON.parse(JSON.stringify(value ?? {}));
// same data with keys in a fixed order, so two copies can be compared
const sorted = value => Array.isArray(value) ? value.map(sorted)
  : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map(k => [k, sorted(value[k])]))
  : value;
const same = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

const isObject = v => !!v && typeof v === "object" && !Array.isArray(v);
const isHex = v => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

// throws unless this is a backup the garden can actually draw
function parseBackup(text){
  let data;
  try { data = JSON.parse(text); } catch { throw new Error("that file isn't readable"); }
  const m = data?.meta;
  const ok = data?.format === FORMAT && data.version === 1
    && isObject(m) && Array.isArray(m.tags) && PATTERN_IDS.includes(m.pattern) && Number.isFinite(m.scale)
    && Array.isArray(m.colors?.background) && m.colors.background.length === 2 && m.colors.background.every(isHex)
    && isHex(m.colors.seed) && isHex(m.colors.text)
    && isObject(data.plants) && Object.values(data.plants).every(isObject)
    && isObject(data.seeds) && Object.values(data.seeds).every(isObject);
  if(!ok) throw new Error("that isn't a sound garden backup");
  return data;
}

function count(n, word){ return `${n} ${word}${n === 1 ? "" : "s"}`; }

function describe({ meta, plants, seeds }){
  const tags = meta.tags.length ? `tags: ${meta.tags.join(", ")}` : "no tags";
  return `${count(Object.keys(plants).length, "plant")}, ${count(Object.keys(seeds).length, "seed")}, ${tags}`;
}

// a failed upload leaves a blob: link that only ever worked in that one tab
function temporaryLinkNote({ plants, seeds }){
  const n = [...Object.values(plants), ...Object.values(seeds)]
    .filter(item => String(item.audioRef || "").startsWith("blob:")).length;
  return n ? ` ⚠ ${count(n, "sound")} only had a temporary link and won't play from this backup.` : "";
}

// makes the channel hold exactly these entries
function replaceAll(channel, entries){
  channel.setData(draft => {
    for(const key of Object.keys(draft)) if(!Object.hasOwn(entries, key)) delete draft[key];
    for(const [key, value] of Object.entries(entries)) draft[key] = plain(value);
  });
}

// call once the room has synced, so a backup can't catch a half-loaded garden
export function setupBackup({ gardenId, channels, onRestored }){
  const panel = document.createElement("div");
  panel.id = "backupPanel";
  panel.style.cssText = "position:fixed; left:50%; bottom:4rem; transform:translateX(-50%); z-index:1000; width:min(380px, calc(100vw - 2rem)); background:var(--paper); color:var(--ink); border:2px solid #000;";
  panel.innerHTML = `
    <div class="titlebar"><span class="closebox"></span></div>
    <div class="cardbody">
      <label class="cardtitle" data-part="title"></label>
      <p class="sub" data-part="here" style="margin-bottom:.6rem;"></p>
      <p class="sub" data-part="status" style="margin-bottom:0; color:var(--ink);" aria-live="polite"></p>
      <div class="actions" data-part="main">
        <button type="button" class="ghost" data-part="choose">restore from file…</button>
        <button type="button" class="primary" data-part="save">back up</button>
      </div>
      <div class="actions" data-part="confirm" hidden>
        <button type="button" class="ghost" data-part="cancel">cancel</button>
        <button type="button" class="primary" data-part="restore">restore</button>
      </div>
      <input type="file" data-part="file" accept=".json,application/json" hidden>
    </div>`;
  document.body.appendChild(panel);
  const part = name => panel.querySelector(`[data-part="${name}"]`);

  const current = () => ({
    meta: plain(channels.meta.getData()),
    plants: plain(channels.plants.getData()),
    seeds: plain(channels.seeds.getData()),
  });
  const matches = backup => {
    const now = current();
    return same(now.meta, backup.meta) && same(now.plants, backup.plants) && same(now.seeds, backup.seeds);
  };

  let pending = null;   // a chosen file waiting for "restore"

  function showHere(){
    part("title").textContent = `backup — garden ${gardenId}`;
    part("here").textContent = `here now: ${describe(current())}`;
  }
  // .actions sets display, which would beat the hidden attribute
  function showButtons(name){
    part("main").style.display = name === "main" ? "" : "none";
    part("confirm").style.display = name === "confirm" ? "" : "none";
    part("confirm").hidden = name !== "confirm";
  }
  function reset(message = ""){
    pending = null;
    part("file").value = "";
    part("status").textContent = message;
    showButtons("main");
  }

  part("save").addEventListener("click", () => {
    const backup = {
      format: FORMAT, version: 1, gardenId,
      savedFrom: location.origin + location.pathname + location.search,
      savedAt: new Date().toISOString(),
      ...current(),
    };
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }));
    link.download = `sound-garden-${gardenId}-${backup.savedAt.slice(0, 19).replace(/[:T]/g, "-")}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
    reset(`saved ${link.download} — ${describe(backup)}.${temporaryLinkNote(backup)}`);
  });

  part("choose").addEventListener("click", () => { part("file").value = ""; part("file").click(); });

  part("file").addEventListener("change", async () => {
    const file = part("file").files[0];
    if(!file) return;
    let backup;
    try { backup = parseBackup(await file.text()); }
    catch(err) { reset(err.message); return; }

    // also how you check a garden against its backup after the move
    if(matches(backup)){ reset(`✓ this garden matches that file (${describe(backup)}).${temporaryLinkNote(backup)}`); return; }

    pending = backup;
    const wrongGarden = backup.gardenId !== gardenId
      ? `⚠ this file is from garden ${backup.gardenId}, but you're in garden ${gardenId}. ` : "";
    part("status").textContent = `${wrongGarden}the file has ${describe(backup)}.${temporaryLinkNote(backup)} restoring replaces everything here now, for everyone.`;
    showButtons("confirm");
  });

  part("cancel").addEventListener("click", () => reset());

  part("restore").addEventListener("click", () => {
    if(!pending) return;
    const backup = pending;
    replaceAll(channels.plants, backup.plants);
    replaceAll(channels.seeds, backup.seeds);
    channels.meta.setData(draft => Object.assign(draft, plain(backup.meta)));
    onRestored();
    showHere();
    reset(matches(backup)
      ? "✓ restored. reload, then choose the same file again to check it stuck."
      : "⚠ restored, but this garden doesn't match the file. keep the file and don't edit yet.");
  });

  for(const channel of Object.values(channels)) channel.onUpdate(() => { if(!panel.hidden) showHere(); });

  function toggle(){
    panel.hidden = location.hash !== "#backup";
    if(!panel.hidden){ showHere(); reset(); }
  }
  window.addEventListener("hashchange", toggle);
  toggle();
}
