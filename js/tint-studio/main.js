// Tint Studio controller: vehicle cards, per-window shades (tap a window on the car or use
// the list), windshield strip / full windshield, SUV extra windows, film choice, live
// configuration summary, booking hand-off, and the lazily loaded 3D viewer. Everything here
// works without WebGL — the 3D car is an enhancement layered on top (viewer.js is only
// imported when the studio nears the screen).
import { VEHICLES, DEFAULT_VEHICLE_ID, vehicleById } from './vehicles/index.js';
import { ZONES, PACKAGES, DEFAULT_ZONES, EXTRAS, SHADES, DEFAULT_VLT, WINDSHIELD_MODES, zoneById, shadeByVlt } from './zones.js';
import { quote, formatPrice, pricingFor } from './pricing.js';

const $ = (id) => document.getElementById(id);
const els = {
  section: $('tint-studio'),
  stage: $('studioStage'),
  poster: $('studioPoster'),
  photo: $('studioPhoto'),
  loading: $('studioLoading'),
  loadingText: $('studioLoadingText'),
  progress: $('studioProgressBar'),
  note: $('studioNote'),
  hint: $('studioHint'),
  credit: $('studioCredit'),
  fullscreen: $('studioFullscreen'),
  intro: $('studioIntro'),
  skip: $('studioSkip'),
  vehicles: $('studioVehicles'),
  packages: $('studioPackages'),
  zoneMap: $('zoneMap'),
  count: $('studioCount'),
  suvWindows: $('suvWindows'),
  suvExtraPrice: $('suvExtraPrice'),
  ceramic: $('ceramicUpgradeToggle'),
  carbon: $('filmCarbon'),
  ceramicAmount: $('ceramicUpgradeAmount'),
  summary: $('configSummary'),
  pin: $('zonePin'),
  dock: $('tintDock'),
  dockOpen: $('tintDockOpen'),
  dockValue: $('tintDockValue'),
  dockSwatch: $('tintDockSwatch'),
  sheet: $('tintSheet'),
  sheetKicker: $('tintSheetKicker'),
  sheetTitle: $('tintSheetTitle'),
  sheetValue: $('tintSheetValue'),
  sheetClose: $('tintSheetClose'),
  sheetModes: $('tintSheetModes'),
  range: $('tintRange'),
  stops: $('tintStops'),
  sheetDesc: $('tintSheetDesc'),
  applyAll: $('tintApplyAll'),
  applyAllText: $('tintApplyAllText'),
  upsell: $('ceramicUpsell'),
  upsellAmount: $('ceramicUpsellAmount'),
  wsStep: $('studioStripStep'),
  wsModes: $('wsModes'),
  wsStripPrice: $('wsStripPrice'),
  wsFullPrice: $('wsFullPrice'),
  wsShades: $('stripShades'),
  resultLabel: $('pricingResultLabel'),
  resultPrice: $('pricingResultPrice'),
  resultNote: $('pricingResultNote'),
  nudge: $('studioNudge'),
  book: $('pricingContinueBtn'),
  bar: $('studioBar'),
  barPrice: $('studioBarPrice'),
  barDetail: $('studioBarDetail'),
  barBook: $('studioBarBook'),
  customQuote: $('studioCustomQuote'),
  view3d: $('studio3dBtn'),
  law: $('studioLaw'),
};
const debug = new URLSearchParams(location.search).has('studio-debug');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const initialVlt = window.dnaShade || Number(document.getElementById('shadeSlider')?.value) || DEFAULT_VLT;
const state = {
  // ?studio-vehicle=<id> previews any registered vehicle, including hidden ones (dev only).
  vehicle: vehicleById(new URLSearchParams(location.search).get('studio-vehicle') || DEFAULT_VEHICLE_ID),
  // Every tinted window and its own shade (VLT %). A window that isn't here stays factory
  // glass. Shades can be mixed freely — price depends only on how many windows are tinted.
  tints: new Map(DEFAULT_ZONES.map((id) => [id, initialVlt])),
  windshield: { mode: 'none', vlt: 20 },   // 'none' | 'strip' | 'full'
  extraWindows: false,    // SUV: has extra windows behind the rear doors (quarter / third row)
  vlt: initialVlt,        // the "every window" shade from the slider; new windows start here
  compare: false,
  open: null,             // tint menu: null (closed), 'all' (every window) or the window being edited
};

// ---------- What the current vehicle offers ----------
const hasExtras = (v = state.vehicle) => !!(v.glass?.quarterDriver || v.glass?.quarterPassenger);
const windshieldModes = (v = state.vehicle) => WINDSHIELD_MODES.filter((m) => (m.id === 'strip' ? v.windshield?.strip : m.id === 'full' ? v.windshield?.full : false));
const activeZones = () => ZONES.filter((z) => !z.extra || (hasExtras() && state.extraWindows && state.vehicle.glass?.[z.id]));
const isActive = (id) => activeZones().some((z) => z.id === id);
const tintedIds = () => activeZones().filter((z) => state.tints.has(z.id)).map((z) => z.id);
const counts = () => {
  const ids = tintedIds();
  return { base: ids.filter((id) => !zoneById(id).extra).length, extra: ids.filter((id) => zoneById(id).extra).length };
};
function zoneMapForViewer() {
  const map = Object.fromEntries(tintedIds().map((id) => [id, state.tints.get(id)]));
  const { mode, vlt } = state.windshield;
  if (mode === 'strip') map.windshieldStrip = vlt;
  if (mode === 'full') { map.windshieldStrip = vlt; map.windshield = vlt; }
  return map;
}
const shadeName = (vlt) => shadeByVlt(vlt)?.name || '';
const zoneLabel = (id) => (id === 'windshield' ? EXTRAS.windshield.label : zoneById(id)?.label || id);
const viewOf = (id) => (id === 'windshield' ? EXTRAS.windshield.view : zoneById(id)?.view || 'hero');
const wsModeLabel = (mode) => WINDSHIELD_MODES.find((m) => m.id === mode)?.label || 'No tint';
let viewer = null;          // set once the 3D engine is up
let viewerFailed = false;

