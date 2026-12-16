(() => {
'use strict';
// ─── Konstanten & Schlüssel (bestehende Schlüssel bleiben erhalten) ───
const KEYS = {
  save: 'sudoku_pro_v5',              // Spielstand (Format v5 → jetzt v6, abwärtskompatibel)
  settings: 'sudoku_pro_v5_settings', // Einstellungen
  stats: 'sudoku_pro_stats_v2',       // Statistik (Felder unverändert)
  extra: 'sudoku_pro_extra_v1',       // NEU: Erfolge, Siegtage, Tagesrätsel-Ergebnisse
  backup: 'sudoku_pro_backup_pre_v6'  // NEU: einmalige Sicherung der alten Daten
};
const SAVE_VERSION = 7;
const CLASSIC = KEYS.save + '_classic', DAILY = KEYS.save + '_daily';
let storageWarning = false;
const DIFF = {
  easy:   { remove: 36, hints: 4, label: 'Leicht',  mult: 1 },
  medium: { remove: 46, hints: 3, label: 'Mittel',  mult: 1.5 },
  hard:   { remove: 53, hints: 2, label: 'Schwer',  mult: 2.2 },
  expert: { remove: 57, hints: 1, label: 'Experte', mult: 3 }
};
const ACH = [
  { id: 'first_win',   ico: '🏆', name: 'Erster Sieg',        desc: 'Löse dein erstes Rätsel' },
  { id: 'wins_10',     ico: '🎖️', name: 'Zehnfach',           desc: 'Gewinne 10 Rätsel' },
  { id: 'wins_50',     ico: '👑', name: 'Sudoku-Meister',     desc: 'Gewinne 50 Rätsel' },
  { id: 'streak_3',    ico: '🔥', name: '3-Tage-Serie',       desc: 'An 3 Tagen in Folge gewinnen' },
  { id: 'streak_7',    ico: '📅', name: 'Wochenserie',        desc: 'An 7 Tagen in Folge gewinnen' },
  { id: 'daily_win',   ico: '☀️', name: 'Tagesheld',          desc: 'Ein Tagesrätsel lösen' },
  { id: 'hard_win',    ico: '💪', name: 'Harter Brocken',     desc: 'Ein schweres Rätsel lösen' },
  { id: 'expert_win',  ico: '🧠', name: 'Experte',            desc: 'Ein Experten-Rätsel lösen' },
  { id: 'no_hint',     ico: '🎯', name: 'Ohne Hilfe',         desc: 'Gewinnen ohne Tipp' },
  { id: 'flawless',    ico: '💎', name: 'Fehlerfrei',         desc: 'Gewinnen ohne Fehler' },
  { id: 'fast_easy',   ico: '⚡', name: 'Aufgewärmt',         desc: 'Leicht unter 3 Minuten' },
  { id: 'fast_medium', ico: '🚀', name: 'Blitzdenker',        desc: 'Mittel unter 5 Minuten' },
  { id: 'perfect_exp', ico: '🌟', name: 'Perfektion',         desc: 'Experte ohne Tipp und Fehler' }
];

// ─── Speicher (robust, auch wenn localStorage blockiert ist) ───
const mem = {};
const store = {
  get(k) { try { const v = localStorage.getItem(k); return v === null ? (k in mem ? mem[k] : null) : v; } catch (_) { return k in mem ? mem[k] : null; } },
  set(k, v) { mem[k] = v; try { localStorage.setItem(k, v); return true; } catch (_) { return false; } },
  json(k, fb) { try { const r = store.get(k); if (r == null) return fb; const v = JSON.parse(r); return v == null ? fb : v; } catch (_) { return fb; } }
};

// ─── Zustand ───
const G = {
  solution: [], cells: [], active: null,
  lives: 3, hintsLeft: 3, hintsUsed: 0, mistakes: 0,
  isOver: false, won: false, isPaused: false, notesMode: false,
  seconds: 0, isDaily: false, dailyKey: '', diff: 'medium', score: 0,
  history: [], future: [], hintStage: null, focusDigit: 0, lastResult: null, generating: false, startedAt: 0
};
let settings = {
  dark: false, haptic: true, showErrors: true, animations: true,
  sound: false, highlightSame: true, showCounts: true, autoClearNotes: true, autoNotesOnStart: false
};
let stats = { played: 0, won: 0, best: {}, streak: 0, bestStreak: 0, lastWinDate: '', totalScore: 0, bestScore: 0 };
let extra = { v: 1, achievements: {}, winDays: [], dailyWins: {} };

// ─── DOM ───
const $ = id => document.getElementById(id);
const boardEl = $('board'), numpadEl = $('numpad'), timerEl = $('timer'), heartsEl = $('hearts');
const hintsEl = $('hintsLeft'), hintBtn = $('hintBtn'), undoBtn = $('undoBtn'), redoBtn = $('redoBtn');
const eraseBtn = $('eraseBtn'), notesBtn = $('notesBtn'), fillBtn = $('fillBtn'), difficultyEl = $('modeBtn');
const pauseBtn = $('pauseBtn'), boardPause = $('boardPause'), boardLoading = $('boardLoading');
const scoreEl = $('scoreVal'), progressEl = $('progressVal'), progressFill = $('progressFill');
const modeBadge = $('modeBadge'), dailyBtn = $('dailyBtn'), newGameBtn = $('newGameBtn'), scrim = $('scrim');
const cellEls = [], numBtns = {};

const ICON_PAUSE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>';
const ICON_PLAY = '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="7 4 20 12 7 20"/></svg>';

// ─── Hilfsfunktionen ───
const reducedMotion = () => !settings.animations || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
const fmt = s => { s = Math.max(0, s | 0); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + String(x).padStart(2, '0'); };
const dateKey = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const now = () => new Date();
const todayKey = () => dateKey(now());
const shiftKey = (key, days) => { const [y, m, d] = key.split('-').map(Number); return dateKey(new Date(y, m - 1, d + days)); };
const deDate = key => { if (!key) return ''; const [y, m, d] = key.split('-'); return `${d}.${m}.${y}`; };
const boxOf = (r, c) => Math.floor(r / 3) * 3 + Math.floor(c / 3);
const popcount = m => { let n = 0; while (m) { m &= m - 1; n++; } return n; };

function haptic(type) {
  if (!settings.haptic || !navigator.vibrate) return;
  try { navigator.vibrate({ tap: 8, note: 5, error: [35, 50, 35], win: [25, 40, 25, 40, 60], hint: [10, 30, 10] }[type] || 8); } catch (_) {}
}
function announce(msg, assertive) {
  const el = $(assertive ? 'liveAlert' : 'livePolite');
  el.textContent = ''; setTimeout(() => { el.textContent = msg; }, 30);
}
const toastLog = [];
function toast(msg, kind = '', ms = 2600) {
  if(toastLog.length>20) toastLog.shift(); toastLog.push(msg);
  const wrap = $('toasts');
  if (kind !== 'ach') wrap.querySelectorAll('.toast:not(.ach)').forEach(t => t.remove()); // neue Meldung ersetzt die alte
  while (wrap.children.length >= 2) wrap.firstChild.remove();
  const el = document.createElement('div');
  el.className = 'toast' + (kind ? ' ' + kind : '');
  el.textContent = msg;
  wrap.appendChild(el);
  announce(msg, kind === 'err');
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 280); }, ms);
}

// ─── Ton (WebAudio, keine Dateien; startet erst nach erster Geste) ───
const Sound = {
  ctx: null, unlocked: false, log: [],
  unlock() { this.unlocked = true; if (settings.sound) this.ensure(); },
  ensure() {
    if (!settings.sound || !this.unlocked) return null;
    try {
      if (!this.ctx) { const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return null; this.ctx = new AC(); }
      if (this.ctx.state === 'suspended') this.ctx.resume();
    } catch (_) { return null; }
    return this.ctx;
  },
  tone(ctx, f, t0, dur, type = 'sine', vol = .12, f2) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t0);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + .012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(ctx.destination); o.start(t0); o.stop(t0 + dur + .03);
  },
  play(name) {
    if (!settings.sound || !this.unlocked) return;
    this.log.push(name);
    const ctx = this.ensure(); if (!ctx) return;
    const t = ctx.currentTime + .01;
    try {
      switch (name) {
        case 'place': this.tone(ctx, 660, t, .09, 'sine', .09, 880); break;
        case 'note':  this.tone(ctx, 1200, t, .04, 'triangle', .04); break;
        case 'erase': this.tone(ctx, 420, t, .07, 'sine', .06, 300); break;
        case 'error': this.tone(ctx, 220, t, .18, 'square', .05, 150); this.tone(ctx, 180, t + .09, .18, 'square', .04, 120); break;
        case 'hint':  this.tone(ctx, 740, t, .12, 'sine', .08); this.tone(ctx, 988, t + .1, .16, 'sine', .08); break;
        case 'unit':  [784, 988, 1175].forEach((f, i) => this.tone(ctx, f, t + i * .06, .14, 'sine', .06)); break;
        case 'win':   [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(ctx, f, t + i * .11, .3, 'triangle', .09)); break;
        case 'ach':   [880, 1109, 1319].forEach((f, i) => this.tone(ctx, f, t + i * .08, .22, 'sine', .07)); break;
        case 'lose':  [392, 330, 262].forEach((f, i) => this.tone(ctx, f, t + i * .16, .3, 'triangle', .07)); break;
      }
    } catch (_) {}
  }
};
['pointerdown', 'keydown', 'touchstart'].forEach(ev => document.addEventListener(ev, () => Sound.unlock(), { capture: true, passive: true }));

