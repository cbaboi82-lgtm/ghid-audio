import { reverseGeocode, findCandidates, searchByName, gatherFacts, neighbourhoodFacts } from './lib/data.js';
import { lightReport, compass, bearingDistance } from './lib/sun.js';
import { generatePodcast as generateClaude, identifyPhoto as identifyClaudePhoto, testKey as testClaudeKey, TEXT_MODELS as CLAUDE_MODELS } from './lib/claude.js?v=9';
import { generatePodcast as generateGemini, identifyPhoto as identifyGeminiPhoto, testKey as testGeminiKey, TEXT_MODELS as GEMINI_TEXT_MODELS } from './lib/gemini.js?v=9';
import { Narrator } from './lib/tts.js';
import { GEMINI_VOICES, GEMINI_MODELS, geminiErrorText } from './lib/gemini-tts.js';

const $ = (s) => document.querySelector(s);

// ---------- stocare locală (sigură) ----------
const store = {
  get(k, def) { try { const v = localStorage.getItem(k); return v == null ? def : JSON.parse(v); } catch { return def; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* plin sau blocat */ } },
};

// ---------- setări ----------
const settings = Object.assign({
  provider: 'claude',
  apiKey: '', listeners: '', interests: null, notes: '', minutes: 3, webSearch: true, effort: 'low',
  textModel: CLAUDE_MODELS[0].id, geminiTextModel: GEMINI_TEXT_MODELS[0].id,
  voiceURI: '', rate: 1,
  voiceEngine: 'device', geminiKey: '', geminiVoice: 'Charon', geminiModel: GEMINI_MODELS[0].id,
}, store.get('settings', {}));
const saveSettings = () => store.set('settings', settings);
if (!GEMINI_TEXT_MODELS.some((m) => m.id === settings.geminiTextModel)) {
  settings.geminiTextModel = GEMINI_TEXT_MODELS[0].id;
  saveSettings();
}
const activeApiKey = () => (settings.provider === 'gemini' ? settings.geminiKey : settings.apiKey);
const activeKeyStatusEl = () => (settings.provider === 'gemini' ? $('#geminiKeyStatus') : $('#keyStatus'));

function syncGeminiKey(val) {
  settings.geminiKey = val.trim();
  if ($('#geminiApiKey').value !== settings.geminiKey) $('#geminiApiKey').value = settings.geminiKey;
  if ($('#geminiKey').value !== settings.geminiKey) $('#geminiKey').value = settings.geminiKey;
  saveSettings();
}

function populateTextModels() {
  const tm = $('#textModel');
  const isGemini = settings.provider === 'gemini';
  const models = isGemini ? GEMINI_TEXT_MODELS : CLAUDE_MODELS;
  tm.innerHTML = '';
  for (const m of models) { const o = document.createElement('option'); o.value = m.id; o.textContent = m.label; tm.append(o); }
  const current = isGemini ? settings.geminiTextModel : settings.textModel;
  tm.value = models.some((m) => m.id === current) ? current : models[0].id;
}

function updateVoiceBoxes() {
  const isGemini = settings.voiceEngine === 'gemini';
  $('#geminiBox').hidden = !isGemini;
  $('#deviceBox').hidden = isGemini;
}

function updateProviderUI() {
  const isGemini = settings.provider === 'gemini';
  $('#claudeKeyBox').hidden = isGemini;
  $('#geminiKeyBox').hidden = !isGemini;
  populateTextModels();
}