// ---------- Vehicle cards ----------
function renderVehicles() {
  els.vehicles.innerHTML = '';
  for (const v of VEHICLES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'vehicle-card';
    b.setAttribute('role', 'radio');
    b.dataset.vehicle = v.id;
    const bodyLabel = v.bodyType === 'suv_truck' ? 'SUV' : 'Sedan / Coupe';
    const tag = v.modelUrl ? (v.badge || '3D') : 'Photo';
    b.innerHTML = `
      <span class="vehicle-card-img">${v.thumb ? `<img src="${v.thumb}" alt="" loading="lazy" width="360" height="270">` : ''}
        <span class="vehicle-card-tag${v.modelUrl ? ' is-3d' : ''}">${tag}</span></span>
      <span class="vehicle-card-text"><strong>${vehicleName(v)}</strong>
        <em>${bodyLabel}</em></span>`;
    b.addEventListener('click', () => selectVehicle(v.id));
    els.vehicles.appendChild(b);
  }
  syncVehicleCards();
}
function syncVehicleCards() {
  els.vehicles.querySelectorAll('.vehicle-card').forEach((b) => {
    const on = b.dataset.vehicle === state.vehicle.id;
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on ? 0 : -1;
  });
}
els.vehicles.addEventListener('keydown', (e) => {
  const cards = [...els.vehicles.querySelectorAll('.vehicle-card')];
  const i = cards.indexOf(document.activeElement);
  const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
  if (i < 0 || !d) return;
  e.preventDefault();
  const next = cards[(i + d + cards.length) % cards.length];
  next.focus();
  next.click();
});

// ---------- Per-window list: each window is Off or one of the shades we offer ----------
const chipHtml = (vlt, on) => `<button type="button" role="radio" class="shade-chip${vlt ? '' : ' shade-chip--off'}" data-vlt="${vlt}" aria-checked="${on}"
  aria-label="${vlt ? `${vlt}% VLT${shadeName(vlt) ? `, ${shadeName(vlt)}` : ''}` : 'No tint'}"><span class="shade-chip-glass" style="--vlt:${vlt || 100}" aria-hidden="true"></span><span>${vlt ? `${vlt}%` : 'Off'}</span></button>`;

function renderZones() {
  els.zoneMap.innerHTML = '';
  for (const z of ZONES) {
    const row = document.createElement('div');
    row.className = `zone-row${z.extra ? ' zone-row--extra' : ''}`;
    row.dataset.zone = z.id;
    row.innerHTML = `
      <button type="button" class="zone-row-toggle" role="switch" aria-checked="false">
        <span class="zone-row-check" aria-hidden="true"></span>
        <span class="zone-row-name">${z.label}${z.extra ? ' <em class="extra-price zone-extra-price"></em>' : ''}</span>
      </button>
      <button type="button" class="zone-row-shade" aria-label="Change the ${z.label.toLowerCase()} shade">
        <span class="tint-swatch" aria-hidden="true"></span><span class="zone-row-value"></span>
      </button>`;
    row.querySelector('.zone-row-toggle').addEventListener('click', () => {
      setZoneTint(z.id, state.tints.has(z.id) && isActive(z.id) ? 0 : state.vlt, { from: 'list' });
    });
    row.querySelector('.zone-row-shade').addEventListener('click', () => {
      if (!state.tints.has(z.id) || !isActive(z.id)) setZoneTint(z.id, state.vlt, { from: 'auto' });
      showZone(z.id, { scroll: true });
    });
    els.zoneMap.appendChild(row);
  }
  for (const p of PACKAGES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'studio-package';
    b.dataset.package = p.id;
    b.textContent = p.label;
    b.setAttribute('aria-pressed', 'false');
    b.addEventListener('click', () => setZones(p.zones, { pulse: true }));
    els.packages.appendChild(b);
  }
  els.wsShades.innerHTML = SHADES.map((x) => chipHtml(x.vlt, false)).join('');
  els.wsShades.querySelectorAll('.shade-chip').forEach((c) => c.addEventListener('click', () => setWindshield(null, Number(c.dataset.vlt), { from: 'list' })));
  els.wsModes.querySelectorAll('.ws-mode').forEach((b) => b.addEventListener('click', () => setWindshield(b.dataset.mode, null, { from: 'list' })));
  els.suvWindows.querySelectorAll('.suv-opt').forEach((b) => b.addEventListener('click', () => setExtraWindows(b.dataset.extra === '1', { from: 'list' })));
}

/** Tint one window (vlt 0 = no tint). The single entry point for list, popover and car. */
function setZoneTint(id, vlt, { from = 'list' } = {}) {
  if (id === 'windshield') { setWindshield(vlt ? null : 'none', vlt || null, { from }); return; }
  if (zoneById(id)?.extra && vlt && !state.extraWindows) setExtraWindows(true, { from: 'auto' });
  if (vlt) state.tints.set(id, vlt);
  else state.tints.delete(id);
  syncViewer();
  if (vlt) viewer?.pulse([id]);
  if (from === 'list' && viewer && !reducedMotion && state.open !== id) viewer.view(viewOf(id), 800);
  update();
  flashRow(id);
}