// ─── Generator & Löser ───
function seededRandom(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
function hashString(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
let rng = Math.random;
function isValid(grid, r, c, num) {
  for (let i = 0; i < 9; i++) if (grid[r][i] === num || grid[i][c] === num) return false;
  const br = Math.floor(r / 3) * 3, bc = Math.floor(c / 3) * 3;
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (grid[br + i][bc + j] === num) return false;
  return true;
}
// Identisch zu v5 (damit Tagesrätsel für ein Datum gleich bleiben)
function fillGrid(grid) {
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
    if (grid[r][c] === 0) {
      const nums = [1, 2, 3, 4, 5, 6, 7, 8, 9];
      for (let i = nums.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [nums[i], nums[j]] = [nums[j], nums[i]]; }
      for (const num of nums) { if (isValid(grid, r, c, num)) { grid[r][c] = num; if (fillGrid(grid)) return true; grid[r][c] = 0; } }
      return false;
    }
  }
  return true;
}
// Schneller Lösungszähler (Bitmasken + kleinste Kandidatenzahl zuerst)
function countSolutions(grid, limit = 2) {
  const rows = new Int32Array(9), cols = new Int32Array(9), boxes = new Int32Array(9), empt = [];
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
    const v = grid[r][c];
    if (v) { const bit = 1 << v, b = boxOf(r, c); if ((rows[r] | cols[c] | boxes[b]) & bit) return 0; rows[r] |= bit; cols[c] |= bit; boxes[b] |= bit; }
    else empt.push(r * 9 + c);
  }
  let count = 0;
  const rec = n => {
    if (n === empt.length) { count++; return; }
    let best = n, bestMask = 0, bestCnt = 10;
    for (let k = n; k < empt.length; k++) {
      const p = empt[k], r = (p / 9) | 0, c = p % 9;
      const m = ~(rows[r] | cols[c] | boxes[boxOf(r, c)]) & 0x3FE, cnt = popcount(m);
      if (cnt < bestCnt) { bestCnt = cnt; best = k; bestMask = m; if (cnt <= 1) break; }
    }
    if (bestCnt === 0) return;
    const tmp = empt[n]; empt[n] = empt[best]; empt[best] = tmp;
    const p = empt[n], r = (p / 9) | 0, c = p % 9, b = boxOf(r, c);
    let m = bestMask;
    while (m && count < limit) {
      const bit = m & -m; m ^= bit;
      rows[r] |= bit; cols[c] |= bit; boxes[b] |= bit;
      rec(n + 1);
      rows[r] ^= bit; cols[c] ^= bit; boxes[b] ^= bit;
    }
    empt[best] = empt[n]; empt[n] = tmp;
  };
  rec(0);
  return count;
}
const yieldFrame = () => new Promise(res => setTimeout(res, 0));
// Erzeugt ein Rätsel. seedKey = Datum für Tagesrätsel (deterministisch, ohne Zeitlimit).
async function generatePuzzle(diff, seedKey, token, sync) {
  rng = seedKey ? seededRandom(hashString('sudoku-daily-' + seedKey)) : Math.random;
  const grid = Array.from({ length: 9 }, () => Array(9).fill(0));
  fillGrid(grid);
  const solution = grid.map(r => [...r]);
  const positions = [];
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) positions.push([r, c]);
  for (let i = positions.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [positions[i], positions[j]] = [positions[j], positions[i]]; }
  const target = DIFF[diff].remove;
  const t0 = performance.now(), deadline = seedKey ? Infinity : t0 + 2800;
  let removed = 0, lastYield = t0;
  for (const [r, c] of positions) {
    if (removed >= target) break;
    if (performance.now() > deadline) break;
    const backup = grid[r][c];
    if (backup === 0) continue;
    grid[r][c] = 0;
    if (countSolutions(grid, 2) === 1) removed++; else grid[r][c] = backup;
    if (!sync && performance.now() - lastYield > 20) {
      await yieldFrame(); lastYield = performance.now();
      if (token !== undefined && token !== genToken) return null;
    }
  }
  rng = Math.random;
  return { grid, solution, removed, ms: Math.round(performance.now() - t0) };
}
// ─── Modell ───
const newCell = () => ({ value: 0, notes: new Set(), given: false, error: false, hinted: false });
const createEmptyCells = () => Array.from({ length: 9 }, () => Array.from({ length: 9 }, newCell));
const cloneCells = cells => cells.map(row => row.map(c => ({ value: c.value, notes: new Set(c.notes), given: c.given, error: c.error, hinted: c.hinted })));
const solid = c => c.value && !c.error;
function solidGrid() { return G.cells.map(row => row.map(c => solid(c) ? c.value : 0)); }
function candMask(grid, r, c) {
  let used = 0; const br = Math.floor(r / 3) * 3, bc = Math.floor(c / 3) * 3;
  for (let i = 0; i < 9; i++) { used |= 1 << grid[r][i]; used |= 1 << grid[i][c]; }
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) used |= 1 << grid[br + i][bc + j];
  return ~used & 0x3FE;
}
const maskDigits = m => { const a = []; for (let d = 1; d <= 9; d++) if (m & (1 << d)) a.push(d); return a; };
const peersOf = (r, c) => { const out = []; const br = Math.floor(r / 3) * 3, bc = Math.floor(c / 3) * 3;
  for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) if (!(i === r && j === c) && (i === r || j === c || (i >= br && i < br + 3 && j >= bc && j < bc + 3))) out.push([i, j]);
  return out; };

function snapshot() { return { cells: cloneCells(G.cells), hintsLeft: G.hintsLeft, hintsUsed: G.hintsUsed, active: G.active ? { ...G.active } : null }; }
function pushHistory() {
  G.history.push(snapshot()); if (G.history.length > 200) G.history.shift();
  G.future = []; G.hintStage = null; clearHintMarks();
}

// ─── Darstellung ───
function buildBoard() {
  boardEl.innerHTML = '';
  const rows=Array.from({length:9},()=>{
    const row=document.createElement('div'); row.className='row';
    row.setAttribute('role','row'); boardEl.appendChild(row); return row;
  });
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
    const el = document.createElement('div');
    el.className = 'cell'; el.dataset.r = r; el.dataset.c = c; el.id = `cell-${r}-${c}`;
    el.setAttribute('role', 'gridcell');
    rows[r].appendChild(el); cellEls.push(el);
  }
  // Zeiger: Tippen wählt, Doppeltippen / langes Drücken schaltet Notizmodus
  let lpTimer = null, lpFired = false, lastTap = { t: 0, i: -1 };
  boardEl.addEventListener('pointerdown', e => {
    const el = e.target.closest('.cell'); if (!el) return;
    lpFired = false; clearTimeout(lpTimer);
    lpTimer = setTimeout(() => { lpFired = true; if (canPlay()) { selectCell(+el.dataset.r, +el.dataset.c); toggleNotesMode(true); haptic('note'); } }, 520);
  });
  const cancelLp = () => clearTimeout(lpTimer);
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => boardEl.addEventListener(t, cancelLp));
  boardEl.addEventListener('contextmenu', e => e.preventDefault());
  boardEl.addEventListener('click', e => {
    const el = e.target.closest('.cell'); if (!el) return;
    if (lpFired) { lpFired = false; return; }
    if (G.isPaused) { togglePause(); return; }
    if (G.isOver || G.generating) return;
    const i = +el.dataset.r * 9 + +el.dataset.c, t = performance.now();
    if (lastTap.i === i && t - lastTap.t < 320) { lastTap = { t: 0, i: -1 }; toggleNotesMode(true); haptic('note'); return; }
    lastTap = { t, i };
    haptic('tap');
    selectCell(+el.dataset.r, +el.dataset.c);
  });
}
function cellLabel(r, c) {
  const cell = G.cells[r][c];
  let s = `Zeile ${r + 1}, Spalte ${c + 1}: `;
  if (cell.value) s += cell.value + (cell.given ? ' (vorgegeben)' : cell.error ? ' (falsch)' : cell.hinted ? ' (Tipp)' : '');
  else if (cell.notes.size) s += 'leer, Notizen ' + [...cell.notes].sort().join(' ');
  else s += 'leer';
  return s;
}
function renderCell(r, c) {
  const cell = G.cells[r][c], el = cellEls[r * 9 + c];
  const keep = ['selected', 'peer', 'same', 'digit-focus', 'hint-target', 'hint-unit', 'pop', 'shake'].filter(k => el.classList.contains(k));
  el.className = 'cell'; keep.forEach(k => el.classList.add(k));
  if (cell.given) el.classList.add('given');
  else if (cell.hinted) el.classList.add('hinted', 'user');
  else if (cell.value) el.classList.add('user');
  if (cell.error && settings.showErrors) el.classList.add('error');
  if (cell.value) el.textContent = cell.value;
  else if (cell.notes.size) {
    let h = '<div class="notes" aria-hidden="true">';
    for (let n = 1; n <= 9; n++) h += `<span data-n="${n}">${cell.notes.has(n) ? n : ''}</span>`;
    el.innerHTML = h + '</div>';
  } else el.textContent = '';
  el.setAttribute('aria-label', cellLabel(r, c));
}
function renderAll() {
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) renderCell(r, c);
  updateHighlights(); updateNumpad(); updateLives(); updateHints(); updateProgress(); updateToolButtons();
}
function selectCell(r, c) {
  if (G.isPaused || G.generating) return;
  if(G.hintStage && (r!==G.hintStage.r || c!==G.hintStage.c)){G.hintStage=null;clearHintMarks();}
  G.active = { r, c };
  boardEl.setAttribute('aria-activedescendant', `cell-${r}-${c}`);
  updateHighlights(); updateNumpad(); updateToolButtons();
}
function updateHighlights() {
  const a = G.active;
  if(a) boardEl.setAttribute('aria-activedescendant','cell-'+a.r+'-'+a.c);
  else boardEl.removeAttribute('aria-activedescendant');
  const val = a && !G.isPaused ? G.cells[a.r][a.c].value : 0;
  const hl = G.focusDigit || (settings.highlightSame && val && !G.cells[a.r][a.c].error ? val : 0);
  for (let i = 0; i < 9; i++) for (let j = 0; j < 9; j++) {
    const el = cellEls[i * 9 + j], cell = G.cells[i][j];
    el.setAttribute('aria-selected',String(!!a && i===a.r && j===a.c && !G.isPaused));
    el.classList.remove('selected', 'peer', 'same', 'digit-focus');
    if (!G.isPaused) {
      if (a && !(i === a.r && j === a.c) && (i === a.r || j === a.c || boxOf(i, j) === boxOf(a.r, a.c))) el.classList.add('peer');
      if (hl && cell.value === hl && !cell.error) el.classList.add(G.focusDigit ? 'digit-focus' : 'same');
    }
    const notes = el.firstElementChild;
    if (notes && notes.classList.contains('notes')) for (const sp of notes.children) sp.classList.toggle('hl', !!hl && !G.isPaused && +sp.dataset.n === hl && cell.notes.has(hl));
  }
  if (a && !G.isPaused) cellEls[a.r * 9 + a.c].classList.add('selected');
}
function updateProgress() {
  let filled = 0;
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) if (solid(G.cells[r][c])) filled++;
  progressEl.textContent = `${filled}/81`;
  progressFill.style.width = `${(filled / 81) * 100}%`;
}
function updateLives() {
  heartsEl.querySelectorAll('.heart').forEach((h, i) => h.classList.toggle('lost', i >= G.lives));
  heartsEl.setAttribute('aria-label', `${G.lives} von 3 Leben`);
}
function updateHints() {
  hintsEl.textContent = G.hintsLeft;
  hintBtn.disabled = G.hintsLeft <= 0 || !canPlay();
  hintBtn.setAttribute('aria-label', `Tipp, noch ${G.hintsLeft}`);
  hintBtn.classList.toggle('armed', !!G.hintStage);
}
function updateToolButtons() {
  const play = canPlay();
  pauseBtn.disabled=G.isOver || G.generating;
  undoBtn.disabled = !play || G.history.length === 0;
  redoBtn.disabled = !play || G.future.length === 0;
  const cell = G.active ? G.cells[G.active.r][G.active.c] : null;
  eraseBtn.disabled = !play || !cell || cell.given || (!cell.value && !cell.notes.size);
  fillBtn.disabled = !play;
  notesBtn.disabled = !play;
  notesBtn.classList.toggle('on', G.notesMode);
  notesBtn.setAttribute('aria-pressed', String(G.notesMode));
  $('notesState').textContent = G.notesMode ? 'AN' : 'AUS';
  numpadEl.classList.toggle('notes-on', G.notesMode);
  updateModeBadge();
  updateHints();
}
function canPlay() { return !G.isOver && !G.isPaused && !G.generating; }