function bindSettings() {
  $('#provider').value = settings.provider;
  $('#apiKey').value = settings.apiKey;
  $('#geminiApiKey').value = settings.geminiKey;
  $('#interestNotes').value = settings.notes;
  $('#listeners').value = settings.listeners;
  $('#minutes').value = String(settings.minutes);
  $('#webSearch').checked = settings.webSearch;
  $('#effort').value = settings.effort;
  $('#rate').value = settings.rate;
  $('#rateVal').textContent = Number(settings.rate).toFixed(2);
  const boxes = document.querySelectorAll('input[name=interest]');
  if (settings.interests) boxes.forEach((b) => { b.checked = settings.interests.includes(b.value); });

  updateProviderUI();
  $('#provider').addEventListener('change', (e) => {
    settings.provider = e.target.value;
    if (settings.provider === 'gemini' && settings.voiceEngine !== 'gemini') {
      settings.voiceEngine = 'gemini';
      $('#voiceEngine').value = 'gemini';
      updateVoiceBoxes();
    }
    saveSettings();
    updateProviderUI();
  });

  $('#apiKey').addEventListener('change', (e) => { settings.apiKey = e.target.value.trim(); saveSettings(); });
  $('#geminiApiKey').addEventListener('change', (e) => syncGeminiKey(e.target.value));
  $('#listeners').addEventListener('change', (e) => { settings.listeners = e.target.value.trim(); saveSettings(); });
  $('#interestNotes').addEventListener('change', (e) => { settings.notes = e.target.value; saveSettings(); });
  $('#minutes').addEventListener('change', (e) => { settings.minutes = Number(e.target.value); saveSettings(); });
  $('#webSearch').addEventListener('change', (e) => { settings.webSearch = e.target.checked; saveSettings(); });
  $('#effort').addEventListener('change', (e) => { settings.effort = e.target.value; saveSettings(); });
  const tm = $('#textModel');
  tm.addEventListener('change', () => {
    if (settings.provider === 'gemini') settings.geminiTextModel = tm.value;
    else settings.textModel = tm.value;
    saveSettings();
  });
  $('#rate').addEventListener('input', (e) => {
    settings.rate = Number(e.target.value); narrator.setRate(settings.rate);
    $('#rateVal').textContent = settings.rate.toFixed(2); saveSettings();
  });
  boxes.forEach((b) => b.addEventListener('change', () => {
    settings.interests = [...boxes].filter((x) => x.checked).map((x) => x.value); saveSettings();
  }));

  $('#btnTestKey').addEventListener('click', async () => {
    settings.apiKey = $('#apiKey').value.trim(); saveSettings();
    const s = $('#keyStatus'); s.className = 'status'; s.textContent = 'Verific…';
    try { await testClaudeKey(settings.apiKey); s.textContent = '✅ Cheia funcționează.'; }
    catch (e) { s.className = 'status error'; s.textContent = '❌ ' + friendlyError(e); }
  });
  $('#btnTestGeminiKey').addEventListener('click', async () => {
    syncGeminiKey($('#geminiApiKey').value);
    const s = $('#geminiKeyStatus'); s.className = 'status'; s.textContent = 'Verific…';
    try { await testGeminiKey(settings.geminiKey); s.textContent = '✅ Cheia funcționează.'; }
    catch (e) { s.className = 'status error'; s.textContent = '❌ ' + friendlyError(e, 'gemini'); }
  });
  $('#btnTestVoice').addEventListener('click', () => {
    applyVoice();
    narrator.load(`Bună${settings.listeners ? ', ' + settings.listeners : ''}! Eu sunt ghidul vostru de călătorie. Așa sună vocea mea când vă povestesc despre locurile prin care treceți.`);
    narrator.play();
  });
}

const selectedInterests = () => settings.interests || [...document.querySelectorAll('input[name=interest]:checked')].map((x) => x.value);
const wantPhoto = () => selectedInterests().some((x) => /fotografie/i.test(x));
const interestsText = () => selectedInterests().map((x) => '- ' + x).join('\n') + (settings.notes ? `\nNote: ${settings.notes}` : '');

// ---------- voce ----------
const narrator = new Narrator();
narrator.rate = settings.rate;
narrator.onNotice = (t) => setStatus(t, true);

/** Aplică alegerile de voce din Setări (înainte de fiecare episod). */
function applyVoice() {
  narrator.engine = settings.voiceEngine === 'gemini' && settings.geminiKey ? 'gemini' : 'device';
  narrator.gemini = { apiKey: settings.geminiKey, voice: settings.geminiVoice, model: settings.geminiModel };
  narrator.setRate(settings.rate);
}

function bindGemini() {
  const engine = $('#voiceEngine'), key = $('#geminiKey'), voice = $('#geminiVoice'), model = $('#geminiModel');
  for (const v of GEMINI_VOICES) { const o = document.createElement('option'); o.value = v.id; o.textContent = v.label; voice.append(o); }
  for (const m of GEMINI_MODELS) { const o = document.createElement('option'); o.value = m.id; o.textContent = m.label; model.append(o); }
  engine.value = settings.voiceEngine; key.value = settings.geminiKey; voice.value = settings.geminiVoice; model.value = settings.geminiModel;
  updateVoiceBoxes();
  engine.addEventListener('change', () => { settings.voiceEngine = engine.value; saveSettings(); updateVoiceBoxes(); });
  key.addEventListener('change', () => syncGeminiKey(key.value));
  voice.addEventListener('change', () => { settings.geminiVoice = voice.value; saveSettings(); });
  model.addEventListener('change', () => { settings.geminiModel = model.value; saveSettings(); });
}