/** Windshield: mode 'none' | 'strip' | 'full' (null = keep), shade (null = keep). */
function setWindshield(mode, vlt, { from = 'list' } = {}) {
  const ws = state.windshield;
  const offered = windshieldModes().map((m) => m.id);
  if (vlt) ws.vlt = vlt;
  if (mode) ws.mode = mode === 'none' || offered.includes(mode) ? mode : ws.mode;
  else if (vlt && ws.mode === 'none') ws.mode = offered[0] || 'none';   // picking a shade turns it on
  syncViewer();
  if (ws.mode !== 'none') viewer?.pulse(['windshield']);
  if (from === 'list' && viewer && !reducedMotion && state.open !== 'windshield' && ws.mode !== 'none') viewer.view('front', 800);
  update();
  syncPicker();
  flashRow('windshield');
}

/** SUV: does it have the extra windows behind the rear doors? */
function setExtraWindows(on, { from = 'list' } = {}) {
  state.extraWindows = !!on;
  if (on) {
    // new extra windows take the shade most of the car already has
    for (const z of ZONES.filter((x) => x.extra && state.vehicle.glass?.[x.id])) if (!state.tints.has(z.id) && from !== 'auto') state.tints.set(z.id, state.vlt);
  } else for (const z of ZONES.filter((x) => x.extra)) state.tints.delete(z.id);
  syncViewer();
  if (on && viewer) {
    viewer.pulse(ZONES.filter((x) => x.extra).map((x) => x.id));
    if (from === 'list' && !reducedMotion && !state.open) viewer.view('driver', 900);
  }
  update();
}

/** Replace the tinted set (packages): keeps each window's shade, new ones get the slider shade. */
function setZones(ids, { pulse = false } = {}) {
  const next = new Map();
  for (const id of ids) if (zoneById(id) && isActive(id)) next.set(id, state.tints.get(id) ?? state.vlt);
  // keep the shades of extra windows that are switched off, in case they come back
  state.tints = next;
  syncViewer();
  if (pulse && viewer) viewer.pulse(pulse === true ? tintedIds() : pulse);
  update();
}

const syncViewer = () => viewer?.setZoneTints(zoneMapForViewer());

function flashRow(id) {
  const row = id === 'windshield' ? els.wsStep : els.zoneMap.querySelector(`[data-zone="${id}"]`);
  if (!row || reducedMotion) return;
  row.classList.remove('is-flash');
  void row.offsetWidth;
  row.classList.add('is-flash');
}

// Name in the list → swing the camera to that window and open its picker.
async function showZone(id, { scroll = false } = {}) {
  if (scroll) {
    const r = els.stage.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight) els.stage.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'center' });
  }
  openPicker(id);
  if (viewer && !reducedMotion && id !== 'all') viewer.view(viewOf(id), 800);
}