// ─── Ziffernblock ───
function buildNumpad() {
  numpadEl.innerHTML = '';
  for (let d = 1; d <= 9; d++) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'num'; b.dataset.d = d;
    b.innerHTML = `${d}<span class="c" id="count-${d}"></span>`;
    let lp = null, fired = false;
    b.addEventListener('pointerdown', e => {
      e.preventDefault(); fired = false; clearTimeout(lp);
      lp = setTimeout(() => { fired = true; toggleFocusDigit(d); haptic('note'); }, 450);
    });
    const cancel = () => clearTimeout(lp);
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => b.addEventListener(t, cancel));
    b.addEventListener('contextmenu', e => e.preventDefault());
    b.addEventListener('click', e => { e.preventDefault(); if (fired) { fired = false; return; } input(d); });
    numBtns[d] = b; numpadEl.appendChild(b);
  }
}
function countRemaining(n) {
  let placed = 0;
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) if (G.cells[r][c].value === n && !G.cells[r][c].error) placed++;
  return 9 - placed;
}
function updateNumpad() {
  numpadEl.classList.toggle('hide-counts', !settings.showCounts);
  const cell = G.active ? G.cells[G.active.r][G.active.c] : null;
  const inactive = !canPlay() || !cell || !!solid(cell);
  for (let d = 1; d <= 9; d++) {
    const left = countRemaining(d), b = numBtns[d];
    $(`count-${d}`).textContent = left > 0 ? left : '✓';
    b.classList.toggle('done', left <= 0);
    b.disabled=!canPlay();
    b.classList.toggle('focus', G.focusDigit === d);
    b.setAttribute('aria-disabled', String(inactive));
    b.setAttribute('aria-label', `${d}${left > 0 ? `, noch ${left}` : ', vollständig'}`);
  }
}
function toggleFocusDigit(d) {
  G.focusDigit = G.focusDigit === d ? 0 : d;
  updateHighlights(); updateNumpad();
  if (G.focusDigit) toast(`Alle ${d} hervorgehoben · nochmal lange drücken zum Beenden`, '', 1800);
}