async function setupVoices() {
  const all = await Narrator.voices();
  const ro = all.filter((v) => v.lang?.toLowerCase().startsWith('ro'));
  const sel = $('#voice');
  const list = ro.length ? ro : all;
  sel.innerHTML = '';
  for (const v of list) {
    const o = document.createElement('option');
    o.value = v.voiceURI; o.textContent = `${v.name} (${v.lang})`;
    sel.append(o);
  }
  $('#voiceHint').textContent = ro.length
    ? ''
    : 'Nu am găsit voce românească. Pe Android: Setări → Sistem → Limbi → Ieșire text-în-vorbire → Google → instalează „Română”.';
  const chosen = list.find((v) => v.voiceURI === settings.voiceURI) || ro[0] || null;
  if (chosen) sel.value = chosen.voiceURI;
  narrator.voice = chosen;
  sel.addEventListener('change', () => {
    settings.voiceURI = sel.value; saveSettings();
    narrator.voice = list.find((v) => v.voiceURI === sel.value) || null;
  });
}

// ---------- busolă ----------
let heading = null;
function startCompass() {
  const handler = (e) => {
    let h = null;
    if (typeof e.webkitCompassHeading === 'number') h = e.webkitCompassHeading;
    else if (e.absolute && e.alpha != null) h = 360 - e.alpha;
    if (h == null) return;
    // corecție pentru orientarea ecranului
    h = (h + (screen.orientation?.angle || 0)) % 360;
    heading = h;
    const b = $('#compassBadge'); b.hidden = false; b.textContent = `Busolă: ${compass(h)}`;
  };
  if ('ondeviceorientationabsolute' in window) window.addEventListener('deviceorientationabsolute', handler);
  else window.addEventListener('deviceorientation', handler);
}

// ---------- locație ----------
function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Telefonul nu oferă localizare.'));
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy }),
      (e) => reject(new Error(e.code === 1 ? 'Nu am permisiunea de localizare. Activeaz-o din setările browserului.' : 'Nu am putut afla locația. Încearcă din nou în aer liber.')),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 5000 },
    );
  });
}

// ---------- interfață ----------
let statusTarget = '#status';
const setStatus = (t, err = false) => {
  const s = $(statusTarget);
  s.textContent = t;
  s.className = (statusTarget === '#status' ? 'status' : 'ep-status') + (err ? ' error' : '');
  s.hidden = !t;
};

// Cronometru pe episod: arată secundele și măsoară fiecare pas.
const timer = {
  t0: 0, marks: {}, iv: null, label: '',
  start() { this.t0 = performance.now(); this.marks = {}; this.label = ''; clearInterval(this.iv); this.iv = setInterval(() => this.tick(), 1000); },
  mark(name) { if (!(name in this.marks)) this.marks[name] = (performance.now() - this.t0) / 1000; },
  say(label) { this.label = label; this.tick(); },
  tick() { if (this.label) setStatus(`${this.label} · ${Math.round((performance.now() - this.t0) / 1000)} s`); },
  stop() { clearInterval(this.iv); this.iv = null; this.label = ''; },
  summary() {
    const f = (x) => (x == null ? '–' : `${Math.round(x)} s`);
    const m = this.marks;
    return `informații ${f(m.facts)} · primul text ${f(m.firstText)} · text complet ${f(m.text)} · prima voce ${f(m.voice)}`;
  },
};