// ---------- Slide-up tint menu ----------
// id 'all' = every tinted window at once; otherwise one window (or the windshield).
const pickerStops = (id) => (id === 'all' || id === 'windshield' ? SHADES.map((x) => x.vlt) : [...SHADES.map((x) => x.vlt), 0]);   // dark → light, factory glass last
function canPick(id) {
  if (id === 'all') return true;
  if (id === 'windshield') return windshieldModes().length > 0;
  if (!isActive(id) && !(zoneById(id)?.extra && hasExtras())) return false;
  return !viewer || viewer.availableZones().includes(id);
}
function openPicker(id) {
  if (!canPick(id)) return;
  const isWs = id === 'windshield';
  const extra = zoneById(id)?.extra;
  const was = state.open;
  state.open = id;
  viewer?.focusZone(id === 'all' ? null : id);
  const p = pricing();
  els.sheetTitle.textContent = id === 'all' ? 'Every tinted window' : zoneLabel(id);
  els.sheetKicker.textContent = id === 'all' ? 'Window tint' : isWs ? 'Windshield' : extra ? `Extra window · +${formatPrice(p.extraWindow)}` : 'This window only';
  const modes = isWs ? windshieldModes() : [];
  els.sheetModes.hidden = !modes.length;
  els.sheetModes.innerHTML = modes.map((m) => `<button type="button" role="radio" class="pop-mode" data-mode="${m.id}" aria-checked="false"><strong>${m.label}</strong><small>+${formatPrice(m.id === 'full' ? p.windshieldFull : p.windshieldStrip)}</small></button>`).join('');
  els.sheetModes.querySelectorAll('.pop-mode').forEach((b) => b.addEventListener('click', () => setWindshield(b.dataset.mode, null, { from: 'picker' })));
  const stops = pickerStops(id);
  els.range.max = String(stops.length - 1);
  els.range.setAttribute('aria-label', `${els.sheetTitle.textContent} shade`);
  els.stops.innerHTML = stops.map((v, i) => `<button type="button" class="mini-stop" data-i="${i}" tabindex="-1" style="left:${(i / (stops.length - 1)) * 100}%"><span class="tint-swatch" style="--vlt:${v || 100}"${v ? '' : ' data-off'} aria-hidden="true"></span><b>${v ? `${v}%` : 'Off'}</b></button>`).join('');
  els.stops.querySelectorAll('.mini-stop').forEach((b) => b.addEventListener('click', () => pickStop(Number(b.dataset.i))));
  els.applyAll.hidden = id === 'all' || isWs;
  els.sheet.hidden = false;
  els.sheet.classList.toggle('is-windshield', isWs);
  els.dockOpen.setAttribute('aria-expanded', 'true');
  els.stage.classList.add('has-sheet');
  if (!was && !reducedMotion) { els.sheet.classList.remove('is-in'); void els.sheet.offsetWidth; els.sheet.classList.add('is-in'); }
  els.pin.hidden = id === 'all' || !viewer;
  syncPicker();
  placePicker();
  viewer?.setFrameInset(els.sheet.offsetHeight + 12);
  els.hint.classList.add('is-hidden');
}
function closePicker() {
  if (!state.open) return;
  state.open = null;
  viewer?.focusZone(null);
  els.sheet.hidden = true;
  els.pin.hidden = true;
  els.stage.classList.remove('has-sheet');
  els.dockOpen.setAttribute('aria-expanded', 'false');
  viewer?.setFrameInset(0);
}
function currentVlt(id) {
  if (id === 'all') return uniformVlt() ?? state.vlt;
  if (id === 'windshield') return state.windshield.mode === 'none' ? 0 : state.windshield.vlt;
  return isActive(id) ? state.tints.get(id) || 0 : 0;
}
/** The mini slider / a stop label picked a shade. `live` = still dragging. */
function pickStop(i, { live = false } = {}) {
  const id = state.open;
  if (!id) return;
  const vlt = pickerStops(id)[i];
  if (id === 'all') applyToAll(vlt, { committed: !live });
  else if (id === 'windshield') setWindshield(null, vlt, { from: 'picker' });
  else if (vlt !== currentVlt(id)) setZoneTint(id, vlt, { from: 'picker' });
  syncPicker();
}
els.range.addEventListener('input', () => pickStop(Number(els.range.value), { live: true }));
els.range.addEventListener('change', () => pickStop(Number(els.range.value)));
function syncPicker() {
  const id = state.open;
  if (!id) return;
  const vlt = currentVlt(id);
  const stops = pickerStops(id);
  const i = Math.max(0, stops.indexOf(vlt));
  els.range.value = String(i);
  els.range.style.setProperty('--pos', `${(i / (stops.length - 1)) * 100}%`);
  els.range.setAttribute('aria-valuetext', vlt ? `${vlt}% VLT` : 'No tint');
  els.stops.querySelectorAll('.mini-stop').forEach((b) => b.classList.toggle('is-on', Number(b.dataset.i) === i));
  els.sheetValue.textContent = id === 'all' && uniformVlt() == null && tintedIds().length ? 'Mix' : vlt ? `${vlt}%` : 'Off';
  els.sheetValue.classList.toggle('is-off', !vlt);
  els.sheetDesc.textContent = vlt ? (shadeByVlt(vlt)?.desc || '') : 'Factory glass, no film on this window';
  els.sheetModes.querySelectorAll('.pop-mode').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.mode === state.windshield.mode)));
  els.applyAll.disabled = !vlt;
  const narrow = els.stage.clientWidth < 480;
  els.applyAllText.textContent = vlt ? (narrow ? `${vlt}% on every window` : `Apply ${vlt}% to every window`) : 'Apply to every window';
  if (viewer) viewer.setFrameInset(els.sheet.offsetHeight + 12);
}
/** Pin on the window being edited (follows the car as it turns). */
function placePicker() {
  const id = state.open;
  if (!id || id === 'all' || !viewer) return;
  const p = viewer.projectZone(id);
  if (!p) return;
  els.pin.style.transform = `translate(${p.x}px, ${p.y}px)`;
  els.pin.classList.toggle('is-behind', !p.facing || !p.onScreen);
}
els.sheetClose.addEventListener('click', closePicker);
els.dockOpen.addEventListener('click', () => (state.open ? closePicker() : openPicker('all')));
els.applyAll.addEventListener('click', () => {
  const vlt = currentVlt(state.open);
  if (!vlt) return;
  // every window on the car gets this shade (windows that were off are switched on too)
  setZones(activeZones().map((z) => z.id));
  applyToAll(vlt);
  closePicker();
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.open) closePicker(); });

/** The slider / "every window" shade: every tinted window takes it (the windshield keeps its own). */
function applyToAll(vlt, { committed = true } = {}) {
  state.vlt = vlt;
  for (const id of state.tints.keys()) state.tints.set(id, vlt);
  syncViewer();
  if (committed) {
    viewer?.pulse(tintedIds());
    window.dnaSetShade?.(vlt); // keep the slider in step when the change came from the picker
  }
  update();
  syncPicker();
}

// ---------- Price + summary ----------
let priceFrame = null;
let shownPrice = null;
function animatePrice(target) {
  cancelAnimationFrame(priceFrame);
  const el = els.resultPrice;
  const start = shownPrice ?? target;
  shownPrice = target;
  el.classList.remove('pricing-price-bump');
  void el.offsetWidth;
  el.classList.add('pricing-price-bump');
  if (reducedMotion || start === target) { el.textContent = formatPrice(target); return; }
  const t0 = performance.now();
  const step = (now) => {
    const t = Math.min(1, (now - t0) / 380);
    el.textContent = formatPrice(start + (target - start) * (1 - (1 - t) ** 3));
    if (t < 1) priceFrame = requestAnimationFrame(step);
  };
  priceFrame = requestAnimationFrame(step);
}

const windowWord = (n) => `${n} window${n === 1 ? '' : 's'}`;
const pricing = () => pricingFor(state.vehicle);
function currentQuote() {
  const { base, extra } = counts();
  return quote(pricing(), { base, baseTotal: activeZones().filter((z) => !z.extra).length, extra, ceramic: els.ceramic.checked, windshield: state.windshield.mode });
}
const wsText = (q) => (q.windshield === 'full' ? 'full windshield' : q.windshield === 'strip' ? 'windshield strip' : '');
const selectionText = (q) => [q.windowCount ? (q.isAll && q.extra === activeZones().filter((z) => z.extra).length ? `all ${q.windowCount} windows` : windowWord(q.windowCount)) : '', wsText(q)].filter(Boolean).join(' + ');
function vehicleName(v) { return v.make === 'DNA Studio' ? v.model : `${v.make} ${v.model}`; }
const uniformVlt = () => { const s = new Set(tintedIds().map((id) => state.tints.get(id))); return s.size === 1 ? [...s][0] : null; };
const shadeText = () => (tintedIds().length ? (uniformVlt() != null ? `${uniformVlt()}%` : 'mixed shades') : '');