// ─── Eingabe ───
function shakeCell(r, c) {
  const el = cellEls[r * 9 + c]; el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
  setTimeout(() => el.classList.remove('shake'), 400);
}
function toggleNotesMode(showToast) {
  if (!canPlay()) return;
  G.notesMode = !G.notesMode;
  updateToolButtons(); updateNumpad();
  if (showToast) toast(G.notesMode ? 'Notizmodus an' : 'Notizmodus aus', '', 1300);
  else announce(G.notesMode ? 'Notizmodus an' : 'Notizmodus aus');
  save();
}
function clearPeerNotes(num, r, c) {
  let n = 0;
  for (const [i, j] of peersOf(r, c)) if (G.cells[i][j].notes.delete(num)) { renderCell(i, j); n++; }
  return n;
}
function afterChange(r, c) {
  renderCell(r, c); updateHighlights(); updateNumpad(); updateProgress(); updateToolButtons(); updateScoreLive(); save();
}
function erase() {
  if (!canPlay() || !G.active) return;
  const { r, c } = G.active, cell = G.cells[r][c];
  if (cell.given) { shakeCell(r, c); return; }
  if (!cell.value && !cell.notes.size) return;
  pushHistory();
  cell.value = 0; cell.notes.clear(); cell.error = false; cell.hinted = false;
  haptic('tap'); Sound.play('erase');
  afterChange(r, c);
}
function input(key) {
  if (key === 0 || key === '⌫') return erase();
  if (!canPlay() || !G.active) return;
  const num = parseInt(key, 10); if (!(num >= 1 && num <= 9)) return;
  const { r, c } = G.active, cell = G.cells[r][c];
  if (cell.given) { shakeCell(r, c); announce('Vorgegebene Zahl kann nicht geändert werden'); return; }

  if (G.notesMode) {
    if (solid(cell)) { shakeCell(r, c); announce('Zelle ist bereits richtig gefüllt'); return; }
    pushHistory();
    if (cell.value) { cell.value = 0; cell.error = false; cell.hinted = false; }
    if (cell.notes.has(num)) cell.notes.delete(num); else cell.notes.add(num);
    haptic('note'); Sound.play('note');
    afterChange(r, c);
    return;
  }
  if (cell.value === num) return; // gleiche Zahl: nichts tun (kein doppelter Lebensverlust)
  if (solid(cell)) { shakeCell(r, c); return; } // richtige Zahl wird nicht überschrieben
  pushHistory();
  cell.notes.clear(); cell.value = num; cell.hinted = false;
  if (num !== G.solution[r][c]) {
    cell.error = true; G.lives--; G.mistakes++;
    haptic('error'); Sound.play('error');
    heartsEl.classList.remove('bump'); void heartsEl.offsetWidth; heartsEl.classList.add('bump');
    updateLives();
    afterChange(r, c);
    shakeCell(r, c);
    if (G.lives <= 0) { lose(); }
    else announce(`Falsch: ${num} passt nicht in Zeile ${r + 1}, Spalte ${c + 1}. Noch ${G.lives} ${G.lives === 1 ? 'Leben' : 'Leben'}.`, true);
    return;
  }
  cell.error = false;
  if (settings.autoClearNotes) clearPeerNotes(num, r, c);
  haptic('tap'); Sound.play('place');
  const el = cellEls[r * 9 + c]; el.classList.add('pop'); setTimeout(() => el.classList.remove('pop'), 260);
  afterChange(r, c);
  checkUnitComplete(r, c);
  checkWin();
}
function fillNotes() {
  if (!canPlay()) return;
  const grid = solidGrid(); let n = 0;
  pushHistory();
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
    const cell = G.cells[r][c]; if (cell.value) continue;
    cell.notes = new Set(maskDigits(candMask(grid, r, c))); n++;
  }
  renderAll(); save();
  Sound.play('note');
  toast(n ? `Notizen ausgefüllt · ${n} Zellen` : 'Keine leeren Zellen');
}
// entfernt Notizen, die einer gesetzten Zahl widersprechen
function cleanNotes() {
  const grid = solidGrid(); let n = 0;
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) {
    const cell = G.cells[r][c]; if (cell.value || !cell.notes.size) continue;
    const m = candMask(grid, r, c);
    for (const d of [...cell.notes]) if (!(m & (1 << d))) { cell.notes.delete(d); n++; }
  }
  return n;
}
function undo() {
  if (!canPlay() || !G.history.length) return;
  G.future.push(snapshot());
  const prev = G.history.pop();
  G.cells = prev.cells; G.hintsLeft = prev.hintsLeft; G.hintsUsed = prev.hintsUsed;
  // Leben werden bewusst nicht zurückgegeben
  if (prev.active) G.active = prev.active;
  G.hintStage = null; clearHintMarks();
  renderAll(); haptic('tap'); updateScoreLive(); save();
  announce('Rückgängig');
}
function redo() {
  if (!canPlay() || !G.future.length) return;
  G.history.push(snapshot());
  const nxt = G.future.pop();
  G.cells = nxt.cells; G.hintsLeft = nxt.hintsLeft; G.hintsUsed = nxt.hintsUsed;
  G.hintStage=null;clearHintMarks();
  if (nxt.active) G.active = nxt.active;
  renderAll(); haptic('tap'); updateScoreLive(); save();
  announce('Wiederholt');
  if (isBoardComplete()) checkWin();
}
// ─── Tipps (gestuft) ───
const UNIT_NAME = { row: 'Zeile', col: 'Spalte', box: 'Block' };
function unitCells(type, idx) {
  const out = [];
  for (let k = 0; k < 9; k++) {
    if (type === 'row') out.push([idx, k]);
    else if (type === 'col') out.push([k, idx]);
    else out.push([Math.floor(idx / 3) * 3 + Math.floor(k / 3), (idx % 3) * 3 + (k % 3)]);
  }
  return out;
}
// Sucht eine Zelle mit eindeutigem Schritt; bevorzugt die gewählte Zelle, sonst die nächstgelegene
function findStep(prefer) {
  const grid = solidGrid(), masks = [];
  for (let r = 0; r < 9; r++) { masks.push([]); for (let c = 0; c < 9; c++) masks[r].push(grid[r][c] ? 0 : candMask(grid, r, c)); }
  const hidden = [];
  for (const type of ['box', 'row', 'col']) for (let idx = 0; idx < 9; idx++) {
    const cells = unitCells(type, idx);
    for (let d = 1; d <= 9; d++) {
      if (cells.some(([r, c]) => grid[r][c] === d)) continue;
      const spots = cells.filter(([r, c]) => masks[r][c] & (1 << d));
      if (spots.length === 1) hidden.push({ r: spots[0][0], c: spots[0][1], d, type, idx });
    }
  }
  const naked = [];
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) if (!grid[r][c] && popcount(masks[r][c]) === 1)
    naked.push({ r, c, d: maskDigits(masks[r][c])[0], type: 'cell', idx: r * 9 + c });
  const dist = s => prefer ? Math.abs(s.r - prefer.r) + Math.abs(s.c - prefer.c) : s.r * 9 + s.c;
  const at = s => prefer && s.r === prefer.r && s.c === prefer.c;
  const pick = list => list.slice().sort((a, b) => dist(a) - dist(b))[0];
  const step = naked.find(at) || hidden.find(at) || pick(naked) || pick(hidden);
  if (step && step.d === G.solution[step.r][step.c]) return step;
  // kein einfacher Schritt: Zelle mit den wenigsten Kandidaten
  let best = null;
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) if (!grid[r][c]) {
    const n = popcount(masks[r][c]);
    const score = (at({ r, c }) ? -100 : 0) + n * 10 + dist({ r, c }) * .01;
    if (!best || score < best.score) best = { r, c, d: G.solution[r][c], type: 'reveal', n, score };
  }
  return best;
}
function clearHintMarks() { cellEls.forEach(el => el.classList.remove('hint-target', 'hint-unit')); }
function markHint(step) {
  clearHintMarks();
  if (step.type === 'row' || step.type === 'col' || step.type === 'box')
    unitCells(step.type, step.idx).forEach(([r, c]) => cellEls[r * 9 + c].classList.add('hint-unit'));
  cellEls[step.r * 9 + step.c].classList.add('hint-target');
}
function stepText(step, placed) {
  const pos = `Zeile ${step.r + 1}, Spalte ${step.c + 1}`;
  if (step.type === 'cell') return placed ? `Einzige Möglichkeit in Zelle: In ${pos} passt nur die ${step.d}.` : `Tipp: In dieser Zelle passt nur noch eine Zahl. Nochmal „Tipp“ zum Eintragen.`;
  if (step.type === 'reveal') return placed ? `Aufgedeckt: In ${pos} gehört die ${step.d} (kein einfacher Schritt, ${step.n} Kandidaten).` : `Kein einfacher Schritt – diese Zelle hat die wenigsten Möglichkeiten (${step.n}). Nochmal „Tipp“ deckt sie auf.`;
  const unit = `${UNIT_NAME[step.type]} ${step.idx + 1}`;
  return placed ? `Einzige Möglichkeit in ${UNIT_NAME[step.type]}: Die ${step.d} passt in ${unit} nur hier (${pos}).` : `Tipp: Schau dir ${unit} an – die ${step.d} hat dort nur einen Platz. Nochmal „Tipp“ zum Eintragen.`;
}
function giveHint() {
  if (!canPlay()) return;
  if (G.hintsLeft <= 0) { toast('Keine Tipps mehr übrig'); return; }
  // 0) Fehler zuerst zeigen (kostenlos)
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) if (G.cells[r][c].error) {
    selectCell(r, c); shakeCell(r, c);
    toast(`Hier stimmt etwas nicht: Die ${G.cells[r][c].value} in Zeile ${r + 1}, Spalte ${c + 1} ist falsch.`, '', 3200);
    return;
  }
  const st = G.hintStage;
  if (st && !G.cells[st.r][st.c].value) {
    // 2) Eintragen mit Erklärung
    pushHistory();
    const cell = G.cells[st.r][st.c];
    cell.value = st.d; cell.notes.clear(); cell.error = false; cell.hinted = true;
    G.hintsLeft--; G.hintsUsed++;
    if (settings.autoClearNotes) clearPeerNotes(st.d, st.r, st.c);
    G.active = { r: st.r, c: st.c };
    haptic('hint'); Sound.play('hint');
    toast(stepText(st, true), '', 4200);
    afterChange(st.r, st.c);
    checkUnitComplete(st.r, st.c);
    checkWin();
    return;
  }
  // 1) Zelle zeigen (kostenlos)
  const step = findStep(G.active);
  if (!step) return;
  G.hintStage = step;
  selectCell(step.r, step.c);
  markHint(step);
  Sound.play('note');
  toast(stepText(step, false), '', 4200);
  updateHints();
}

// ─── Einheiten / Sieg ───
const isCellOk = (r, c) => { const x = G.cells[r][c]; return x.value && !x.error && x.value === G.solution[r][c]; };
const unitDone = (type, idx) => unitCells(type, idx).every(([r, c]) => isCellOk(r, c));
function isBoardComplete() { for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) if (!isCellOk(r, c)) return false; return true; }
function spawnUnitFlash(type, idx) {
  if (reducedMotion()) return;
  const el = document.createElement('div'), s = 100 / 9;
  el.className = 'unit-flash' + (type === 'all' ? ' board-all' : '');
  if (type === 'row') Object.assign(el.style, { left: 0, width: '100%', top: idx * s + '%', height: s + '%' });
  if (type === 'col') Object.assign(el.style, { top: 0, height: '100%', left: idx * s + '%', width: s + '%' });
  if (type === 'box') Object.assign(el.style, { left: (idx % 3) * 3 * s + '%', top: Math.floor(idx / 3) * 3 * s + '%', width: 3 * s + '%', height: 3 * s + '%' });
  $('boardWrap').appendChild(el);
  setTimeout(() => el.remove(), type === 'all' ? 1100 : 800);
}
function checkUnitComplete(r, c) {
  if (!isCellOk(r, c)) return;
  if (isBoardComplete()) { spawnUnitFlash('all'); return; }
  let any = false;
  if (unitDone('row', r)) { spawnUnitFlash('row', r); any = true; }
  if (unitDone('col', c)) { spawnUnitFlash('col', c); any = true; }
  if (unitDone('box', boxOf(r, c))) { spawnUnitFlash('box', boxOf(r, c)); any = true; }
  if (any) { haptic('tap'); Sound.play('unit'); }
}
function calcScore() {
  const d = DIFF[G.diff] || DIFF.medium;
  const timePenalty = Math.min(700, G.seconds * (G.diff === 'expert' ? 1.2 : 1.6));
  return Math.max(50, Math.round(1000 * d.mult - timePenalty - G.hintsUsed * 80 + G.lives * 60 + (G.isDaily ? 150 : 0)));
}
function updateScoreLive() { if (G.isOver) return; G.score = calcScore(); scoreEl.textContent = G.score; }