function showList() {
  $('#candidates').hidden = false;
  $('.manual').hidden = false;
  $('#btnList').hidden = true;
  $('#candidates').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
function collapseList() {
  $('#status').textContent = '';
  if ($('#candidates').children.length) $('#btnList').hidden = false;
  $('#candidates').hidden = true;
  $('.manual').hidden = true;
}

function friendlyError(e, provider = settings.provider) {
  if (e?.name === 'AbortError') return 'Oprit.';
  if (provider === 'gemini') {
    const st = e?.status ?? e?.statusCode ?? e?.code;
    if (st >= 500) return 'Serviciul Gemini e suprasolicitat momentan. Încearcă din nou.';
    const msg = geminiErrorText(e);
    return msg.charAt(0).toUpperCase() + msg.slice(1);
  }
  const st = e?.status;
  if (st === 401) return 'Cheia API nu e validă. Verific-o în Setări.';
  if (st === 403) return 'Cheia nu are acces la acest model.';
  if (st === 429) return 'Prea multe cereri deodată. Mai încearcă peste un minut.';
  if (st === 529 || st >= 500) return 'Serviciul Claude e suprasolicitat momentan. Încearcă din nou.';
  if (/credit|billing/i.test(e?.message || '')) return 'Contul API nu are credit. Adaugă credit în console.anthropic.com.';
  return e?.message || String(e);
}

let ctx = null; // { pos, place }
let currentAbort = null;

// Pictograme (SVG proprii, nu emoji: arată la fel pe orice telefon).
const ICON = {
  arrow: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l6 9h-4v9h-4v-9H6z" fill="currentColor"/></svg>',
  book: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2zm0 0v16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  area: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 21V10l5-4 5 4v11M13 21V8l4-3 4 3v13M2 21h20M6 14h4M6 17h4M16 12h2M16 15h2" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l11 7-11 7z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z" fill="currentColor"/></svg>',
  headphones: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 15v-3a8 8 0 0116 0v3M4 15h3v5H5a1 1 0 01-1-1zm16 0h-3v5h2a1 1 0 001-1z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
};
function arrowIcon(bearing) {
  const rel = heading == null ? bearing : (bearing - heading + 360) % 360;
  const el = document.createElement('span');
  el.className = 'arrow';
  el.innerHTML = ICON.arrow;
  el.firstChild.style.transform = `rotate(${Math.round(rel)}deg)`;
  return el;
}
function iconEl(name) { const el = document.createElement('span'); el.className = 'arrow'; el.innerHTML = ICON[name]; return el; }

function renderCandidates(list, { showArea = true } = {}) {
  const box = $('#candidates');
  box.innerHTML = '';
  box.hidden = false;
  const make = (c, i) => {
    const b = document.createElement('button');
    b.className = 'card';
    const arrow = c.bearing != null ? arrowIcon(c.bearing) : iconEl('book');
    const body = document.createElement('span'); body.className = 'body';
    const name = document.createElement('div'); name.className = 'name'; name.textContent = c.name;
    if (c.qid || c.wikiTitles || c.wiki) { const t = document.createElement('span'); t.className = 'tag'; t.textContent = 'Wikipedia'; name.append(t); }
    const meta = document.createElement('div'); meta.className = 'meta';
    const bits = [];
    if (c.distance != null) bits.push(`${Math.round(c.distance)} m spre ${compass(c.bearing)}`);
    const kind = c.osm?.tags?.historic || c.osm?.tags?.tourism || c.osm?.tags?.amenity || (c.osm?.tags?.building && c.osm.tags.building !== 'yes' ? c.osm.tags.building : '');
    if (kind) bits.push(kind.replace(/_/g, ' '));
    meta.textContent = bits.join(' · ');
    body.append(name, meta);
    b.append(arrow, body);
    b.addEventListener('click', () => startEpisode(c));
    b.hidden = i >= 4;
    return b;
  };
  list.forEach((c, i) => box.append(make(c, i)));
  if (list.length > 4) {
    const more = document.createElement('button');
    more.className = 'more'; more.textContent = `Arată încă ${list.length - 4}`;
    more.addEventListener('click', () => { box.querySelectorAll('.card[hidden]').forEach((x) => { x.hidden = false; }); more.remove(); });
    box.append(more);
  }
  if (showArea && ctx) {
    const a = document.createElement('button');
    a.className = 'card area';
    const arrow = iconEl('area');
    const body = document.createElement('span'); body.className = 'body';
    const name = document.createElement('div'); name.className = 'name';
    name.textContent = 'Despre zona ' + (ctx.place.quarter || ctx.place.district || ctx.place.city || 'aceasta');
    const meta = document.createElement('div'); meta.className = 'meta'; meta.textContent = 'cartierul, istoria lui și ce e prin jur';
    body.append(name, meta); a.append(arrow, body);
    a.addEventListener('click', () => startEpisode({ area: true, name: name.textContent, lat: ctx.pos.lat, lon: ctx.pos.lon }));
    box.append(a);
  }
}

async function onWhere() {
  if (!activeApiKey()) { switchView('settings'); activeKeyStatusEl().textContent = 'Pune întâi cheia API aici.'; return; }
  const btn = $('#btnWhere'); btn.disabled = true;
  statusTarget = '#status';
  $('#candidates').hidden = true;
  $('#btnList').hidden = true;
  $('.manual').hidden = false;
  try {
    setStatus('Aflu unde ești…');
    const pos = await getPosition();
    setStatus(`Locație găsită (precizie ~${Math.round(pos.accuracy)} m). Caut ce e în jur…`);
    const place = await reverseGeocode(pos.lat, pos.lon);
    ctx = { pos, place };
    const list = await findCandidates(pos.lat, pos.lon, heading, place);
    const where = [place.road, place.quarter || place.district, place.city].filter(Boolean).join(', ');
    setStatus(list.length ? `${where ? where + ' — ' : ''}alege ce vrei să asculți:` : 'N-am găsit obiective cu nume în jur. Poți asculta despre zonă:');
    renderCandidates(list);
    prefetchFacts(list.slice(0, 2));
  } catch (e) {
    setStatus(friendlyError(e), true);
  } finally {
    btn.disabled = false;
  }
}

async function onManualSearch(ev) {
  ev.preventDefault();
  const q = $('#manualInput').value.trim();
  if (!q) return;
  statusTarget = '#status';
  $('#btnList').hidden = true;
  setStatus('Caut…');
  try {
    if (!ctx) {
      try { const pos = await getPosition(); ctx = { pos, place: await reverseGeocode(pos.lat, pos.lon) }; }
      catch { ctx = null; }
    }
    const list = await searchByName(q, ['ro', 'en']);
    if (ctx) for (const c of list) {
      if (c.lat == null) continue;
      const bd = bearingDistance(ctx.pos.lat, ctx.pos.lon, c.lat, c.lon);
      if (bd.distance < 50000) { c.distance = bd.distance; c.bearing = bd.bearing; }
    }
    setStatus(list.length ? 'Rezultate:' : 'Nimic găsit. Încearcă alt nume (sau în engleză).');
    renderCandidates(list, { showArea: false });
    prefetchFacts(list.slice(0, 1));
  } catch (e) { setStatus(friendlyError(e), true); }
}

/** Redimensionează poza în browser la max 1024px JPEG, ca să fie rapidă pe date mobile. */
function preparePhoto(file, maxDim = 1024) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      resolve({ mimeType: 'image/jpeg', base64: dataUrl.split(',')[1] });
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Nu am putut citi fotografia.')); };
    img.src = url;
  });
}