function summaryRows(q) {
  const film = q.ceramic ? 'Ceramic' : 'Carbon';
  const total = activeZones().length;
  let windowsSub = '';
  if (q.windowCount) {
    const baseTxt = q.isAll ? `All ${q.base} ${formatPrice(q.baseCost)}` : `${q.base} × ${formatPrice(q.perWindow)}`;
    windowsSub = q.extra ? `${baseTxt} + ${q.extra} extra × ${formatPrice(q.extraWindowPrice)}` : q.isAll ? `All-windows price ${formatPrice(q.carbon)}` : `${baseTxt} = ${formatPrice(q.carbon)}`;
  }
  const rows = [
    ['Vehicle', `${vehicleName(state.vehicle)}`, q.categoryLabel],
    ['Windows', q.windowCount ? `${q.windowCount} of ${total}` : 'None yet', windowsSub],
  ];
  const list = activeZones().filter((z) => state.tints.has(z.id)).map((z) => `<li><span>${z.label}</span><b>${state.tints.get(z.id)}%</b></li>`);
  if (q.windshield !== 'none') list.push(`<li><span>${q.windshield === 'full' ? 'Full windshield' : 'Windshield strip'}</span><b>${state.windshield.vlt}%</b></li>`);
  return { rows, list, film };
}

let lastSummaryKey = '';
function renderSummary(q) {
  const { rows, list, film } = summaryRows(q);
  const key = JSON.stringify([rows, list, film, q.total, q.upgrade, q.windshield]);
  if (key === lastSummaryKey) return;
  lastSummaryKey = key;
  const depth = state.vehicle.windshield?.strip?.depth;
  const html = [
    ...rows.map(([k, v, sub]) => `<div class="cs-row"><dt>${k}</dt><dd>${v}${sub ? `<small>${sub}</small>` : ''}</dd></div>`),
    list.length ? `<div class="cs-row cs-row--list"><dt>Tint by window</dt><dd><ul class="cs-shades">${list.join('')}</ul></dd></div>` : '',
    q.windshield !== 'none' ? `<div class="cs-row cs-row--pop"><dt>Windshield</dt><dd>+${formatPrice(q.windshieldCost)}<small>${q.windshield === 'full' ? 'Full windshield' : `Top ${depth ? `${Math.round(depth / 0.0254)}-inch ` : ''}strip`}</small></dd></div>` : '',
    `<div class="cs-row"><dt>Film</dt><dd>${film}<small>${q.ceramic ? 'Every tinted window' : 'Included · every tinted window'}</small></dd></div>`,
    q.ceramic ? `<div class="cs-row cs-row--upgrade"><dt>Ceramic upgrade</dt><dd>+${formatPrice(q.ceramicPrice)}<small>Flat, whole vehicle</small></dd></div>` : '',
  ].join('');
  els.summary.innerHTML = html;
}