function checkWin() {
  if (G.isOver || !isBoardComplete()) return;
  G.isOver = true; G.won = true; G.notesMode = false; G.focusDigit = 0;
  stopTimer();
  G.score = calcScore(); scoreEl.textContent = G.score;
  const today = todayKey();
  stats.won = (stats.won || 0) + 1;
  stats.totalScore = (stats.totalScore || 0) + G.score;
  if (!stats.bestScore || G.score > stats.bestScore) stats.bestScore = G.score;
  stats.best = stats.best || {};
  const newBest = !stats.best[G.diff] || G.seconds < stats.best[G.diff];
  if (newBest) stats.best[G.diff] = G.seconds;
  if (stats.lastWinDate !== today) {
    stats.streak = stats.lastWinDate === shiftKey(today, -1) ? (stats.streak || 0) + 1 : 1;
    stats.lastWinDate = today;
    if (stats.streak > (stats.bestStreak || 0)) stats.bestStreak = stats.streak;
  }
  if (!extra.winDays.includes(today)) extra.winDays.push(today);
  if (G.isDaily && G.dailyKey) {
    const prev = extra.dailyWins[G.dailyKey];
    if (!prev || G.seconds < prev.t) extra.dailyWins[G.dailyKey] = { t: G.seconds, score: G.score, lives: G.lives, hints: G.hintsUsed };
  }
  G.lastResult = { won: true, seconds: G.seconds, score: G.score, lives: G.lives, hints: G.hintsUsed, mistakes: G.mistakes, diff: G.diff, daily: G.isDaily, dailyKey: G.dailyKey, streak: stats.streak, newBest };
  saveStats();
  const unlocked = checkAchievements({ game: G.lastResult });
  saveExtra();
  save();
  renderAll();
  updateDailyBtn();
  haptic('win');
  const token=genToken; setTimeout(() => { if(token===genToken){ Sound.play('win'); showResult(unlocked); } }, reducedMotion() ? 150 : 1000);
}
function lose() {
  G.isOver = true; G.won = false; stopTimer();updateDailyBtn();
  G.lastResult = { won: false, seconds: G.seconds, diff: G.diff, daily: G.isDaily };
  save(); renderAll();
  announce('Alle Leben verloren. Spiel vorbei.', true);
  const token=genToken; setTimeout(() => { if(token===genToken){ Sound.play('lose'); showResult([]); } }, 450);
}
function showResult(unlocked) {
  const R = G.lastResult || { won: G.won, seconds: G.seconds, score: G.score, lives: G.lives, hints: G.hintsUsed, diff: G.diff };
  $('playAgainBtn').textContent=G.isDaily && unfinished(CLASSIC)?'Klassisch fortsetzen':'Neues Spiel';
  const title = $('resultTitle');
  title.textContent = R.won ? (R.daily ? 'Tagesrätsel gelöst!' : 'Gelöst!') : 'Verloren';
  title.className = R.won ? 'won' : 'lost';
  $('resultScore').hidden = !R.won;
  $('shareBtn').hidden = !R.won;
  if (R.won) {
    $('resultScore').innerHTML = `${R.score}<small>Punkte</small>`;
    $('resultChips').innerHTML = `<span>⏱ ${fmt(R.seconds)}</span><span>${DIFF[R.diff].label}</span><span>💡 ${R.hints} ${R.hints === 1 ? 'Tipp' : 'Tipps'}</span><span>❤️ ${R.lives}</span>` + (stats.streak ? `<span>🔥 Serie ${stats.streak}</span>` : '');
    $('resultMessage').textContent = R.newBest ? `Neue Bestzeit für ${DIFF[R.diff].label}!` : (R.daily ? `Tagesrätsel vom ${deDate(R.dailyKey)} in ${fmt(R.seconds)} geschafft.` : `Hervorragend – gelöst in ${fmt(R.seconds)}.`);
  } else {
    $('resultChips').innerHTML = `<span>⏱ ${fmt(R.seconds)}</span><span>Fortschritt ${progressEl.textContent}</span>`;
    $('resultMessage').textContent = 'Du hast alle Leben verloren. Versuch es noch einmal!';
  }
  $('resultAch').innerHTML = (unlocked || []).map(a => `<div class="ach"><span class="ico">${a.ico}</span><div><b>Neuer Erfolg: ${a.name}</b><small>${a.desc}</small></div></div>`).join('');
  const dw = !!extra.dailyWins[todayKey()];
  $('resultDailyBtn').textContent = dw ? 'Tagesrätsel ✓' : 'Tagesrätsel';
  openSheet('resultSheet');
  announce(R.won ? `Gelöst in ${fmt(R.seconds)} mit ${R.score} Punkten.` : 'Verloren.', true);
  if (R.won) { spawnConfetti(); (unlocked || []).forEach((a, i) => setTimeout(() => { toast(`🏅 Erfolg freigeschaltet: ${a.name}`, 'ach', 3000); Sound.play('ach'); }, 500 + i * 700)); }
}

// ─── Konfetti (Canvas, max. 120 Partikel) ───
const FX = { parts: [], running: false, maxSeen: 0 };
function spawnConfetti() {
  if (reducedMotion()) return;
  const cv = $('fx'), ctx = cv.getContext('2d'), dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const colors = ['#10776b', '#6dc2ae', '#9bd7ae', '#e9b765', '#ed7957', '#d0c1a2'];
  for (let i = 0; i < 120 && FX.parts.length < 120; i++) FX.parts.push({
    x: innerWidth / 2 + (Math.random() - .5) * innerWidth * .4, y: innerHeight * .35,
    vx: (Math.random() - .5) * 12, vy: -Math.random() * 12 - 4, s: 4 + Math.random() * 6, a: Math.random() * 6, va: (Math.random() - .5) * .4,
    c: colors[i % colors.length], life: 0, max: 90 + Math.random() * 60 });
  FX.maxSeen = Math.max(FX.maxSeen, FX.parts.length);
  if (FX.running) return; FX.running = true;
  const step = () => {
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    FX.parts = FX.parts.filter(p => p.life < p.max && p.y < innerHeight + 20);
    for (const p of FX.parts) {
      p.life++; p.vy += .32; p.vx *= .99; p.x += p.vx; p.y += p.vy; p.a += p.va;
      ctx.save(); ctx.globalAlpha = Math.max(0, 1 - p.life / p.max); ctx.translate(p.x, p.y); ctx.rotate(p.a);
      ctx.fillStyle = p.c; ctx.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); ctx.restore();
    }
    if (FX.parts.length) requestAnimationFrame(step); else { FX.running = false; ctx.clearRect(0, 0, innerWidth, innerHeight); }
  };
  requestAnimationFrame(step);
}

// ─── Erfolge ───
function checkAchievements(ctx = {}) {
  const g = ctx.game, got = [];
  const has = id => !!extra.achievements[id];
  const unlock = id => { if (!has(id)) { extra.achievements[id] = todayKey(); got.push(ACH.find(a => a.id === id)); } };
  const best = stats.best || {};
  if ((stats.won || 0) >= 1) unlock('first_win');
  if ((stats.won || 0) >= 10) unlock('wins_10');
  if ((stats.won || 0) >= 50) unlock('wins_50');
  if ((stats.bestStreak || 0) >= 3) unlock('streak_3');
  if ((stats.bestStreak || 0) >= 7) unlock('streak_7');
  if (Object.keys(extra.dailyWins).length) unlock('daily_win');
  if (best.hard) unlock('hard_win');
  if (best.expert) unlock('expert_win');
  if (best.easy && best.easy < 180) unlock('fast_easy');
  if (best.medium && best.medium < 300) unlock('fast_medium');
  if (g && g.won) {
    if (g.hints === 0) unlock('no_hint');
    if (g.mistakes === 0) unlock('flawless');
    if (g.diff === 'expert' && g.hints === 0 && g.mistakes === 0) unlock('perfect_exp');
  }
  return ctx.silent ? [] : got;
}

// ─── Spielablauf ───
let genToken = 0;
function setLoading(on) {
  G.generating = on;
  boardLoading.classList.toggle('show', on);
  difficultyEl.disabled = dailyBtn.disabled = newGameBtn.disabled = on;
  pauseBtn.disabled = on || G.isOver;
  updateToolButtons(); updateNumpad();
}
function inProgress() { return !G.isOver && !G.generating && G.solution.length && (G.seconds > 5 || G.history.length > 0 || G.cells.flat().some(c=>!c.given && (c.value || c.notes.size))); }
async function newGame(opts = {}) {
  const daily = !!opts.daily;
  const diff = daily ? 'medium' : (opts.diff || G.diff);
  if (!opts.force && !daily && (G.isDaily ? unfinished(CLASSIC) : inProgress())) {
    const ok = await showConfirm('Neues Spiel starten?', 'Dein bisheriges klassisches Spiel wird ersetzt.', 'Neues Spiel');
    if (!ok) { updateModeBadge(); return false; }
  }
  closeAllSheets();
  const token = ++genToken;
  if (!G.generating && G.solution.length) save();
  stopTimer();
  Object.assign(G, { lives: 3, isOver: false, won: false, isPaused: false, seconds: 0, history: [], future: [], active: null,
    notesMode: false, isDaily: daily, dailyKey: daily ? todayKey() : '', diff, score: 0, hintsUsed: 0, mistakes: 0,
    hintsLeft: DIFF[diff].hints, hintStage: null, focusDigit: 0, lastResult: null });
  clearHintMarks();
  updateModeBadge();
  timerEl.textContent = '00:00'; scoreEl.textContent = '0';
  updatePauseUI();
  setLoading(true);
  $('loadingSub').textContent = daily ? `Tagesrätsel vom ${deDate(G.dailyKey)}` : `${DIFF[diff].label} · eindeutige Lösung wird geprüft`;
  await new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));
  let res = null;
  try { res = await generatePuzzle(diff, daily ? G.dailyKey : '', token); }
  catch (err) { console.warn('Generator-Fehler', err); }
  if (token !== genToken) return false; // überholt
  if (!res) res = await generatePuzzle('easy', '', undefined, true); // Notfall: leichtes, trotzdem eindeutiges Rätsel
  G.solution = res.solution;
  G.cells = createEmptyCells();
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) if (res.grid[r][c]) { G.cells[r][c].value = res.grid[r][c]; G.cells[r][c].given = true; }
  G.lastGen = { ms: res.ms, removed: res.removed };
  stats.played = (stats.played || 0) + 1; saveStats();
  setLoading(false);
  if (settings.autoNotesOnStart) {
    const grid = solidGrid();
    for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) if (!G.cells[r][c].value) G.cells[r][c].notes = new Set(maskDigits(candMask(grid, r, c)));
  }
  renderAll();
  chooseCell();
  updateScoreLive(); startTimer(); save(); updateDailyBtn();
  announce(daily ? 'Tagesrätsel gestartet' : `Neues Spiel: ${DIFF[diff].label}`);
  return true;
}
function chooseCell() {
  if (G.active) return selectCell(G.active.r,G.active.c);
  const cells = G.cells.flat();
  let pick = -1;
  for(let k=0;k<=40;k++) {
    pick=[40+k,40-k].find(i=>!cells[i].value || cells[i].error);
    if(pick !== undefined) break;
  }
  if (pick !== undefined) selectCell(Math.floor(pick/9),pick%9);
}
function updateModeBadge(){
  modeBadge.textContent = G.isDaily ? 'Tagesrätsel' : DIFF[G.diff].label;
  difficultyEl.classList.toggle('daily-mode',G.isDaily);
  difficultyEl.setAttribute('aria-label',modeBadge.textContent+' · Schwierigkeit wählen');
}
function updateDailyBtn(){
  const t=todayKey(), w=extra.dailyWins[t], active=G.isDaily && G.dailyKey===t && !G.isOver;
  dailyBtn.classList.toggle('won',!!w && !active);
  dailyBtn.classList.toggle('active',active);
  $('dailyLabel').textContent=active?'Klassisch':w?'Tagesrätsel ✓':'Tagesrätsel';
  dailyBtn.title=active?'Zurück zum klassischen Spiel':w?'Heute gelöst in '+fmt(w.t):'Tagesrätsel';
  dailyBtn.setAttribute('aria-label',dailyBtn.title);
  dailyBtn.querySelector('svg').innerHTML=active?'<path d="M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z"/>':calendarArt;
}
const calendarArt=dailyBtn.querySelector('svg').innerHTML;
function unfinished(key){
  const s=store.json(key,null);
  return validSave(s) && !s.isOver && (!s.isDaily || s.dailyKey===todayKey()) ? s : null;
}
function restore(s){
  closeAllSheets();
  stopTimer(); ++genToken;
  G.active=null; G.hintStage=null; G.focusDigit=0; G.lastResult=null;
  load(s); clearHintMarks();
  updateModeBadge(); updateDailyBtn();
  timerEl.textContent=fmt(G.seconds);
  updatePauseUI(); renderAll(); updateScoreLive();
  if (!G.isPaused) {chooseCell(); startTimer();}
  save();
}
function switchMode(daily){
  if(G.generating) return;
  save();
  const saved=unfinished(daily?DAILY:CLASSIC);
  if(saved){restore(saved);return true;}
  return newGame({daily,force:true});
}
async function startDaily(){
  if(G.generating) return;
  const t=todayKey(), w=extra.dailyWins[t];
  if (G.isDaily && G.dailyKey===t && !G.isOver){closeAllSheets();if(G.isPaused)togglePause(false);return;}
  if (w && !unfinished(DAILY) && !await showConfirm('Heute schon gelöst', 'Deine Bestzeit beträgt '+fmt(w.t)+'. Möchtest du das Tagesrätsel noch einmal spielen?', 'Nochmal spielen')) return;
  return switchMode(true);
}
function openLevels() {
  if(G.generating) return;
  $('backClassic').hidden=!G.isDaily;
  $('backClassic').textContent=unfinished(CLASSIC)?'Klassisches Spiel fortsetzen':'Zum klassischen Spiel';
  $('levelInfo').textContent='Wähle die Schwierigkeit für dein klassisches Sudoku.';
  $('levels').innerHTML=Object.entries(DIFF).map(([key,d],i)=> {
    const bars=[0,1,2,3].map(n=>'<i style="height:'+(6+n*4)+'px;opacity:'+(n<=i?1:.2)+'"></i>').join('');
    return '<button data-level="'+key+'" class="'+(!G.isDaily && key===G.diff?'current':'')+'"><b aria-hidden="true">'+bars+'</b>'+d.label+'<small>'+d.hints+(d.hints===1?' Tipp':' Tipps')+'</small></button>';
  }).join('');
  openSheet('levelSheet');
}
$('levels').addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(b) newGame({diff:b.dataset.level});
});
$('backClassic').addEventListener('click',()=>switchMode(false));