async function onPhotoSelected(ev) {
  const file = ev.target.files?.[0];
  ev.target.value = '';
  if (!file) return;
  if (!activeApiKey()) { switchView('settings'); activeKeyStatusEl().textContent = 'Pune întâi cheia API aici.'; return; }

  const btn = $('#btnPhoto');
  btn.disabled = true;
  statusTarget = '#status';
  $('#btnList').hidden = true;
  try {
    setStatus('Pregătesc fotografia…');
    const photo = await preparePhoto(file);
    if (!ctx) {
      try {
        const pos = await Promise.race([
          getPosition(),
          new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000)),
        ]);
        ctx = { pos, place: await reverseGeocode(pos.lat, pos.lon) };
      } catch { /* continuăm fără GPS */ }
    }
    const placeHint = ctx?.place
      ? [ctx.place.road, ctx.place.quarter || ctx.place.district, ctx.place.city, ctx.place.country].filter(Boolean).join(', ')
      : '';

    setStatus('Recunosc clădirea din fotografie…');
    const useGeminiProvider = settings.provider === 'gemini';
    const identify = useGeminiProvider ? identifyGeminiPhoto : identifyClaudePhoto;
    const info = await identify({
      apiKey: activeApiKey(),
      model: useGeminiProvider ? settings.geminiTextModel : settings.textModel,
      base64: photo.base64,
      mimeType: photo.mimeType,
      placeHint,
      webSearch: settings.webSearch,
    });
    const photoData = { ...photo, visualNotes: info.visualNotes };

    let chosen = null;
    if (info.identified && info.searchQuery) {
      setStatus(`Am recunoscut: ${info.name}. Caut detalii…`);
      try {
        const list = await searchByName(info.searchQuery, ['ro', 'en']);
        if (ctx) {
          for (const c of list) {
            if (c.lat == null) continue;
            const bd = bearingDistance(ctx.pos.lat, ctx.pos.lon, c.lat, c.lon);
            if (bd.distance < 50000) { c.distance = bd.distance; c.bearing = bd.bearing; }
          }
          list.sort((a, b) => (a.distance ?? 1e9) - (b.distance ?? 1e9));
        }
        if (list.length) {
          chosen = { ...list[0], photo: photoData };
          if (list.length > 1) renderCandidates(list.map((c) => ({ ...c, photo: photoData })), { showArea: false });
        }
      } catch { /* continuăm fără rezultate Wikipedia */ }
    }

    if (!chosen) {
      chosen = {
        name: info.name || 'Clădire fotografiată',
        lat: ctx?.pos?.lat ?? null,
        lon: ctx?.pos?.lon ?? null,
        photo: photoData,
      };
    }
    await startEpisode(chosen, { fresh: true });
  } catch (e) {
    setStatus(friendlyError(e), true);
  } finally {
    btn.disabled = false;
  }
}