function update() {
  const q = currentQuote();
  const n = q.windowCount;
  const film = q.ceramic ? 'Ceramic' : 'Carbon';
  const zonesNow = activeZones();

  // SUV extra windows question
  const extrasHere = hasExtras();
  els.suvWindows.hidden = !extrasHere;
  els.suvExtraPrice.textContent = `+${formatPrice(q.extraWindowPrice)} each`;
  els.suvWindows.querySelectorAll('.suv-opt').forEach((b) => b.setAttribute('aria-checked', String((b.dataset.extra === '1') === state.extraWindows)));

  // Per-window rows + packages.
  els.zoneMap.querySelectorAll('.zone-row').forEach((row) => {
    const id = row.dataset.zone;
    const shown = zonesNow.some((z) => z.id === id);
    if (row.hidden === shown) { row.hidden = !shown; if (shown && !reducedMotion) { row.classList.remove('is-arriving'); void row.offsetWidth; row.classList.add('is-arriving'); } }
    const vlt = shown ? state.tints.get(id) || 0 : 0;
    row.classList.toggle('is-on', !!vlt);
    row.querySelector('.zone-row-toggle').setAttribute('aria-checked', String(!!vlt));
    row.querySelector('.zone-row-value').textContent = vlt ? `${vlt}%` : 'Off';
    row.querySelector('.zone-row-shade .tint-swatch').style.setProperty('--vlt', vlt || 100);
    row.querySelector('.zone-row-shade').toggleAttribute('data-off', !vlt);
    const price = row.querySelector('.zone-extra-price');
    if (price) price.textContent = `+${formatPrice(q.extraWindowPrice)}`;
  });
  els.packages.querySelectorAll('.studio-package').forEach((b) => {
    const p = PACKAGES.find((x) => x.id === b.dataset.package);
    const want = p.zones.filter(isActive);
    b.setAttribute('aria-pressed', String(want.length === n && want.every((z) => state.tints.has(z))));
  });
  els.count.textContent = `${n} of ${zonesNow.length}`;
  const u = uniformVlt();
  els.dockValue.textContent = n || q.windshield !== 'none'
    ? `${n ? (u != null ? `${u}%` : 'Mixed') : ''}${n ? ' · ' : ''}${selectionText(q).replace('windshield strip', 'strip')}`
    : 'Pick your windows';
  els.dockSwatch.style.setProperty('--vlt', n ? (u ?? state.vlt) : 100);

  // Windshield + film.
  const modes = windshieldModes();
  els.wsStep.hidden = !modes.length;
  els.wsStripPrice.textContent = `+${formatPrice(q.stripPrice)}`;
  els.wsFullPrice.textContent = `+${formatPrice(q.fullPrice)}`;
  els.wsModes.querySelectorAll('.ws-mode').forEach((b) => {
    const m = b.dataset.mode;
    b.hidden = m !== 'none' && !modes.some((x) => x.id === m);
    b.setAttribute('aria-checked', String(m === state.windshield.mode));
  });
  els.wsShades.hidden = state.windshield.mode === 'none';
  els.wsShades.querySelectorAll('.shade-chip').forEach((c) => c.setAttribute('aria-checked', String(Number(c.dataset.vlt) === state.windshield.vlt)));
  els.ceramicAmount.textContent = formatPrice(q.ceramicPrice);
  document.querySelectorAll('.film-card').forEach((c) => c.classList.toggle('is-selected', c.dataset.film === film));
  els.section.querySelector('.studio-step--film').classList.toggle('is-ceramic', q.ceramic);
  els.upsell.hidden = q.ceramic || (!n && q.windshield === 'none');
  els.upsellAmount.textContent = formatPrice(q.ceramicPrice);
  els.nudge.hidden = true;
  els.law.hidden = !['frontDriver', 'frontPassenger'].some((id) => { const t = isActive(id) ? state.tints.get(id) || 0 : 0; return t > 0 && t < FRONT_LEGAL_MIN_VLT; });
  renderSummary(q);

  if (!n && q.windshield === 'none') {
    els.resultLabel.textContent = 'Total';
    els.resultPrice.textContent = '—';
    shownPrice = null;
    els.resultNote.textContent = 'Tap a window on the car or pick a package to see your price.';
    els.book.disabled = true;
    els.barPrice.textContent = '—';
    els.barDetail.textContent = 'Pick your windows';
    els.barBook.disabled = true;
    return;
  }
  els.book.disabled = false;
  els.barBook.disabled = false;
  els.resultLabel.textContent = 'Total';
  animatePrice(q.total);
  const parts = [];
  if (q.base) parts.push(q.isAll ? `All ${q.base} windows ${formatPrice(q.baseCost)}` : `${windowWord(q.base)} × ${formatPrice(q.perWindow)}`);
  if (q.extra) parts.push(`${q.extra} extra window${q.extra === 1 ? '' : 's'} × ${formatPrice(q.extraWindowPrice)}`);
  if (q.windshield !== 'none') parts.push(`${formatPrice(q.windshieldCost)} ${wsText(q)}`);
  if (q.ceramic) parts.push(`${formatPrice(q.upgrade)} Ceramic upgrade`);
  els.resultNote.textContent = `${parts.join(' + ')} = ${formatPrice(q.total)}.`;
  els.barPrice.textContent = formatPrice(q.total);
  els.barDetail.textContent = [selectionText(q), shadeText(), film].filter(Boolean).join(' · ');
}
const onFilm = () => {
  update();
  const card = document.querySelector(`.film-card[data-film="${els.ceramic.checked ? 'Ceramic' : 'Carbon'}"]`);
  if (card && !reducedMotion) { card.classList.remove('is-pop'); void card.offsetWidth; card.classList.add('is-pop'); }
};
els.ceramic.addEventListener('change', onFilm);
els.carbon.addEventListener('change', onFilm);
els.upsell.addEventListener('click', () => { els.ceramic.checked = true; onFilm(); });

// ---------- Booking hand-off (js/script.js owns the form) ----------
function book() {
  const q = currentQuote();
  if (!q.windowCount && q.windshield === 'none') return;
  const v = state.vehicle;
  const labels = activeZones().filter((z) => state.tints.has(z.id)).map((z) => `${z.label} ${state.tints.get(z.id)}%`);
  const film = q.ceramic ? 'Ceramic' : 'Carbon';
  const allOfThem = q.isAll && q.extra === activeZones().filter((z) => z.extra).length;
  const wsDesc = q.windshield === 'none' ? '' : `${q.windshield === 'full' ? 'Full windshield' : 'Windshield strip'} ${state.windshield.vlt}% (+${formatPrice(q.windshieldCost)})`;
  const windowsText = [labels.length ? (allOfThem ? `All windows (${labels.join(', ')})` : labels.join(', ')) : '', wsDesc].filter(Boolean).join(' + ');
  const u = uniformVlt();
  document.dispatchEvent(new CustomEvent('dna:book', {
    detail: {
      vehicleType: q.categoryLabel + (hasExtras() ? (state.extraWindows ? ' — 4 rear side windows' : ' — 2 rear side windows') : ''),
      filmType: q.ceramic ? `Ceramic (+${formatPrice(q.upgrade)} upgrade)` : 'Carbon',
      windowCount: q.windowCount,
      shadeLevel: u != null ? u : 'mixed',
      windowsSelected: windowsText,
      windshield: wsDesc || 'No',
      estimatedPrice: formatPrice(q.total),
      summaryTitle: q.categoryLabel,
      summaryDetail: ` — ${vehicleName(v)}, ${film}, ${u != null ? `${u}% VLT` : 'mixed shades'}, ${selectionText(q)}`,
      previewVehicle: `${v.make} ${v.model}`,
    },
  }));
}
function customQuote() {
  document.dispatchEvent(new CustomEvent('dna:book', {
    detail: {
      vehicleType: 'Van / Other (Custom Quote)',
      filmType: '', windowCount: 0, windowsSelected: '',
      estimatedPrice: 'Custom Quote',
      summaryTitle: 'Van / Other', summaryDetail: ' — Custom Quote',
    },
  }));
}
els.book.addEventListener('click', book);
els.barBook.addEventListener('click', book);
els.customQuote.addEventListener('click', customQuote);
document.addEventListener('dna:custom-quote', customQuote);
document.addEventListener('dna:quote-reset', () => {
  els.carbon.checked = true;
  if (state.vehicle.id !== DEFAULT_VEHICLE_ID) selectVehicle(DEFAULT_VEHICLE_ID);
  closePicker();
  state.windshield = { mode: 'none', vlt: 20 };
  state.extraWindows = false;
  state.tints = new Map();
  setZones(DEFAULT_ZONES);
});