// ─── Timer & Pause ───
let timerId = null;
function startTimer() {
  clearInterval(timerId);
  timerId = setInterval(() => {
    if (G.isOver || G.isPaused || G.generating || sheetStack.length || document.hidden) return;
    G.seconds++; timerEl.textContent = fmt(G.seconds);
    if (G.seconds % 2 === 0) updateScoreLive();
    if (G.seconds % 10 === 0) save();
  }, 1000);
}
function stopTimer() { clearInterval(timerId); timerId = null; }
function updatePauseUI() {
  boardEl.inert=G.isPaused;
  boardPause.tabIndex=G.isPaused?0:-1;
  boardPause.classList.toggle('show', G.isPaused);
  pauseBtn.innerHTML = G.isPaused ? ICON_PLAY : ICON_PAUSE;
  pauseBtn.classList.toggle('on', G.isPaused);
  pauseBtn.setAttribute('aria-pressed', String(G.isPaused));
  pauseBtn.setAttribute('aria-label', G.isPaused ? 'Fortsetzen' : 'Pause');
  pauseBtn.title = G.isPaused ? 'Fortsetzen (P)' : 'Pause (P)';
}
function togglePause(force) {
  if (G.isOver || G.generating) return;
  const next = typeof force === 'boolean' ? force : !G.isPaused;
  if (next === G.isPaused) return;
  G.isPaused = next;
  if (G.isPaused) stopTimer(); else startTimer();
  updatePauseUI(); updateHighlights(); updateNumpad(); updateToolButtons();
  save();
  announce(G.isPaused ? 'Pausiert' : 'Fortgesetzt');
  if (!G.isPaused) { chooseCell(); boardEl.focus({ preventScroll: true }); }
}
document.addEventListener('visibilitychange', () => {
  if(!document.hidden) updateDailyBtn();
  if (document.hidden) { if (!G.isOver && !G.generating && G.solution.length && !G.isPaused) { togglePause(true); G.autoPaused = true; } save(); }
});
window.addEventListener('pagehide', () => save());