// ---------- preîncărcare ----------
// Cât timp alegi din listă, informațiile pentru primele locuri se adună deja în fundal.
const factsCache = new Map();
const isRemote = (cand) => !ctx || cand.distance == null || cand.distance > 1500;
async function placeFor(cand) {
  if (!isRemote(cand) || cand.lat == null) return ctx?.place || {};
  return reverseGeocode(cand.lat, cand.lon);
}
function factsFor(cand) {
  const key = episodeKey(cand);
  if (!factsCache.has(key)) {
    const p = (async () => {
      const place = await placeFor(cand);
      const facts = cand.area
        ? await neighbourhoodFacts(cand.lat, cand.lon, place)
        : await gatherFacts(cand, place, { onProgress: (t) => factsCache.get(key)?.progress?.(t) });
      return { place, facts };
    })();
    p.catch(() => factsCache.delete(key));
    factsCache.set(key, p);
  }
  return factsCache.get(key);
}
function prefetchFacts(list) {
  for (const c of list) if (c.lat != null && !store.get('history', []).some((h) => h.key === episodeKey(c))) factsFor(c);
}

// ---------- episod ----------
function renderText(text) {
  const box = $('#epText');
  box.innerHTML = '';
  for (const para of text.split(/\n\s*\n/)) {
    if (!para.trim()) continue;
    const p = document.createElement('p'); p.textContent = para.trim(); box.append(p);
  }
}

function renderSources(sources) {
  const ul = $('#epSources'); ul.innerHTML = '';
  for (const s of sources) {
    if (!s.url?.startsWith('https://')) continue;
    const li = document.createElement('li'); const a = document.createElement('a');
    a.href = s.url; a.target = '_blank'; a.rel = 'noopener'; a.textContent = s.title || s.url;
    li.append(a); ul.append(li);
  }
  $('#epSourcesWrap').hidden = !ul.children.length;
}

function updatePlayer() {
  $('#btnPlay').innerHTML = narrator.playing ? ICON.pause : ICON.play;
  const { idx, total } = narrator.progress;
  $('#progress').textContent = narrator.loadingAudio && narrator.playing ? 'pregătesc vocea…' : total ? `${Math.min(idx + 1, total)} / ${total}${narrator.finished ? '' : '…'}` : '';
  if (narrator.playing) keepAwake(); else releaseAwake();
}
narrator.onChange = updatePlayer;

let wakeLock = null;
async function keepAwake() { try { if (!wakeLock && navigator.wakeLock) wakeLock = await navigator.wakeLock.request('screen'); } catch { /* opțional */ } }
function releaseAwake() { try { wakeLock?.release(); } catch { /* */ } wakeLock = null; }

const episodeKey = (cand) => cand.area
  ? `area|${(ctx?.place?.quarter || ctx?.place?.district || ctx?.place?.city || cand.name).toLowerCase()}`
  : cand.qid || `${cand.name.toLowerCase()}|${cand.lat?.toFixed(3)},${cand.lon?.toFixed(3)}`;