// ---------- Shade (from the slider in js/script.js) ----------
// The slider sets every tinted window at once (a window tapped on the car can then differ).
document.addEventListener('dna:shade', (e) => {
  const { vlt, committed, source } = e.detail;
  if (source === 'studio') return; // echo of our own applyToAll
  applyToAll(vlt, { committed: false });
  if (committed) {
    viewer?.pulse(tintedIds());
    els.stage.classList.remove('is-tinting');
    void els.stage.offsetWidth;
    els.stage.classList.add('is-tinting'); // brief sheen sweep over the stage
  }
});

// ---------- Stage: vehicle display ----------
function showNote(html) {
  els.note.innerHTML = html || '';
  els.note.hidden = !html;
}
function showLoading(on, text = 'Loading 3D studio…') {
  els.loading.hidden = !on;
  els.loadingText.textContent = text;
  if (on) els.progress.style.width = '0%';
}

async function selectVehicle(id) {
  const v = vehicleById(id);
  const changedBody = v.bodyType !== state.vehicle.bodyType;
  state.vehicle = v;
  syncVehicleCards();
  els.credit.textContent = v.credit || '';
  if (v.poster && !els.stage.classList.contains('is-ready')) els.poster.src = v.poster;
  closePicker();
  // keep the windshield choice only if this vehicle offers it
  if (state.windshield.mode !== 'none' && !windshieldModes(v).some((m) => m.id === state.windshield.mode)) state.windshield.mode = windshieldModes(v)[0]?.id || 'none';
  update();
  if (changedBody) animatePrice(currentQuote().total);

  syncView3d();
  if (!v.modelUrl) {
    // No licensed 3D model yet: show the real photo; pricing and selection still work.
    els.stage.classList.add('is-photo');
    els.stage.classList.remove('is-3d');
    els.photo.src = v.photo;
    els.photo.alt = `${v.make} ${v.model}`;
    els.photo.hidden = false;
    showLoading(false);
    showNote(`<strong>${vehicleName(v)}</strong> — interactive 3D coming soon. Your price below uses ${v.bodyType === 'suv_truck' ? 'SUV / Truck' : 'Sedan / Coupe'} rates.`);
    return;
  }
  els.photo.hidden = true;
  els.stage.classList.remove('is-photo');
  showNote('');
  if (viewerFailed) { showFallback(); return; }
  if (!viewer) return; // the viewer loads this vehicle when it starts
  await loadInViewer(v);
}

async function loadInViewer(v) {
  els.stage.classList.add('is-switching');
  showLoading(true, `Loading ${vehicleName(v)}…`);
  try {
    const done = await viewer.loadVehicle(v);
    if (!done) return; // another vehicle was picked meanwhile
    syncViewer();
    viewer.setCompare(state.compare);
    const missing = ZONES.filter((z) => !z.extra && !viewer.availableZones().includes(z.id));
    if (missing.length && debug) console.warn('[tint-studio] zones without glass on this model:', missing.map((z) => z.id));
    els.stage.classList.add('is-3d', 'is-ready');
    showLoading(false);
  } catch (err) {
    console.error('[tint-studio] model failed to load', err);
    showLoading(false);
    showNote('We couldn’t load the 3D car. <button type="button" class="link-btn" data-retry>Try again</button> — your selections and price still work below.');
  } finally {
    els.stage.classList.remove('is-switching');
  }
}
els.note.addEventListener('click', (e) => {
  if (e.target.closest('[data-retry]')) { showNote(''); loadInViewer(state.vehicle); }
  if (e.target.closest('[data-restart]')) { showNote(''); els.stage.classList.remove('is-fallback'); viewerFailed = false; startViewer(); }
});

function showFallback(reason = '') {
  showLoading(false);
  els.stage.classList.add('is-fallback');
  const detail = reason ? `<small class="studio-note-why">${String(reason).replace(/[<>&]/g, '').slice(0, 160)}</small>` : '';
  showNote(`The 3D preview couldn’t start here — pick your shade and windows below to get your price. <button type="button" class="link-btn" data-restart>Try again</button>${detail}`);
}

// ---------- Toolbar ----------
// Before / After: "Before" shows the factory glass everywhere. Tap to switch, or press and hold
// to peek at the factory glass and let go to see the tint again.
const compareSwitches = [...els.stage.querySelectorAll('.js-compare')];
function setCompare(on) {
  state.compare = on;
  compareSwitches.forEach((b) => b.setAttribute('aria-pressed', String(on)));
  els.stage.classList.toggle('is-before', on);
  viewer?.setCompare(on);
}
compareSwitches.forEach((b) => {
  let holdTimer = null, held = false;
  b.addEventListener('pointerdown', () => { held = false; holdTimer = setTimeout(() => { held = true; setCompare(true); }, 350); });
  const release = () => { clearTimeout(holdTimer); if (held) { setCompare(false); } };
  b.addEventListener('pointerup', release);
  b.addEventListener('pointerleave', release);
  b.addEventListener('pointercancel', release);
  b.addEventListener('click', (e) => { if (held) { held = false; e.preventDefault(); return; } setCompare(!state.compare); });
});
els.intro.addEventListener('click', () => { closePicker(); viewer?.playIntro(); });
els.skip.addEventListener('click', () => viewer?.skipIntro());