// ─── Speichern / Laden (v6, liest v5) ───
function serializeCells(cells) { return cells.map(row => row.map(c => ({ value: c.value, notes: [...c.notes], given: c.given, error: c.error, hinted: c.hinted }))); }
function save() {
  if (G.generating || !G.cells.length || !G.solution.length) return;
  const compact = ({cells,hintsLeft,hintsUsed,active})=>({
    board:cells.flat().map(c=>c.value | (c.hinted?16:0) | [...c.notes].reduce((mask,n)=>mask|(16<<n),0)),
    hintsLeft,hintsUsed,active
  });
  const state = {
    active:G.active, history:G.history.slice(-40).map(compact), future:G.future.slice(-40).map(compact),
    v: SAVE_VERSION, solution: G.solution, cells: serializeCells(G.cells),
    lives: G.lives, hintsLeft: G.hintsLeft, isOver: G.isOver, seconds: G.seconds,
    difficulty: G.diff, notesMode: G.notesMode, isPaused: G.isPaused, isDaily: G.isDaily, dailyKey: G.dailyKey, score: G.score,
    // neu in v6
    hintsUsed: G.hintsUsed, mistakes: G.mistakes, won: G.won, savedAt: Date.now()
  };
  const raw=JSON.stringify(state);
  const slot=store.set(G.isDaily?DAILY:CLASSIC,raw);
  if((!store.set(KEYS.save,raw) || !slot) && !storageWarning){
    storageWarning=true; toast('Speicher nicht verfügbar. Dein Spiel bleibt nur bis zum Schließen erhalten.','err',6000);
  }
}
function validSave(s) {
  if (!s || !Array.isArray(s.solution) || !Array.isArray(s.cells) || s.solution.length !== 9 || s.cells.length !== 9) return false;
  for (let r = 0; r < 9; r++) {
    if (!Array.isArray(s.solution[r]) || s.solution[r].length !== 9 || !Array.isArray(s.cells[r]) || s.cells[r].length !== 9) return false;
    for (let c = 0; c < 9; c++) { const v = s.solution[r][c]; const x=s.cells[r][c]; if (!Number.isInteger(v) || v<1 || v>9 || !x || !Number.isInteger(x.value) || x.value<0 || x.value>9 || (x.given && x.value!==v) || (x.notes && !Array.isArray(x.notes))) return false; }
  }
  return true;
}
function load(s) {
  if (!validSave(s)) return false;
  G.solution = s.solution.map(r => r.map(Number));
  G.cells = s.cells.map(row => row.map(c => ({
    value: +c.value || 0, notes: new Set((c.notes || []).map(Number).filter(n => n >= 1 && n <= 9)),
    given: !!c.given, error: !!c.error, hinted: !!c.hinted })));
  // Korrektur: Fehlerstatus aus Lösung neu ableiten (z. B. alte Stände)
  for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) { const x = G.cells[r][c]; if (x.given) x.error = false; else if (x.value) x.error = x.value !== G.solution[r][c]; }
  G.diff = DIFF[s.difficulty] ? s.difficulty : 'medium';
  G.lives = Number.isFinite(s.lives) ? Math.max(0, Math.min(3, s.lives)) : 3;
  G.hintsLeft = Number.isFinite(s.hintsLeft) ? Math.max(0, s.hintsLeft) : DIFF[G.diff].hints;
  G.hintsUsed = Number.isFinite(s.hintsUsed) ? s.hintsUsed : Math.max(0, DIFF[G.diff].hints - G.hintsLeft);
  G.mistakes = Number.isFinite(s.mistakes) ? s.mistakes : 3 - G.lives;
  G.isOver = !!s.isOver; G.seconds = +s.seconds || 0; G.notesMode = !!s.notesMode; G.isPaused = !!s.isPaused && !G.isOver;
  G.isDaily = !!s.isDaily; G.dailyKey = s.dailyKey || ''; G.score = +s.score || 0;
  G.won = s.won != null ? !!s.won : (G.isOver && G.lives > 0);
  const coord=p=> p && Number.isInteger(p.r) && p.r>=0 && p.r<9 && Number.isInteger(p.c) && p.c>=0 && p.c<9 ? p : null;
  const inflate=list=>Array.isArray(list)?list.filter(x=>x && Array.isArray(x.board) && x.board.length===81).slice(-40).map(x=>({
    active:coord(x.active), hintsLeft:x.hintsLeft,hintsUsed:x.hintsUsed,
    cells:G.cells.map((row,r)=>row.map((cell,c)=>{
      const code=x.board[9*r+c], value=code&15;
      return {value,given:cell.given,hinted:!!(code&16),error:!!value && G.solution[r][c]!==value,notes:new Set(maskDigits(code>>4))};
    }))
  })):[];
  G.active=coord(s.active); G.history=inflate(s.history); G.future=inflate(s.future); G.loadedVersion=s.v||5;
  return true;
}
function saveSettings() { store.set(KEYS.settings, JSON.stringify(settings)); }
function loadSettings() {
  const s = store.json(KEYS.settings, null);
  if (s && typeof s === 'object') Object.assign(settings, s);
  else settings.dark = !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  settings.animations = settings.animations !== false;
}
function saveStats() { store.set(KEYS.stats, JSON.stringify(stats)); }
function loadStats() {
  const s = store.json(KEYS.stats, {});
  stats = { played: 0, won: 0, best: {}, streak: 0, bestStreak: 0, lastWinDate: '', totalScore: 0, bestScore: 0, ...(s && typeof s === 'object' ? s : {}) };
  if (!stats.best || typeof stats.best !== 'object') stats.best = {};
}
function saveExtra() { store.set(KEYS.extra, JSON.stringify(extra)); }
function loadExtra() {
  const e = store.json(KEYS.extra, null);
  const fresh = !e;
  extra = { v: 1, achievements: {}, winDays: [], dailyWins: {}, ...(e || {}) };
  if (!Array.isArray(extra.winDays)) extra.winDays = [];
  if (!extra.dailyWins || typeof extra.dailyWins !== 'object') extra.dailyWins = {};
  if (!extra.achievements || typeof extra.achievements !== 'object') extra.achievements = {};
  if (fresh) {
    // Rückwirkend aus alter Statistik ableiten (Serie = gewonnene Tage in Folge)
    if (stats.lastWinDate && /^\d{4}-\d{2}-\d{2}$/.test(stats.lastWinDate)) {
      const n = Math.min(Math.max(1, stats.streak || 1), 60);
      for (let i = 0; i < n; i++) { const k = shiftKey(stats.lastWinDate, -i); if (!extra.winDays.includes(k)) extra.winDays.push(k); }
    }
    const s = store.json(KEYS.save, null);
    if (s && s.isDaily && s.isOver && (s.lives > 0) && s.dailyKey) extra.dailyWins[s.dailyKey] = { t: +s.seconds || 0, score: +s.score || 0, lives: s.lives, hints: 0, migrated: true };
    checkAchievements({ silent: true });
    saveExtra();
  }
}
function backupOldData() {
  if (store.get(KEYS.backup)) return;
  const raw = { save: store.get(KEYS.save), settings: store.get(KEYS.settings), stats: store.get(KEYS.stats) };
  if (raw.save || raw.settings || raw.stats) store.set(KEYS.backup, JSON.stringify({ at: new Date().toISOString(), ...raw }));
}
// ─── Sheets / Dialoge ───
const sheetStack = [];
let lastFocus = null;
function openSheet(id) {
  const el = $(id);
  if (sheetStack.includes(id)) return;
  if (!sheetStack.length) lastFocus = document.activeElement;
  if(sheetStack.length) $(sheetStack.at(-1)).inert=true;
  $('app').inert=true; el.inert=false; el.scrollTop=0;
  sheetStack.push(id);
  el.classList.add('open'); scrim.classList.add('show');
  el.style.zIndex = 110 + sheetStack.length * 2; scrim.style.zIndex = 109 + sheetStack.length * 2;
  setTimeout(() => { if(sheetStack.at(-1)!==id) return; const f = el.querySelector('.btn-primary:not([hidden]), button:not([hidden]), textarea'); if (f) f.focus({ preventScroll: true }); }, 60);
}
function closeSheet(id) {
  id = id || sheetStack[sheetStack.length - 1]; if (!id) return;
  const i = sheetStack.indexOf(id); if (i < 0) return;
  sheetStack.splice(i, 1);
  $(id).classList.remove('open');
  if(sheetStack.length) $(sheetStack.at(-1)).inert=false;
  else $('app').inert=false;
  if (id === 'confirmSheet' && confirmResolve) { const r = confirmResolve; confirmResolve = null; r(false); }
  if (!sheetStack.length) { scrim.classList.remove('show'); if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true }); }
  else scrim.style.zIndex = 109 + sheetStack.length * 2;
}
function closeAllSheets() { while (sheetStack.length) closeSheet(); }
scrim.addEventListener('click', () => closeSheet());
document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => closeSheet(b.closest('.sheet').id)));
let confirmResolve = null;
function showConfirm(title, msg, okLabel = 'Ja') {
  if (confirmResolve) { const r = confirmResolve; confirmResolve = null; r(false); }
  $('confirmTitle').textContent = title; $('confirmMessage').textContent = msg; $('confirmOkBtn').textContent = okLabel;
  return new Promise(res => { confirmResolve = res; openSheet('confirmSheet'); });
}
$('confirmOkBtn').addEventListener('click', () => { const r = confirmResolve; confirmResolve = null; closeSheet('confirmSheet'); if (r) r(true); });
$('confirmCancelBtn').addEventListener('click', () => closeSheet('confirmSheet'));

// ─── Teilen ───
function shareText() {
  const R = G.lastResult; if (!R || !R.won) return '';
  const head = R.daily ? `Sudoku Pro · Tagesrätsel ${deDate(R.dailyKey)}` : `Sudoku Pro · ${DIFF[R.diff].label}`;
  const hearts = '❤️'.repeat(R.lives) + '🖤'.repeat(Math.max(0, 3 - R.lives));
  return `${head}\n⏱ Zeit ${fmt(R.seconds)} · ⭐ ${R.score} Punkte\n🔥 Serie ${stats.streak || 0} · ${hearts} · 💡 ${R.hints} ${R.hints === 1 ? 'Tipp' : 'Tipps'}`;
}
async function copyText(text) {
  try { if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(text); return true; } } catch (_) {}
  try {
    const ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:-1000px;opacity:0'; document.body.appendChild(ta); ta.select();
    const ok = document.execCommand && document.execCommand('copy'); ta.remove(); if (ok) return true;
  } catch (_) {}
  return false;
}
async function shareResult() {
  const text = shareText(); if (!text) return;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ text }); return 'shared'; } catch (e) { if (e && e.name === 'AbortError') return 'aborted'; }
  }
  if (await copyText(text)) { toast('Ergebnis kopiert ✓'); return 'copied'; }
  const ta = $('copyText'); ta.value = text;
  openSheet('copySheet');
  setTimeout(() => { ta.focus(); ta.select(); }, 80);
  return 'sheet';
}

// ─── Einstellungen ───
const SETTING_ROWS = [
  ['sound', 'Ton', 'Leise Klänge beim Setzen, Fehler, Tipp und Sieg'],
  ['haptic', 'Vibration', 'Kurzes Feedback auf dem Handy'],
  ['animations', 'Animationen', 'Konfetti, Wackeln und Effekte'],
  ['dark', 'Dunkles Design', ''],
  ['showErrors', 'Fehler markieren', 'Falsche Zahlen rot anzeigen'],
  ['highlightSame', 'Gleiche Zahlen hervorheben', 'Inklusive passender Notizen'],
  ['showCounts', 'Verbleibende Anzahl zeigen', 'Kleine Zahl im Ziffernblock'],
  ['autoClearNotes', 'Notizen automatisch bereinigen', 'Entfernt widersprüchliche Notizen nach dem Setzen'],
  ['autoNotesOnStart', 'Auto-Notizen beim Start', 'Alle Kandidaten zu Spielbeginn eintragen']
];
function buildSettings() {
  $('settingsList').innerHTML = SETTING_ROWS.filter(([k])=>k!=='haptic'||!!navigator.vibrate).map(([k, t, d]) =>
    `<button class="setting" type="button" role="switch" data-k="${k}" aria-checked="false"><span>${t}${d ? `<small>${d}</small>` : ''}</span><span class="switch" aria-hidden="true"></span></button>`).join('');
  $('settingsList').querySelectorAll('.setting').forEach(b => b.addEventListener('click', () => setSetting(b.dataset.k, !settings[b.dataset.k])));
}
function syncSettingsUI() {
  $('settingsList').querySelectorAll('.setting').forEach(b => b.setAttribute('aria-checked', String(!!settings[b.dataset.k])));
}
function setSetting(k, v) {
  settings[k] = v; saveSettings(); syncSettingsUI();
  if (k === 'dark') applyTheme();
  if (k === 'animations') document.documentElement.classList.toggle('no-anim', !v);
  if (k === 'sound' && v) { Sound.unlock(); Sound.play('place'); }
  if (k === 'autoClearNotes' && v && G.cells.length) { const n = cleanNotes(); if (n) { renderAll(); save(); toast(`${n} widersprüchliche Notizen entfernt`); } }
  if (['showErrors', 'highlightSame', 'showCounts'].includes(k)) renderAll();
}
function applyTheme() {
  document.documentElement.setAttribute('data-theme', settings.dark ? 'dark' : 'light');
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.setAttribute('content', settings.dark ? '#102524' : '#f8f7ef');
  const cs = document.querySelector('meta[name="color-scheme"]'); if (cs) cs.setAttribute('content', settings.dark ? 'dark' : 'light');
  $('themeBtn').setAttribute('aria-label', settings.dark ? 'Helles Design' : 'Dunkles Design');
  $('themeBtn').title = settings.dark ? 'Helles Design' : 'Dunkles Design';
  syncSettingsUI();
}