function renderMap(lat, lon, title) {
  const wrap = $('#epMapWrap');
  const frame = $('#epMapFrame');
  if (lat == null || lon == null) {
    wrap.hidden = true;
    wrap.open = false;
    frame.removeAttribute('src');
    delete frame.dataset.src;
    return;
  }
  const dLat = 0.0022;
  const dLon = dLat / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const bbox = `${(lon - dLon).toFixed(6)},${(lat - dLat).toFixed(6)},${(lon + dLon).toFixed(6)},${(lat + dLat).toFixed(6)}`;
  const url = `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${lat.toFixed(6)},${lon.toFixed(6)}`;
  frame.dataset.src = url;
  frame.title = `Hartă: ${title || 'Obiectiv'}`;
  if (wrap.open) frame.src = url; else frame.removeAttribute('src');
  $('#btnGmaps').href = `https://www.google.com/maps/search/?api=1&query=${lat.toFixed(6)},${lon.toFixed(6)}`;
  $('#btnDirections').href = `https://www.google.com/maps/dir/?api=1&destination=${lat.toFixed(6)},${lon.toFixed(6)}&travelmode=walking`;
  wrap.hidden = false;
}
$('#epMapWrap').addEventListener('toggle', (e) => {
  const frame = $('#epMapFrame');
  if (e.target.open && frame.dataset.src && frame.getAttribute('src') !== frame.dataset.src) {
    frame.src = frame.dataset.src;
  }
});