const isFullscreen = () => document.fullscreenElement === els.stage || els.stage.classList.contains('is-fullscreen');
els.fullscreen.addEventListener('click', async () => {
  if (isFullscreen()) {
    if (document.fullscreenElement) await document.exitFullscreen();
    else els.stage.classList.remove('is-fullscreen');
  } else if (els.stage.requestFullscreen && document.fullscreenEnabled) {
    await els.stage.requestFullscreen().catch(() => els.stage.classList.add('is-fullscreen'));
  } else els.stage.classList.add('is-fullscreen'); // iPhone Safari: CSS overlay instead
  syncFullscreen();
});
function syncFullscreen() {
  const on = isFullscreen();
  document.documentElement.classList.toggle('studio-fullscreen-open', on);
  els.fullscreen.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
  viewer?.setFreeTouch(on);
  viewer?.resize();
}
document.addEventListener('fullscreenchange', syncFullscreen);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && els.stage.classList.contains('is-fullscreen')) { els.stage.classList.remove('is-fullscreen'); syncFullscreen(); } });

// ---------- Mobile price bar: visible while the studio options are on screen ----------
if ('IntersectionObserver' in window) {
  const panel = els.section.querySelector('.studio-panel');
  const priceBox = $('pricingResult');
  let panelVisible = false;
  let priceVisible = false;
  const sync = () => {
    const show = panelVisible && !priceVisible; // the full price box is on screen: no need for the bar
    els.bar.classList.toggle('is-visible', show);
    els.bar.setAttribute('aria-hidden', String(!show));
    els.barBook.tabIndex = show ? 0 : -1;
    document.documentElement.classList.toggle('studio-bar-open', show);
  };
  new IntersectionObserver(([e]) => { panelVisible = e.isIntersecting; sync(); }).observe(panel);
  // Phones: the back-to-top button would sit on the 3D toolbar while the studio is on screen.
  new IntersectionObserver(([e]) => document.documentElement.classList.toggle('studio-in-view', e.isIntersecting)).observe(els.stage);
  new IntersectionObserver(([e]) => { priceVisible = e.isIntersecting; sync(); }, { threshold: 0.6 }).observe(priceBox);
}

// ---------- Lazy 3D start ----------
// Tint darker than this on the front side windows isn't legal in Ohio (shows the note in step 3).
const FRONT_LEGAL_MIN_VLT = 50;
function syncView3d() {
  const idle = !viewer && !viewerFailed;
  els.stage.classList.toggle('is-idle', idle);
  els.view3d.hidden = !(idle && state.vehicle.modelUrl);
}
function webglAvailable() {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; }
}

async function startViewer() {
  if (viewer || viewerFailed) return;
  if (!webglAvailable()) { viewerFailed = true; if (state.vehicle.modelUrl) showFallback('WebGL is turned off or unavailable in this browser.'); return; }
  if (state.vehicle.modelUrl) showLoading(true);
  try {
    const { createTintViewer } = await import('./viewer.js');
    viewer = await createTintViewer(els.stage, { debug });
    viewer.on('progress', ({ ratio }) => {
      els.progress.style.width = ratio == null ? '60%' : `${Math.round(ratio * 100)}%`;
      if (ratio != null) els.loadingText.textContent = `Loading 3D studio… ${Math.round(ratio * 100)}%`;
    });
    viewer.on('zoneclick', ({ zoneId }) => openPicker(zoneId));
    viewer.on('emptyclick', closePicker);
    viewer.on('render', placePicker);
    viewer.on('interaction', () => els.hint.classList.add('is-hidden'));
    viewer.on('load', () => { els.stage.classList.remove('is-entering'); void els.stage.offsetWidth; els.stage.classList.add('is-entering'); });
    // Intro fly-through: cinematic bars + a skip button while it plays
    viewer.on('intro-start', () => { closePicker(); els.stage.classList.add('is-intro'); });
    viewer.on('entrance-done', () => els.stage.classList.remove('is-intro'));
    new ResizeObserver(() => { if (state.open) { viewer.setFrameInset(els.sheet.offsetHeight + 12); placePicker(); } }).observe(els.stage);
    window.tintStudio = { viewer, state, selectVehicle, setZones, setZoneTint, setWindshield, setExtraWindows, openPicker, closePicker, applyToAll }; // console debugging / tests
    if (state.vehicle.modelUrl) await loadInViewer(state.vehicle);
  } catch (err) {
    console.error('[tint-studio] 3D unavailable', err);
    viewerFailed = true;
    if (state.vehicle.modelUrl) showFallback(err?.message || err);
  }
  window.studioReady = true;
}

renderVehicles();
renderZones();
els.credit.textContent = state.vehicle.credit || '';
if (state.vehicle.poster) els.poster.src = state.vehicle.poster;
update();

// The 3D car (three.js + a few MB of model) only downloads when the customer taps
// "View 3D model" — until then the stage shows the poster and pricing works as usual.
// ?studio-3d starts it right away (handy for testing).
els.view3d.addEventListener('click', () => {
  els.view3d.hidden = true;
  els.stage.classList.remove('is-idle');
  startViewer();
});
syncView3d();
if (new URLSearchParams(location.search).has('studio-3d')) els.view3d.click();