// ─── Statistik ───
let calMonth = null;
function currentStreak() {
  const t = todayKey();
  return stats.lastWinDate === t || stats.lastWinDate === shiftKey(t, -1) ? (stats.streak || 0) : 0;
}
function renderStats() {
  const t = todayKey(), w = extra.dailyWins[t];
  const ds = $('dailyStatus');
  ds.className = 'daily-status' + (w ? ' won' : '');
  ds.innerHTML = w ? `<span style="font-size:1.4rem">☀️</span><div>Heutiges Tagesrätsel gelöst ✓<br><small style="color:var(--text-muted)">${fmt(w.t)} · ${w.score} Punkte</small></div>`
    : `<span style="font-size:1.4rem">🌤️</span><div style="flex:1">Heutiges Tagesrätsel ist noch offen</div><button class="btn btn-primary" type="button" id="statsDailyBtn">Spielen</button>`;
  const b = $('statsDailyBtn'); if (b) b.addEventListener('click', () => { closeAllSheets(); startDaily(); });
  const rate = stats.played ? Math.round((stats.won / stats.played) * 100) : 0;
  const tiles = [[stats.played || 0, 'Gespielt'], [stats.won || 0, 'Gewonnen'], [rate + '%', 'Quote'],
    [currentStreak(), 'Serie 🔥'], [stats.bestStreak || 0, 'Beste Serie'], [stats.bestScore || 0, 'Bestwert'],
    [stats.totalScore || 0, 'Punkte gesamt'], [Object.keys(extra.dailyWins).length, 'Tagesrätsel'], [Object.keys(extra.achievements).length + '/' + ACH.length, 'Erfolge']];
  $('statTiles').innerHTML = tiles.map(([v, l]) => `<div class="tile"><b>${v}</b><span>${l}</span></div>`).join('');
  $('bestList').innerHTML = Object.keys(DIFF).map(d => `<div><b>${stats.best && stats.best[d] ? fmt(stats.best[d]) : '—'}</b>${DIFF[d].label}</div>`).join('');
  renderCalendar();
  $('achTitle').textContent = `Erfolge · ${Object.keys(extra.achievements).length}/${ACH.length}`;
  $('achGrid').innerHTML = ACH.map(a => { const on = extra.achievements[a.id];
    return `<div class="ach${on ? '' : ' locked'}" title="${a.desc}"><span class="ico" aria-hidden="true">${a.ico}</span><div><b>${a.name}</b><small>${on ? 'Erreicht am ' + deDate(on) : a.desc}</small></div></div>`; }).join('');
}
function renderCalendar() {
  const n = now();
  if (!calMonth) calMonth = { y: n.getFullYear(), m: n.getMonth() };
  const { y, m } = calMonth;
  const months = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  $('calTitle').textContent = `${months[m]} ${y}`;
  const first = new Date(y, m, 1), days = new Date(y, m + 1, 0).getDate(), lead = (first.getDay() + 6) % 7;
  const wins = new Set(extra.winDays), t = todayKey();
  let h = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(d => `<div class="wd">${d}</div>`).join('');
  for (let i = 0; i < lead; i++) h += '<div class="d empty"></div>';
  for (let d = 1; d <= days; d++) {
    const k = dateKey(new Date(y, m, d));
    const cls = (extra.dailyWins[k] ? ' daily' : wins.has(k) ? ' win' : '') + (k === t ? ' today' : '');
    const lbl = `${d}. ${months[m]}${extra.dailyWins[k] ? ', Tagesrätsel gelöst' : wins.has(k) ? ', gewonnen' : ''}`;
    h += `<div class="d${cls}" data-k="${k}" aria-label="${lbl}">${d}</div>`;
  }
  $('calendar').innerHTML = h;
  $('calNext').disabled = y > n.getFullYear() || (y === n.getFullYear() && m >= n.getMonth());
}
$('calPrev').addEventListener('click', () => { calMonth.m--; if (calMonth.m < 0) { calMonth.m = 11; calMonth.y--; } renderCalendar(); });
$('calNext').addEventListener('click', () => { calMonth.m++; if (calMonth.m > 11) { calMonth.m = 0; calMonth.y++; } renderCalendar(); });
function openStats() { calMonth = null; renderStats(); openSheet('statsSheet'); }
function openSettings() { syncSettingsUI(); openSheet('settingsSheet'); }

// ─── Tastatur ───
function setupKeyboard() {
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (sheetStack.length) { e.preventDefault(); closeSheet(); return; }
      if (G.focusDigit) { toggleFocusDigit(G.focusDigit); return; }
      if (G.hintStage) { G.hintStage = null; clearHintMarks(); updateHints(); return; }
      return;
    }
    if (sheetStack.length) return;
    const tag = document.activeElement && document.activeElement.tagName;
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(tag)) return;
    if (e.altKey) return;
    const k = e.key, lower = k.length === 1 ? k.toLowerCase() : k, mod = e.ctrlKey || e.metaKey;
    if (lower === 'p' && !mod) { e.preventDefault(); togglePause(); return; }
    if (G.isPaused) { if(tag==='BUTTON')return; if (k === ' ' || k === 'Enter') { e.preventDefault(); togglePause(false); } return; }
    if (G.isOver || G.generating) return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(k)) {
      e.preventDefault();
      let { r, c } = G.active || { r: 0, c: 0 };
      if (G.active) {
        if (k === 'ArrowUp') r = (r + 8) % 9; if (k === 'ArrowDown') r = (r + 1) % 9;
        if (k === 'ArrowLeft') c = (c + 8) % 9; if (k === 'ArrowRight') c = (c + 1) % 9;
      }
      selectCell(r, c); return;
    }
    if (mod && lower === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && lower === 'y') { e.preventDefault(); redo(); return; }
    if (mod) return;
    if (/^[1-9]$/.test(k)) { e.preventDefault(); input(+k); return; }
    if (k === 'Backspace' || k === 'Delete' || k === '0') { e.preventDefault(); erase(); return; }
    if (lower === 'n') { toggleNotesMode(false); return; }
    if (lower === 'h') { giveHint(); return; }
    if (lower === 'z') { e.shiftKey ? redo() : undo(); return; }
    if (lower === 'y') { redo(); return; }
    if (lower === 'a') { fillNotes(); return; }
  });
}

// ─── Ereignisse ───
const debounce = (fn, ms = 350) => { let last = 0; return (...a) => { const t = Date.now(); if (t - last < ms) return; last = t; return fn(...a); }; };
newGameBtn.addEventListener('click', debounce(openLevels));
$('playAgainBtn').addEventListener('click', debounce(() => {closeAllSheets(); if(G.isDaily && unfinished(CLASSIC)) switchMode(false); else openLevels();}));
$('resultDailyBtn').addEventListener('click', debounce(() => { closeAllSheets(); startDaily(); }));
$('resultCloseBtn').addEventListener('click', () => closeSheet('resultSheet'));
$('shareBtn').addEventListener('click', () => shareResult());
difficultyEl.addEventListener('click', openLevels);
dailyBtn.addEventListener('click', debounce(() => G.isDaily && G.dailyKey===todayKey() && !G.isOver ? switchMode(false) : startDaily()));
hintBtn.addEventListener('click', giveHint);
undoBtn.addEventListener('click', undo);
redoBtn.addEventListener('click', redo);
eraseBtn.addEventListener('click', erase);
notesBtn.addEventListener('click', () => toggleNotesMode(false));
fillBtn.addEventListener('click', fillNotes);
pauseBtn.addEventListener('click', () => togglePause());
boardPause.addEventListener('click', e => { e.stopPropagation(); togglePause(false); });
$('themeBtn').addEventListener('click', () => setSetting('dark', !settings.dark));
$('settingsBtn').addEventListener('click', openSettings);
$('statsBtn').addEventListener('click', openStats);
$('openStatsFromSettings').addEventListener('click', () => { closeSheet('settingsSheet'); openStats(); });
$('resetStatsBtn').addEventListener('click', async () => {
  const ok = await showConfirm('Statistik zurücksetzen?', 'Gespielte Partien, Bestzeiten, Serien, Kalender und Erfolge werden gelöscht. Das aktuelle Spiel bleibt erhalten.', 'Zurücksetzen');
  if (!ok) return;
  stats = { played: Number(!!unfinished(CLASSIC))+Number(!!unfinished(DAILY)), won: 0, best: {}, streak: 0, bestStreak: 0, lastWinDate: '', totalScore: 0, bestScore: 0 };
  extra = { v: 1, achievements: {}, winDays: [], dailyWins: {} };
  saveStats(); saveExtra(); updateDailyBtn(); toast('Statistik zurückgesetzt');
});

// ─── Start ───
function init() {
  backupOldData();
  G.cells = createEmptyCells();
  loadSettings(); loadStats(); loadExtra();
  buildSettings(); applyTheme();
  document.documentElement.classList.toggle('no-anim', !settings.animations);
  buildBoard(); buildNumpad(); setupKeyboard();
  updatePauseUI(); updateDailyBtn();

  const saved=store.json(KEYS.save,null);
  if(validSave(saved) && !saved.isOver) restore(saved);
  else if(unfinished(CLASSIC)) restore(unfinished(CLASSIC));
  else newGame({force:true,diff:saved && Object.hasOwn(DIFF,saved.difficulty)?saved.difficulty:'medium'});
  G.ready=true;
  setupOffline();
}
async function setupOffline(){
  const status=$('metaInfo');
  const note=text=>status.textContent='Sudoku Pro · '+text;
  if(!('serviceWorker' in navigator) || !window.isSecureContext || location.protocol==='file:'){
    note('Für den Offline-Modus über HTTPS öffnen');return;
  }
  note('Offline-Modus wird eingerichtet …');
  try {
    const reg=await navigator.serviceWorker.register('./sw.js',{scope:'./',updateViaCache:'none'});
    if(!reg.active && reg.installing) reg.installing.addEventListener('statechange',e=>{
      if(e.target.state==='redundant' && !reg.active)note('Offline-Modus nicht verfügbar');
    });
    const ready=await navigator.serviceWorker.ready;
    if(ready.scope===new URL('./',location.href).href)note('Offline bereit');
    else note('Offline-Modus nicht verfügbar');
  } catch {note('Offline-Modus nicht verfügbar');}
}

init();
})();