function showSaved(h) {
  $('#btnRedo').hidden = false;
  currentAbort?.abort();
  timer.stop();
  statusTarget = '#epStatus';
  collapseList();
  $('#episode').hidden = false;
  $('#epTitle').textContent = h.title;
  $('#epMapWrap').open = false;
  renderMap(h.lat, h.lon, h.title);
  renderText(h.text); renderSources(h.sources || []);
  const d = new Date(h.date).toLocaleDateString('ro-RO', { day: 'numeric', month: 'long' });
  $('#epNote').textContent = `Episod salvat (${d}). `;
  $('#epNote').hidden = false;
  applyVoice();
  narrator.load(h.text); narrator.play();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

let lastCand = null;
async function startEpisode(cand, { fresh = false } = {}) {
  lastCand = cand;
  const key = episodeKey(cand);
  if (!fresh) {
    const saved = store.get('history', []).find((h) => h.key === key);
    if (saved) { showSaved(saved); setStatus('Din memorie, fără să mai aștepți. Pentru o variantă nouă apasă „Scrie din nou”.'); return; }
  }
  if (!activeApiKey()) { switchView('settings'); activeKeyStatusEl().textContent = 'Pune întâi cheia API aici.'; return; }
  $('#epNote').hidden = true;
  $('#btnRedo').hidden = true;
  currentAbort?.abort();
  currentAbort = new AbortController();
  const signal = currentAbort.signal;
  narrator.reset();
  applyVoice();
  narrator.onFirstSound = () => timer.mark('voice');
  narrator.play(); // în urma atingerii: deblochează vocea; pornește la primul paragraf
  statusTarget = '#epStatus';
  collapseList();
  const ep = $('#episode'); ep.hidden = false;
  $('#epTitle').textContent = cand.name;
  $('#epMapWrap').open = false;
  renderMap(cand.lat, cand.lon, cand.name);
  $('#epText').innerHTML = '';
  renderSources([]);
  window.scrollTo({ top: 0, behavior: 'smooth' });
  timer.start();

  try {
    timer.say('Adun informații din Wikipedia și OpenStreetMap');
    const job = factsFor(cand);
    job.progress = (t) => timer.say(t.replace(/…$/, ''));
    let place = ctx?.place || {}, facts = null;
    try { ({ place, facts } = await job); } catch { /* continuăm fără */ }
    if (signal.aborted) return;
    timer.mark('facts');
    if (!facts) facts = { title: cand.name, factsText: `OBIECTIV: ${cand.name}\nLOCALIZARE: ${[place.road, place.quarter, place.city, place.country].filter(Boolean).join(', ')}`, sources: [], polygon: null, hasArticles: false };
    $('#epTitle').textContent = facts.title;
    renderMap(cand.lat, cand.lon, facts.title);

    const light = !wantPhoto()
      ? ''
      : cand.lat != null
        ? lightReport({ lat: cand.lat, lon: cand.lon, user: !cand.area && !isRemote(cand) ? ctx.pos : null, polygon: facts.polygon })
        : 'Nu am coordonatele obiectivului; nu pot calcula lumina.';

    timer.say(facts.hasArticles ? 'Scriu povestea' : 'Surse sărace pentru acest loc; caut și pe web');
    let shown = '';
    const useGeminiProvider = settings.provider === 'gemini';
    const generate = useGeminiProvider ? generateGemini : generateClaude;
    const res = await generate({
      apiKey: activeApiKey(),
      model: useGeminiProvider ? settings.geminiTextModel : settings.textModel,
      factsText: facts.factsText,
      lightText: light,
      photo: cand.photo || null,
      interests: interestsText(),
      listeners: settings.listeners,
      minutes: settings.minutes,
      webSearch: settings.webSearch,
      effort: settings.effort,
      signal,
      onStatus: (t) => timer.say(t.replace(/…$/, '')),
      onText: (delta, full) => {
        timer.mark('firstText');
        narrator.push(delta);
        if (full.length - shown.length > 60 || /\n\n$/.test(full)) { shown = full; renderText(full); }
      },
    });
    timer.mark('text');
    narrator.end();
    renderText(res.text);
    const sources = [...facts.sources, ...res.webSources];
    renderSources(sources);
    $('#btnRedo').hidden = false;

    const hist = store.get('history', []);
    const kept = hist.filter((h) => h.key !== key);
    kept.unshift({ key, id: Date.now(), date: new Date().toISOString(), title: facts.title, text: res.text, sources, lat: cand.lat, lon: cand.lon });
    store.set('history', kept.slice(0, 150));

    // Raportul de timp rămâne afișat, ca să vedem unde se pierde timpul.
    const total = Math.round((performance.now() - timer.t0) / 1000);
    timer.stop();
    const report = () => setStatus(`Gata în ${total} s — ${timer.summary()}`);
    report();
    if (timer.marks.voice == null) narrator.onFirstSound = () => { timer.mark('voice'); report(); };
  } catch (e) {
    timer.stop();
    narrator.end();
    if (signal.aborted) return;
    setStatus(friendlyError(e), true);
  }
}

// ---------- istoric ----------
function renderHistory() {
  const box = $('#historyList'); box.innerHTML = '';
  const hist = store.get('history', []);
  if (!hist.length) { box.textContent = 'Încă nimic. Apasă „Ce e aici?” într-un loc interesant.'; return; }
  for (const h of hist) {
    const b = document.createElement('button'); b.className = 'card';
    const arrow = iconEl('headphones');
    const body = document.createElement('span'); body.className = 'body';
    const n = document.createElement('div'); n.className = 'name'; n.textContent = h.title;
    const m = document.createElement('div'); m.className = 'meta';
    m.textContent = new Date(h.date).toLocaleString('ro-RO', { dateStyle: 'medium', timeStyle: 'short' });
    body.append(n, m); b.append(arrow, body);
    b.addEventListener('click', () => {
      switchView('home');
      $('#candidates').hidden = true;
      lastCand = null;
      showSaved(h);
      $('#btnRedo').hidden = true;
      setStatus('Din istoric — reascultarea textului e gratuită.');
    });
    box.append(b);
  }
}

// ---------- navigare ----------
function switchView(name) {
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  if (name === 'history') renderHistory();
  window.scrollTo(0, 0);
}

// ---------- pornire ----------
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => switchView(b.dataset.view)));
$('#btnWhere').addEventListener('click', onWhere);
$('#btnPhoto').addEventListener('click', () => {
  if (!activeApiKey()) { switchView('settings'); activeKeyStatusEl().textContent = 'Pune întâi cheia API aici.'; return; }
  $('#photoInput').click();
});
$('#photoInput').addEventListener('change', onPhotoSelected);
$('#manualForm').addEventListener('submit', onManualSearch);
$('#btnPlay').addEventListener('click', () => (narrator.playing ? narrator.pause() : narrator.play()));
$('#btnStop').addEventListener('click', () => { narrator.pause(); narrator.idx = 0; updatePlayer(); });
$('#btnBack').addEventListener('click', () => narrator.back());
$('#btnList').addEventListener('click', showList);
$('#btnRedo').addEventListener('click', () => { if (lastCand) startEpisode(lastCand, { fresh: true }); });

bindSettings();
setupVoices();
bindGemini();
startCompass();
if (!activeApiKey()) setStatus('Bun venit! Pune întâi cheia API în ⚙️ Setări.');

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
