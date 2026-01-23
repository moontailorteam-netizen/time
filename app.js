'use strict';

const STORAGE_KEY = 'LifeTrackerDB';
const DB_VERSION = 2;

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function uid() {
  return (crypto?.randomUUID?.() ?? (Math.random().toString(16).slice(2) + Date.now().toString(16)));
}

function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", "&#039;");
}
function todayISO() { return new Date().toISOString().slice(0, 10); }

function selectedDateISO() {
  const v = (el && el.datePick && el.datePick.value) ? el.datePick.value : '';
  return v || (state && state.ui && state.ui.auditDate) || todayISO();
}
function parseISODate(iso) { return new Date(iso + 'T00:00:00'); }

function isoWeek(d) {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const isoYear = date.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const week = Math.ceil((((date - yearStart) / 86400000) + 1) / 7);
  return { isoYear, week };
}
function weeksInISOYear(isoYear) {
  const d = new Date(Date.UTC(isoYear, 11, 28));
  return isoWeek(d).week;
}
function timeAgo(ts) {
  if (!ts) return 'никогда';
  const ms = Date.now() - ts;
  const d = Math.floor(ms / 86400000);
  if (d <= 0) return 'сегодня';
  if (d === 1) return 'вчера';
  if (d < 7) return `${d} дн. назад`;
  const w = Math.floor(d / 7);
  if (w < 5) return `${w} нед. назад`;
  const m = Math.floor(d / 30);
  return `${m} мес. назад`;
}
function getCSS(varName) {
  return getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
}
function scoreColor(score, goal) {
  const g = Math.max(1, goal || 100);
  const pct = score / g;
  if (g === 100) {
    if (score >= 100) return getCSS('--goodPurple');
    if (score >= 90) return getCSS('--blue');
    if (score >= 80) return getCSS('--green');
    if (score >= 70) return getCSS('--orange');
    return getCSS('--red');
  }
  if (pct >= 1.0) return getCSS('--goodPurple');
  if (pct >= 0.9) return getCSS('--blue');
  if (pct >= 0.8) return getCSS('--green');
  if (pct >= 0.7) return getCSS('--orange');
  return getCSS('--red');
}

function defaultDB() {
  return {
    v: DB_VERSION,
    categories: [
      { id: uid(), name: 'Здоровье', createdAt: Date.now() },
      { id: uid(), name: 'Интеллект', createdAt: Date.now() },
    ],
    templates: [],
    schedule: [],
    // theme: 'light' | 'dark' (без "system")
    settings: { appName: 'Life Tracker', weeklyGoal: 100, skillPos: {}, theme: 'dark' }
  };
}
function migrateDB(db) {
  if (!db || typeof db !== 'object') return defaultDB();
  if (!db.v) db.v = 1;

  if (db.v === 1) {
    db.categories ||= [];
    db.templates ||= [];
    db.schedule ||= [];
    db.settings ||= { weeklyGoal: 100 };
    db.templates = db.templates.map(t => ({ lastDoneAt: 0, createdAt: Date.now(), ...t }));
    db.schedule = db.schedule.map(s => ({ doneAt: 0, ...s }));
    db.v = 2;
  }

  if (!Array.isArray(db.categories) || !Array.isArray(db.templates) || !Array.isArray(db.schedule)) return defaultDB();
  if (!db.settings) db.settings = { appName: 'Life Tracker', weeklyGoal: 100, skillPos: {}, theme: 'dark' };
  if (!db.settings.appName) db.settings.appName = 'Life Tracker';
  if (!Number.isFinite(db.settings.weeklyGoal) || db.settings.weeklyGoal <= 0) db.settings.weeklyGoal = 100;
  if (!db.settings.skillPos || typeof db.settings.skillPos !== 'object') db.settings.skillPos = {};
  if (!db.settings.theme) db.settings.theme = 'dark';

  const catIds = new Set(db.categories.map(c => c.id));
  db.templates = db.templates.filter(t => catIds.has(t.catId));
  const tplIds = new Set(db.templates.map(t => t.id));
  db.schedule = db.schedule.filter(s => tplIds.has(s.templateId));

  db.categories = db.categories.map(c => ({ createdAt: Date.now(), ...c }));
  db.templates = db.templates.map(t => ({
    createdAt: Date.now(),
    lastDoneAt: 0,
    mandatory: !!t.mandatory,
    ...t,
    points: Number(t.points) || 0,
  }));
  db.schedule = db.schedule.map(s => ({ done: !!s.done, doneAt: s.doneAt || 0, ...s }));
  db.v = DB_VERSION;
  return db;
}
function storageAvailable() {
  try {
    const k = '__lt_test__';
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    return true;
  } catch (e) {
    return false;
  }
}

function loadDB() {
  // Safari / iOS can block localStorage for file:// or private mode.
  if (!storageAvailable()) {
    console.warn('localStorage unavailable. Using volatile in-memory DB.');
    return defaultDB();
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultDB();
    return migrateDB(JSON.parse(raw));
  } catch (e) {
    console.warn('DB parse failed, reset', e);
    return defaultDB();
  }
}

const state = {
  db: loadDB(),
  ui: {
    screen: 'calendar',
    dayFilter: 'all',
    selectedWeek: null,
    selectedWeekIndex: null,
    activeYear: new Date().getFullYear(),
    auditMonth: 1,
    auditDate: todayISO(),
    miniYear: new Date().getFullYear(),
    miniMonth: new Date().getMonth() + 1,
    expandedDay: false,
    expandedQuick: false,
    expandedTpl: false,
    expandedAudit: false
  },
  cache: { weeksYear: [], year: null }
};

const el = {
  chipNow: $('#chipNow'),
  btnQuickExport: $('#btnQuickExport'),
  btnResetUI: $('#btnResetUI'),
  settingsNotes: $('#settingsNotes'),
  tabsCfg: $('#tabsCfg'),
  btnClearLogo: $('#btnClearLogo'),
  logoFile: $('#logoFile'),
  btnPickLogo: $('#btnPickLogo'),
  logoFileName: $('#logoFileName'),
  importDBFile: $('#importDBFile'),
  btnPickImport: $('#btnPickImport'),
  importDBName: $('#importDBName'),
  btnImportDB: $('#btnImportDB'),
  appNameInput: $('#appNameInput'),
  btnDeleteAll: $('#btnDeleteAll'),
  appLogoImg: $('#appLogoImg'),
  screens: {
    calendar: $('#screen-calendar'),
    library: $('#screen-library'),
    stats: $('#screen-stats'),
    audit: $('#screen-audit'),
    settings: $('#screen-settings'),
  },
  tabBtns: $$('.tabBtn'),

  datePick: $('#datePick'),
  miniPrev: $('#miniPrev'),
  miniNext: $('#miniNext'),
  miniToday: $('#miniToday'),
  miniMonthLabel: $('#miniMonthLabel'),
  miniGrid: $('#miniGrid'),
  miniSelectedText: $('#miniSelectedText'),
  catPick: $('#catPick'),
  catPickBtn: $('#catPickBtn'),
  tplPick: $('#tplPick'),
  tplPickBtn: $('#tplPickBtn'),
  btnSchedule: $('#btnSchedule'),
  dayList: $('#dayList'),
  segBtns: $$('.segBtn'),
  quickSearch: $('#quickSearch'),
  quickList: $('#quickList'),
  btnGoToday: $('#btnGoToday'),

  btnDemo: $('#btnDemo'),
  btnNewTask: $('#btnNewTask'),
  newCatName: $('#newCatName'),
  btnAddCat: $('#btnAddCat'),
  catList: $('#catList'),
  libCatFilter: $('#libCatFilter'),
  libCatFilterBtn: $('#libCatFilterBtn'),
  libSearch: $('#libSearch'),
  tplList: $('#tplList'),
  skillMap: $('#skillMap'),

  auditPrev: $('#auditPrev'),
  auditNext: $('#auditNext'),
  auditMonthLabel: $('#auditMonthLabel'),
  auditGrid: $('#auditGrid'),
  auditDateLabel: $('#auditDateLabel'),
  auditDayList: $('#auditDayList'),

  btnReview: $('#btnReview'),
  btnGoal: $('#btnGoal'),
  btnImport: $('#btnImport'),
  weekSummary: $('#weekSummary'),
  weekLeft: $('#weekLeft'),
  weekSuggest: $('#weekSuggest'),
  yearChart: $('#yearChart'),
  yearMeta: $('#yearMeta'),
  yearTitle: $('#yearTitle'),
  btnJumpBest: $('#btnJumpBest'),
  btnJumpWorst: $('#btnJumpWorst'),
  btnResetYear: $('#btnResetYear'),

  modalBackdrop: $('#modalBackdrop'),
  modalTitle: $('#modalTitle'),
  modalHint: $('#modalHint'),
  modalBody: $('#modalBody'),
  modalFooter: $('#modalFooter'),
  modalClose: $('#modalClose'),

  fileInput: $('#fileInput'),

  cropperBackdrop: $('#cropperBackdrop'),
  cropperCanvas: $('#cropperCanvas'),
  cropperScale: $('#cropperScale'),
  cropperSave: $('#cropperSave'),
  cropperClose: $('#cropperClose'),
  cropperViewport: $('#cropperViewport'),
};

function saveDB() {
  try {
    if (!storageAvailable()) {
      // volatile mode: keep state.db in memory only
      return;
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.db));
  } catch (e) {
    console.warn('saveDB failed', e);
    // keep running in-memory
  }
}

function showScreen(name) {
  state.ui.screen = name;
  for (const k of Object.keys(el.screens)) {
    el.screens[k].classList.toggle('isHidden', k !== name);
  }
  el.tabBtns.forEach(b => b.classList.toggle('isActive', b.dataset.screen === name));
  if (name === 'calendar') renderCalendar();
  if (name === 'library') renderLibrary();
  if (name === 'stats') renderStats();
  if (name === 'audit') renderAudit();
  if (name === 'settings') renderSettings();
}
el.tabBtns.forEach(btn => btn.addEventListener('click', () => showScreen(btn.dataset.screen)));
// Audit month navigation
el.auditPrev?.addEventListener('click', () => { shiftAuditMonth(-1); renderAudit(); });
el.auditNext?.addEventListener('click', () => { shiftAuditMonth(1); renderAudit(); });

function openModal({ title, hint, bodyHTML, footerHTML }) {
  el.modalTitle.textContent = title || '';
  el.modalHint.textContent = hint || '';
  el.modalBody.innerHTML = bodyHTML || '';
  el.modalFooter.innerHTML = footerHTML || '';
  el.modalBackdrop.classList.remove('isHidden');
}
function closeModal() {
  el.modalBackdrop.classList.add('isHidden');
  el.modalBody.innerHTML = '';
  el.modalFooter.innerHTML = '';
}
el.modalClose.addEventListener('click', closeModal);
el.modalBackdrop.addEventListener('click', (e) => { if (e.target === el.modalBackdrop) closeModal(); });

function syncSelectButton(selectEl, buttonEl, placeholder = '—') {
  if (!selectEl || !buttonEl) return;
  const opt = selectEl.options[selectEl.selectedIndex];
  buttonEl.textContent = opt ? opt.textContent : placeholder;
  buttonEl.disabled = selectEl.options.length === 0;
}

function openSelectModal({ title, selectEl, buttonEl, placeholder = '—' }) {
  if (!selectEl || !buttonEl) return;
  const options = Array.from(selectEl.options).map(o => ({ value: o.value, label: o.textContent }));
  if (options.length === 0) {
    toast('Нет доступных вариантов.');
    return;
  }
  const selectedValue = selectEl.value;
  const bodyHTML = `
    <div class="selectModalList">
      ${options.map(o => `
        <button class="selectOption ${o.value === selectedValue ? 'isActive' : ''}" data-value="${escapeHtml(o.value)}" type="button">
          ${escapeHtml(o.label)}
        </button>
      `).join('')}
    </div>
  `;
  openModal({ title, hint: '', bodyHTML, footerHTML: '' });
  el.modalBody.querySelectorAll('.selectOption').forEach(btn => {
    btn.addEventListener('click', () => {
      const value = btn.dataset.value ?? '';
      selectEl.value = value;
      selectEl.dispatchEvent(new Event('change'));
      syncSelectButton(selectEl, buttonEl, placeholder);
      closeModal();
    });
  });
}

let toastTimer = null;
function toast(message) {
  const id = 'ltToast';
  let t = document.getElementById(id);
  if (!t) {
    t = document.createElement('div');
    t.id = id;
    t.style.position = 'fixed';
    t.style.left = '50%';
    t.style.bottom = '92px';
    t.style.transform = 'translateX(-50%)';
    t.style.padding = '10px 12px';
    t.style.borderRadius = '999px';
    t.style.background = 'rgba(17,24,39,.85)';
    t.style.color = '#fff';
    t.style.fontWeight = '900';
    t.style.fontSize = '12px';
    t.style.zIndex = '9999';
    t.style.maxWidth = '90vw';
    t.style.textAlign = 'center';
    t.style.boxShadow = '0 10px 30px rgba(0,0,0,.25)';
    document.body.appendChild(t);
  }
  t.textContent = message;
  t.style.opacity = '1';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.style.opacity = '0'; }, 1500);
}
function confirmSheet({ title, hint, confirmText = 'OK', danger = false, onConfirm }) {
  openModal({
    title, hint,
    bodyHTML: `<div class="cardHint">Подтверди действие.</div>`,
    footerHTML: `
      <button class="btn" id="cCancel">Отмена</button>
      <button class="btn ${danger ? '' : 'primary'}" id="cOk">${escapeHtml(confirmText)}</button>
    `
  });
  $('#cCancel').addEventListener('click', closeModal);
  $('#cOk').addEventListener('click', () => { closeModal(); onConfirm?.(); });
}

function getCategory(catId) { return state.db.categories.find(c => c.id === catId) || null; }
function getTemplate(tplId) { return state.db.templates.find(t => t.id === tplId) || null; }
function catName(catId) { return getCategory(catId)?.name || 'Без категории'; }

function addCategory(name) {
  const n = (name || '').trim();
  if (!n) return { ok: false, msg: 'Введите название категории.' };
  if (state.db.categories.some(c => c.name.toLowerCase() === n.toLowerCase())) return { ok: false, msg: 'Такая категория уже есть.' };
  state.db.categories.push({ id: uid(), name: n, createdAt: Date.now() });
  saveDB();
  return { ok: true };
}
function deleteCategory(catId) {
  const hasTasks = state.db.templates.some(t => t.catId === catId);
  if (hasTasks) return { ok: false, msg: 'Нельзя удалить категорию, пока в ней есть задачи.' };
  state.db.categories = state.db.categories.filter(c => c.id !== catId);
  saveDB();
  return { ok: true };
}

function validateTemplate({ catId, title, desc, points }) {
  if (!catId) return 'Выберите категорию.';
  if (!title?.trim()) return 'Название задачи обязательно.';
  if (!desc?.trim()) return 'Пояснение обязательно.';
  const p = Number(points);
  if (!Number.isFinite(p) || p <= 0) return 'Баллы должны быть числом > 0.';
  return null;
}
function upsertTemplate(tpl) {
  const err = validateTemplate(tpl);
  if (err) return { ok: false, msg: err };

  const exists = tpl.id ? state.db.templates.find(t => t.id === tpl.id) : null;
  if (exists) {
    Object.assign(exists, {
      catId: tpl.catId,
      title: tpl.title.trim(),
      desc: tpl.desc.trim(),
      points: Number(tpl.points),
      mandatory: !!tpl.mandatory,
    });
  } else {
    state.db.templates.push({
      id: uid(),
      catId: tpl.catId,
      title: tpl.title.trim(),
      desc: tpl.desc.trim(),
      points: Number(tpl.points),
      mandatory: !!tpl.mandatory,
      createdAt: Date.now(),
      lastDoneAt: 0,
    });
  }
  saveDB();
  return { ok: true };
}
function deleteTemplate(tplId) {
  const used = state.db.schedule.some(s => s.templateId === tplId);
  if (used) return { ok: false, msg: 'Нельзя удалить задачу, пока она запланирована в календаре.' };
  state.db.templates = state.db.templates.filter(t => t.id !== tplId);
  saveDB();
  return { ok: true };
}

function scheduleTemplate(tplId, dateISO) {
  const tpl = getTemplate(tplId);
  if (!tpl) return { ok: false, msg: 'Задача не найдена.' };
  if (!dateISO) return { ok: false, msg: 'Выберите дату.' };
  state.db.schedule.push({ id: uid(), date: dateISO, templateId: tplId, done: false, doneAt: 0 });
  saveDB();
  return { ok: true };
}
function toggleSchedule(itemId) {
  const item = state.db.schedule.find(s => s.id === itemId);
  if (!item) return;
  item.done = !item.done;
  item.doneAt = item.done ? Date.now() : 0;
  if (item.done) {
    const tpl = getTemplate(item.templateId);
    if (tpl) tpl.lastDoneAt = Date.now();
  }
  saveDB();
}
function deleteSchedule(itemId) {
  state.db.schedule = state.db.schedule.filter(s => s.id !== itemId);
  saveDB();
}

function renderNowChip() {
  const now = new Date();
  const w = isoWeek(now);
  el.chipNow.textContent = `Неделя ${w.week} • ${w.isoYear}`;
}

function setDayFilter(val) {
  state.ui.dayFilter = val;
  el.segBtns.forEach(b => b.classList.toggle('isActive', b.dataset.dayfilter === val));
  renderDayList();
}
el.segBtns.forEach(b => b.addEventListener('click', () => setDayFilter(b.dataset.dayfilter)));

function renderPickers() {
  const cats = state.db.categories.slice().sort((a, b) => a.name.localeCompare(b.name));
  const currentCat = el.catPick.value;

  el.catPick.innerHTML = '';
  cats.forEach(c => {
    const opt = document.createElement('option');
    opt.value = c.id; opt.textContent = c.name;
    el.catPick.appendChild(opt);
  });
  if (currentCat && cats.some(c => c.id === currentCat)) el.catPick.value = currentCat;
  if (!el.catPick.value && cats[0]) el.catPick.value = cats[0].id;
  syncSelectButton(el.catPick, el.catPickBtn, 'Выберите категорию');

  renderTplPick();
}
function renderTplPick() {
  const catId = el.catPick.value;
  const currentTpl = el.tplPick.value;

  const tpls = state.db.templates
    .filter(t => !catId || t.catId === catId)
    .slice()
    .sort((a, b) => a.title.localeCompare(b.title));

  el.tplPick.innerHTML = '';
  tpls.forEach(t => {
    const opt = document.createElement('option');
    opt.value = t.id;
    opt.textContent = `${t.title} • ${t.points} очк.`;
    el.tplPick.appendChild(opt);
  });
  if (currentTpl && tpls.some(t => t.id === currentTpl)) el.tplPick.value = currentTpl;
  syncSelectButton(el.tplPick, el.tplPickBtn, 'Выберите задачу');
}
el.catPick.addEventListener('change', renderTplPick);
el.catPickBtn?.addEventListener('click', () => openSelectModal({
  title: 'Категория',
  selectEl: el.catPick,
  buttonEl: el.catPickBtn,
  placeholder: 'Выберите категорию',
}));
el.tplPickBtn?.addEventListener('click', () => openSelectModal({
  title: 'Задача',
  selectEl: el.tplPick,
  buttonEl: el.tplPickBtn,
  placeholder: 'Выберите задачу',
}));

el.btnSchedule.addEventListener('click', () => {
  const dateISO = el.datePick.value;
  const tplId = el.tplPick.value;
  if (!tplId) { toast('Сначала создай задачи в “Библиотеке”.'); return; }
  const r = scheduleTemplate(tplId, dateISO);
  if (!r.ok) toast(r.msg);
  else { toast('Запланировано.'); renderDayList(); renderQuickList(); renderStatsCache(); }
});
el.btnGoToday.addEventListener('click', () => {
  setSelectedDateISO(todayISO());
  renderMiniCalendar();
  renderDayList();
  renderQuickList();
});
el.datePick.addEventListener('change', () => {
  setSelectedDateISO(el.datePick.value || todayISO(), { updateMiniMonth: true });
  renderMiniCalendar();
  renderDayList();
  renderQuickList();
  renderAudit();
});

function dayItems(dateISO) {
  const items = state.db.schedule
    .filter(s => s.date === dateISO)
    .map(s => ({ ...s, tpl: getTemplate(s.templateId) }))
    .filter(s => s.tpl);
  const f = state.ui.dayFilter;
  return items.filter(s => f === 'all' ? true : (f === 'done' ? s.done : !s.done));
}
function renderDayList() {
  const dateISO = selectedDateISO();
  const allItems = dayItems(dateISO);

  if (allItems.length === 0) {
    el.dayList.innerHTML = `<div class="cardHint">На ${dateISO} задач по этому фильтру нет.</div>`;
    return;
  }

  // Truncation logic
  const limit = 5;
  const isExpanded = state.ui.expandedDay;
  const showMore = !isExpanded && allItems.length > limit;
  const items = showMore ? allItems.slice(0, limit) : allItems;

  el.dayList.innerHTML = '';
  items.forEach(s => {
    const t = s.tpl;
    const row = document.createElement('div');
    row.className = 'item';
    row.innerHTML = `
      <div class="meta">
        <div class="topLine">
          <div class="title">${escapeHtml(t.title)}</div>
          <span class="badge">${escapeHtml(catName(t.catId))}</span>
        </div>
        <div class="sub">${escapeHtml(t.desc)}</div>
        <div class="badges">
          <span class="badge">${t.points} очк.</span>
          <span class="badge ${t.mandatory ? 'mand' : ''}">${t.mandatory ? 'обязательная' : 'необязательная'}</span>
          ${s.done ? '<span class="badge done">сделано</span>' : ''}
        </div>
      </div>
      <div class="actions">
        <button class="iconBtn primary" title="Отметить">✓</button>
        <button class="iconBtn danger" title="Удалить">🗑</button>
      </div>
    `;
    const [btnToggle, btnDel] = row.querySelectorAll('button');
    btnToggle.addEventListener('click', () => {
      toggleSchedule(s.id);
      renderDayList(); renderQuickList(); renderStatsCache(); renderYearChart();
    });
    btnDel.addEventListener('click', () => {
      confirmSheet({
        title: 'Удалить из дня?',
        hint: `Удалить “${t.title}” из ${dateISO}?`,
        confirmText: 'Удалить',
        danger: true,
        onConfirm: () => {
          deleteSchedule(s.id);
          renderDayList(); renderQuickList(); renderStatsCache(); renderYearChart();
          toast('Удалено.');
        }
      });
    });
    el.dayList.appendChild(row);
  });

  if (showMore) {
    const btnBox = document.createElement('div');
    btnBox.style.textAlign = 'center';
    btnBox.style.marginTop = '4px';
    const btn = document.createElement('button');
    btn.className = 'btn ghost';
    btn.textContent = `Ещё ${allItems.length - limit}…`;
    btn.onclick = () => {
      state.ui.expandedDay = true;
      renderDayList();
    };
    btnBox.appendChild(btn);
    el.dayList.appendChild(btnBox);
  }
}

function renderQuickList() {
  const q = (el.quickSearch.value || '').trim().toLowerCase();
  const dateISO = selectedDateISO();
  const allTpls = state.db.templates
    .filter(t => q ? (t.title.toLowerCase().includes(q) || t.desc.toLowerCase().includes(q) || catName(t.catId).toLowerCase().includes(q)) : true)
    .slice()
    .sort((a, b) => (a.mandatory === b.mandatory ? a.title.localeCompare(b.title) : (a.mandatory ? -1 : 1)));

  if (allTpls.length === 0) {
    el.quickList.innerHTML = `<div class="cardHint">Ничего не найдено. Создай задачи в “Библиотеке”.</div>`;
    return;
  }

  // Truncation logic
  const limit = 5;
  const isExpanded = state.ui.expandedQuick;
  const showMore = !isExpanded && allTpls.length > limit;
  // If expanded, slice to 50 (or max) to avoid potential perf issues with huge lists, but user asked for "more"
  // let's stick to a reasonable "max" if originally it was 20. But "Expanded" usually implies full list.
  // I'll show all (well, up to 100) if expanded.
  const tpls = showMore ? allTpls.slice(0, limit) : allTpls.slice(0, 100);

  el.quickList.innerHTML = '';
  tpls.forEach(t => {
    const row = document.createElement('div');
    row.className = 'item';
    row.innerHTML = `
      <div class="meta">
        <div class="topLine">
          <div class="title">${escapeHtml(t.title)}</div>
          <span class="badge">${escapeHtml(catName(t.catId))}</span>
        </div>
        <div class="sub">${escapeHtml(t.desc)}</div>
        <div class="badges">
          <span class="badge">${t.points} очк.</span>
          <span class="badge ${t.mandatory ? 'mand' : ''}">${t.mandatory ? 'обязательная' : 'необязательная'}</span>
          <span class="badge dim">давно: ${timeAgo(t.lastDoneAt)}</span>
        </div>
      </div>
      <div class="actions">
        <button class="iconBtn primary" title="Добавить в день">＋</button>
        <button class="iconBtn" title="Подробнее">i</button>
      </div>
    `;
    const [btnAdd, btnInfo] = row.querySelectorAll('button');
    btnAdd.addEventListener('click', () => {
      const r = scheduleTemplate(t.id, dateISO);
      if (!r.ok) toast(r.msg);
      else { toast('Добавлено.'); renderDayList(); renderStatsCache(); renderYearChart(); }
    });
    btnInfo.addEventListener('click', () => openTaskModal(t.id));
    el.quickList.appendChild(row);
  });

  if (showMore) {
    const btnBox = document.createElement('div');
    btnBox.style.textAlign = 'center';
    btnBox.style.marginTop = '4px';
    const btn = document.createElement('button');
    btn.className = 'btn ghost';
    btn.textContent = `Ещё ${allTpls.length - limit}…`;
    btn.onclick = () => {
      state.ui.expandedQuick = true;
      renderQuickList();
    };
    btnBox.appendChild(btn);
    el.quickList.appendChild(btnBox);
  }
}
el.quickSearch.addEventListener('input', renderQuickList);

function renderCalendar() {
  if (!el.datePick.value) el.datePick.value = todayISO();
  renderPickers();
  renderMiniCalendar();
  renderDayList();
  renderQuickList();
}

function renderLibrary() {
  renderCatList();
  renderLibFilters();
  renderTplList();
  renderSkillMap();
}

function renderCatList() {
  const cats = state.db.categories.slice().sort((a, b) => a.name.localeCompare(b.name));
  const collapsed = !!state.ui.catsCollapsed;
  const toggleBtn = document.getElementById('btnToggleCats');
  if (toggleBtn) toggleBtn.textContent = collapsed ? 'Показать категории' : 'Скрыть категории';
  if (collapsed) {
    el.catList.innerHTML = `<div class=\"cardHint\">Категории скрыты. Нажми “Показать категории”.</div>`;
    return;
  }
  el.catList.innerHTML = '';
  if (cats.length === 0) {
    el.catList.innerHTML = `<div class="cardHint">Категорий нет — добавь первую.</div>`;
    return;
  }
  cats.forEach(c => {
    const count = state.db.templates.filter(t => t.catId === c.id).length;
    const row = document.createElement('div');
    row.className = 'item';
    row.innerHTML = `
      <div class="meta">
        <div class="topLine">
          <div class="title">${escapeHtml(c.name)}</div>
          <span class="badge">${count} задач</span>
        </div>
        <div class="sub">Категория — контейнер. Внутри: задачи с пояснениями и баллами.</div>
      </div>
      <div class="actions">
        <button class="iconBtn" title="Переименовать">✎</button>
        <button class="iconBtn danger" title="Удалить">🗑</button>
      </div>
    `;
    const [btnEdit, btnDel] = row.querySelectorAll('button');

    btnEdit.addEventListener('click', () => {
      const body = `
        <label class="field">
          <span>Название</span>
          <input type="text" id="renameCat" value="${escapeHtml(c.name)}" />
        </label>
      `;
      openModal({
        title: 'Переименовать категорию',
        hint: 'Название влияет только на отображение. Данные задач сохранятся.',
        bodyHTML: body,
        footerHTML: `
          <button class="btn" id="mCancel">Отмена</button>
          <button class="btn primary" id="mSave">Сохранить</button>
        `
      });
      $('#mCancel').addEventListener('click', closeModal);
      $('#mSave').addEventListener('click', () => {
        const v = ($('#renameCat').value || '').trim();
        if (!v) { toast('Название не может быть пустым.'); return; }
        if (state.db.categories.some(x => x.id !== c.id && x.name.toLowerCase() === v.toLowerCase())) {
          toast('Такая категория уже есть.');
          return;
        }
        c.name = v;
        saveDB();
        closeModal();
        renderLibrary();
        renderCalendar();
        toast('Готово.');
      });
    });

    btnDel.addEventListener('click', () => {
      confirmSheet({
        title: 'Удалить категорию?',
        hint: 'Удалять можно только пустую категорию (без задач).',
        confirmText: 'Удалить',
        danger: true,
        onConfirm: () => {
          const r = deleteCategory(c.id);
          if (!r.ok) toast(r.msg);
          else { toast('Удалено.'); renderLibrary(); renderCalendar(); }
        }
      });
    });

    el.catList.appendChild(row);
  });
}

function renderLibFilters() {
  const cats = state.db.categories.slice().sort((a, b) => a.name.localeCompare(b.name));
  const current = el.libCatFilter.value;
  el.libCatFilter.innerHTML = '';
  const optAll = document.createElement('option');
  optAll.value = '';
  optAll.textContent = 'Все категории';
  el.libCatFilter.appendChild(optAll);
  cats.forEach(c => {
    const opt = document.createElement('option');
    opt.value = c.id; opt.textContent = c.name;
    el.libCatFilter.appendChild(opt);
  });
  if (current) el.libCatFilter.value = current;
  syncSelectButton(el.libCatFilter, el.libCatFilterBtn, 'Все категории');
}
el.libCatFilter.addEventListener('change', renderTplList);
el.libCatFilterBtn?.addEventListener('click', () => openSelectModal({
  title: 'Фильтр категорий',
  selectEl: el.libCatFilter,
  buttonEl: el.libCatFilterBtn,
  placeholder: 'Все категории',
}));
el.libSearch.addEventListener('input', renderTplList);

function renderTplList() {
  const catId = el.libCatFilter.value || '';
  const q = (el.libSearch.value || '').trim().toLowerCase();
  const allItems = state.db.templates
    .filter(t => !catId || t.catId === catId)
    .filter(t => q ? (t.title.toLowerCase().includes(q) || t.desc.toLowerCase().includes(q) || catName(t.catId).toLowerCase().includes(q)) : true)
    .slice()
    .sort((a, b) => {
      const ca = catName(a.catId).localeCompare(catName(b.catId));
      if (ca !== 0) return ca;
      if (a.mandatory !== b.mandatory) return a.mandatory ? -1 : 1;
      return a.title.localeCompare(b.title);
    });

  if (allItems.length === 0) {
    el.tplList.innerHTML = `<div class="cardHint">Пока нет задач. Нажми “Новая задача”.</div>`;
    return;
  }

  // Truncation logic
  const limit = 5;
  const isExpanded = state.ui.expandedTpl;
  const showMore = !isExpanded && allItems.length > limit;
  const items = showMore ? allItems.slice(0, limit) : allItems;

  el.tplList.innerHTML = '';
  items.forEach(t => {
    const row = document.createElement('div');
    row.className = 'item';
    row.innerHTML = `
      <div class="meta">
        <div class="topLine">
          <div class="title">${escapeHtml(t.title)}</div>
          <span class="badge">${escapeHtml(catName(t.catId))}</span>
        </div>
        <div class="sub">${escapeHtml(t.desc)}</div>
        <div class="badges">
          <span class="badge">${t.points} очк.</span>
          <span class="badge ${t.mandatory ? 'mand' : ''}">${t.mandatory ? 'обязательная' : 'необязательная'}</span>
          <span class="badge dim">давно: ${timeAgo(t.lastDoneAt)}</span>
        </div>
      </div>
      <div class="actions">
        <button class="iconBtn primary" title="Запланировать на выбранный день">＋</button>
        <button class="iconBtn" title="Редактировать">✎</button>
        <button class="iconBtn danger" title="Удалить">🗑</button>
      </div>
    `;
    const [btnAdd, btnEdit, btnDel] = row.querySelectorAll('button');
    btnAdd.addEventListener('click', () => {
      const dateISO = selectedDateISO();
      const r = scheduleTemplate(t.id, dateISO);
      if (!r.ok) toast(r.msg);
      else { toast('Запланировано.'); renderCalendar(); renderStatsCache(); renderYearChart(); }
    });
    btnEdit.addEventListener('click', () => openTaskModal(t.id));
    btnDel.addEventListener('click', () => {
      confirmSheet({
        title: 'Удалить задачу?',
        hint: 'Удалять можно только задачу, которая не запланирована в календаре.',
        confirmText: 'Удалить',
        danger: true,
        onConfirm: () => {
          const r = deleteTemplate(t.id);
          if (!r.ok) toast(r.msg);
          else { toast('Удалено.'); renderLibrary(); renderCalendar(); renderStatsCache(); renderYearChart(); }
        }
      });
    });
    el.tplList.appendChild(row);
  });

  if (showMore) {
    const btnBox = document.createElement('div');
    btnBox.style.textAlign = 'center';
    btnBox.style.marginTop = '4px';
    const btn = document.createElement('button');
    btn.className = 'btn ghost';
    btn.textContent = `Ещё ${allItems.length - limit}…`;
    btn.onclick = () => {
      state.ui.expandedTpl = true;
      renderTplList();
    };
    btnBox.appendChild(btn);
    el.tplList.appendChild(btnBox);
  }
}

function openTaskModal(tplId) {
  const tpl = tplId ? getTemplate(tplId) : null;
  const cats = state.db.categories.slice().sort((a, b) => a.name.localeCompare(b.name));

  const catOptions = cats.map(c => `<option value="${c.id}" ${tpl?.catId === c.id ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('');

  const body = `
    <div class="grid2">
      <label class="field">
        <span>Категория</span>
        <select id="mCat">${catOptions}</select>
      </label>

      <label class="field">
        <span>Баллы</span>
        <input type="number" id="mPoints" inputmode="numeric" placeholder="например, 10" value="${tpl ? String(tpl.points) : ''}" />
      </label>

      <label class="field" style="grid-column: 1 / -1;">
        <span>Название</span>
        <input type="text" id="mTitle" placeholder="например, Тренировка" value="${tpl ? escapeHtml(tpl.title) : ''}" />
      </label>

      <label class="field" style="grid-column: 1 / -1;">
        <span>Пояснение</span>
        <textarea id="mDesc" placeholder="что именно сделать, сколько, как…">${tpl ? escapeHtml(tpl.desc) : ''}</textarea>
      </label>

      <label class="field" style="grid-column: 1 / -1;">
        <span>Тип</span>
        <select id="mType">
          <option value="mandatory" ${tpl?.mandatory ? 'selected' : ''}>обязательная</option>
          <option value="optional" ${tpl && !tpl.mandatory ? 'selected' : ''}>необязательная</option>
        </select>
      </label>
    </div>
  `;

  openModal({
    title: tpl ? 'Редактировать задачу' : 'Новая задача',
    hint: 'Задача = шаблон. Её можно планировать на дни. Пояснение обязательно.',
    bodyHTML: body,
    footerHTML: `
      <button class="btn" id="mCancel">Отмена</button>
      <button class="btn primary" id="mSave">${tpl ? 'Сохранить' : 'Создать'}</button>
    `
  });

  $('#mCancel').addEventListener('click', closeModal);
  $('#mSave').addEventListener('click', () => {
    const payload = {
      id: tpl?.id,
      catId: $('#mCat').value,
      title: $('#mTitle').value,
      desc: $('#mDesc').value,
      points: $('#mPoints').value,
      mandatory: $('#mType').value === 'mandatory',
    };
    const r = upsertTemplate(payload);
    if (!r.ok) { toast(r.msg); return; }
    closeModal();
    toast('Готово.');
    renderLibrary();
    renderCalendar();
    renderStatsCache();
    renderYearChart();
  });
}

el.btnNewTask.addEventListener('click', () => {
  if (state.db.categories.length === 0) { toast('Сначала создай категорию.'); return; }
  openTaskModal(null);
});
el.btnAddCat.addEventListener('click', () => {
  const r = addCategory(el.newCatName.value);
  if (!r.ok) toast(r.msg);
  else {
    el.newCatName.value = '';
    toast('Категория добавлена.');
    renderLibrary();
    renderCalendar();
  }
});

el.btnDemo.addEventListener('click', seedDemo);
function seedDemo() {
  if (state.db.templates.length > 0) {
    if (!confirm('Добавить демо-задачи? (Ваши данные останутся)')) return;
  }
  const health = state.db.categories.find(c => c.name.toLowerCase() === 'здоровье')?.id || state.db.categories[0]?.id;
  const intel = state.db.categories.find(c => c.name.toLowerCase() === 'интеллект')?.id || state.db.categories[0]?.id;
  const add = (catId, title, desc, points, mandatory) => {
    state.db.templates.push({ id: uid(), catId, title, desc, points, mandatory, createdAt: Date.now(), lastDoneAt: 0 });
  };
  if (health) {
    add(health, 'Тренировка', '30–45 минут: зал / отжимания / кардио', 15, true);
    add(health, 'Сон', 'Лечь до 00:30, 7+ часов сна', 10, true);
    add(health, 'Вода', '2 литра воды за день', 6, false);
  }
  if (intel) {
    add(intel, 'Чтение', '20 страниц книги или 30 минут', 8, false);
    add(intel, 'Практика', '45 минут курса/задач/языка', 12, false);
  }
  saveDB();
  toast('Демо добавлено.');
  renderLibrary();
  renderCalendar();
  renderStatsCache();
  renderYearChart();
}

function renderSkillMap() {
  const svg = el.skillMap;
  if (!svg) return;

  state.ui.skillPos ||= (state.db.settings.skillPos ? JSON.parse(JSON.stringify(state.db.settings.skillPos)) : {});
  svg.innerHTML = '';
  svg.setAttribute('viewBox', '0 0 800 420');
  svg.style.touchAction = 'none';

  const isDark = document.body.classList.contains('dark');
  const cats = state.db.categories.slice().sort((a, b) => a.name.localeCompare(b.name));

  const cx = 240, cy = 215;
  const baseRadius = 165;

  const nowWeek = isoWeek(new Date());
  const weekItems = scheduleItemsForWeek(nowWeek.isoYear, nowWeek.week);
  const perCat = new Map();
  for (const it of weekItems) {
    if (it.done) perCat.set(it.tpl.catId, (perCat.get(it.tpl.catId) || 0) + it.tpl.points);
  }

  const goal = state.db.settings.weeklyGoal || 100;
  const catCount = Math.max(1, cats.length);
  const maxPerCat = goal / catCount;
  const { score } = computeWeekTotals(nowWeek.isoYear, nowWeek.week);
  const centerColor = scoreColor(score, goal);

  const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');

  // Neon glow filter
  const f = document.createElementNS('http://www.w3.org/2000/svg', 'filter');
  f.setAttribute('id', 'neonGlow');
  f.setAttribute('x', '-50%'); f.setAttribute('y', '-50%');
  f.setAttribute('width', '200%'); f.setAttribute('height', '200%');
  const fe1 = document.createElementNS('http://www.w3.org/2000/svg', 'feGaussianBlur');
  fe1.setAttribute('in', 'SourceGraphic'); fe1.setAttribute('stdDeviation', '4'); fe1.setAttribute('result', 'blur');
  const fe2 = document.createElementNS('http://www.w3.org/2000/svg', 'feMerge');
  const n1 = document.createElementNS('http://www.w3.org/2000/svg', 'feMergeNode'); n1.setAttribute('in', 'blur');
  const n2 = document.createElementNS('http://www.w3.org/2000/svg', 'feMergeNode'); n2.setAttribute('in', 'SourceGraphic');
  fe2.appendChild(n1); fe2.appendChild(n2);
  f.appendChild(fe1); f.appendChild(fe2);
  defs.appendChild(f);

  const mkGrad = (id, c1, c2) => {
    const g = document.createElementNS('http://www.w3.org/2000/svg', 'linearGradient');
    g.setAttribute('id', id);
    g.setAttribute('x1', '0%'); g.setAttribute('y1', '0%');
    g.setAttribute('x2', '0%'); g.setAttribute('y2', '100%');
    const s1 = document.createElementNS('http://www.w3.org/2000/svg', 'stop');
    s1.setAttribute('offset', '0%'); s1.setAttribute('stop-color', c1);
    const s2 = document.createElementNS('http://www.w3.org/2000/svg', 'stop');
    s2.setAttribute('offset', '100%'); s2.setAttribute('stop-color', c2);
    g.appendChild(s1); g.appendChild(s2);
    return g;
  };

  if (isDark) {
    defs.appendChild(mkGrad('ltCore', '#0B1220', '#0B1220'));
    defs.appendChild(mkGrad('ltNode', '#0B1220', '#0B1220'));
  } else {
    defs.appendChild(mkGrad('ltCore', '#FFFFFF', '#F2F2F7'));
    defs.appendChild(mkGrad('ltNode', '#FFFFFF', '#F6F7FB'));
  }

  // arrow marker
  const marker = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
  marker.setAttribute('id', 'ltArrow');
  marker.setAttribute('viewBox', '0 0 10 10');
  marker.setAttribute('refX', '9');
  marker.setAttribute('refY', '5');
  marker.setAttribute('markerUnits', 'strokeWidth');
  marker.setAttribute('markerWidth', '6');
  marker.setAttribute('markerHeight', '6');
  marker.setAttribute('orient', 'auto');
  const arrowPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  arrowPath.setAttribute('d', 'M 0 0 L 10 5 L 0 10 z');
  arrowPath.setAttribute('fill', isDark ? 'rgba(56,189,248,.45)' : 'rgba(17,24,39,.22)');
  marker.appendChild(arrowPath);
  defs.appendChild(marker);

  svg.appendChild(defs);

  const bgLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  const linksLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  const coreLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  const nodesLayer = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  svg.appendChild(bgLayer);
  svg.appendChild(linksLayer);
  svg.appendChild(coreLayer);
  svg.appendChild(nodesLayer);

  if (isDark) {
    // subtle starfield
    for (let i = 0; i < 220; i++) {
      const s = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      const x = 40 + Math.random() * 720;
      const y = 30 + Math.random() * 360;
      const r = Math.random() * 1.4;
      s.setAttribute('cx', x); s.setAttribute('cy', y); s.setAttribute('r', r);
      s.setAttribute('fill', 'rgba(255,255,255,' + (0.06 + Math.random() * 0.18) + ')');
      bgLayer.appendChild(s);
    }
  }

  // Center node
  const core = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  core.setAttribute('class', 'ltNode ltPulse');

  const coreBg = svgCircle(cx, cy, 66, 'url(#ltCore)', centerColor);
  coreBg.setAttribute('stroke-width', '1.2');
  coreBg.setAttribute('stroke-opacity', '0.3');
  if (isDark) {
    core.style.filter = `drop-shadow(0 0 12px ${centerColor})`;
  }
  core.appendChild(coreBg);

  const ring = svgCircle(cx, cy, 78, 'transparent', centerColor);
  ring.setAttribute('stroke-width', '3');
  ring.setAttribute('stroke-linecap', 'round');
  ring.setAttribute('stroke-dasharray', '16 12');
  ring.setAttribute('opacity', isDark ? '.95' : '.9');
  ring.setAttribute('class', '');
  core.appendChild(ring);

  core.appendChild(svgText(cx, cy - 8, 'Я', 22, isDark ? '#E5E7EB' : '#111827'));
  core.appendChild(svgText(cx, cy + 18, `${score}/${goal}`, 13, centerColor));
  coreLayer.appendChild(core);

  const n = Math.max(1, cats.length);
  const defaultPos = (idx) => {
    const a = (Math.PI * 2) * (idx / n) - Math.PI / 2;
    return { x: cx + Math.cos(a) * baseRadius, y: cy + Math.sin(a) * baseRadius };
  };
  const clampXY = (x, y) => ({ x: clamp(x, 60, 740), y: clamp(y, 60, 360) });

  const makeCurveD = (x1, y1, x2, y2) => {
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    const dx = x2 - x1, dy = y2 - y1;
    const len = Math.max(1, Math.hypot(dx, dy));
    const nx = -dy / len, ny = dx / len;
    const bend = clamp(len / 10, 10, 26);
    const cxp = mx + nx * bend;
    const cyp = my + ny * bend;
    return `M ${x1} ${y1} Q ${cxp} ${cyp} ${x2} ${y2}`;
  };

  cats.forEach((c, idx) => {
    const catScore = perCat.get(c.id) || 0;
    const col = catScore > 0 ? scoreColor(catScore, maxPerCat) : (isDark ? 'rgba(56,189,248,.55)' : 'rgba(148,163,184,.85)');

    const p0 = state.ui.skillPos[c.id] || defaultPos(idx);
    const p = clampXY(p0.x, p0.y);
    state.ui.skillPos[c.id] = p;

    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', makeCurveD(cx, cy, p.x, p.y));
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', isDark ? 'rgba(56,189,248,.22)' : 'rgba(17,24,39,.18)');
    path.setAttribute('stroke-width', isDark ? '2.4' : '2');
    path.setAttribute('stroke-linecap', 'round');
    path.setAttribute('marker-end', 'url(#ltArrow)');
    if (isDark) path.setAttribute('filter', 'url(#neonGlow)');
    linksLayer.appendChild(path);

    const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('class', 'ltNode');
    g.style.cursor = 'grab';
    if (isDark) {
      g.style.filter = `drop-shadow(0 0 10px ${col})`;
    }
    const bubble = svgCircle(p.x, p.y, 44, 'url(#ltNode)', col);
    bubble.setAttribute('stroke-width', '1.2');
    bubble.setAttribute('stroke-opacity', '0.3');
    g.appendChild(bubble);

    const nameY = p.y;
    const scoreY = p.y + 58;

    const label = svgText(p.x, nameY, c.name, 12.5, isDark ? '#E5E7EB' : '#111827');
    label.setAttribute('font-weight', 500);
    g.appendChild(label);
    let scoreText = null;

    if (catScore > 0) {
      scoreText = svgText(p.x, scoreY, `${catScore} очк.`, 12, col);
      scoreText.setAttribute('font-weight', 500);
      g.appendChild(scoreText);
    }

    nodesLayer.appendChild(g);

    // drag support
    const toSVGPoint = (evt) => {
      const pt = svg.createSVGPoint();
      pt.x = evt.clientX; pt.y = evt.clientY;
      const ctm = svg.getScreenCTM();
      if (!ctm) return { x: p.x, y: p.y };
      const inv = ctm.inverse();
      const sp = pt.matrixTransform(inv);
      return { x: sp.x, y: sp.y };
    };

    let dragging = false;
    let offset = { x: 0, y: 0 };

    const startDrag = (evt) => {
      evt.preventDefault();
      evt.stopPropagation();
      dragging = true;
      g.style.cursor = 'grabbing';
      try { g.setPointerCapture(evt.pointerId); } catch (_) { }
      const sp = toSVGPoint(evt);
      offset.x = sp.x - state.ui.skillPos[c.id].x;
      offset.y = sp.y - state.ui.skillPos[c.id].y;
    };

    const moveDrag = (evt) => {
      if (!dragging) return;
      const sp = toSVGPoint(evt);
      const np = clampXY(sp.x - offset.x, sp.y - offset.y);
      state.ui.skillPos[c.id] = np;

      bubble.setAttribute('cx', np.x); bubble.setAttribute('cy', np.y);

      label.setAttribute('x', np.x); label.setAttribute('y', np.y);
      if (scoreText) { scoreText.setAttribute('x', np.x); scoreText.setAttribute('y', np.y + 58); }

      path.setAttribute('d', makeCurveD(cx, cy, np.x, np.y));
    };

    const endDrag = (evt) => {
      if (!dragging) return;
      dragging = false;
      g.style.cursor = 'grab';
      try { g.releasePointerCapture(evt.pointerId); } catch (_) { }
      state.db.settings.skillPos = state.ui.skillPos;
      saveDB();
    };

    g.addEventListener('pointerdown', startDrag);
    g.addEventListener('pointerup', endDrag);
    g.addEventListener('pointercancel', endDrag);
    g.addEventListener('pointermove', moveDrag);
  });

  const caption = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  caption.setAttribute('x', 560);
  caption.setAttribute('y', 24);
  caption.setAttribute('fill', isDark ? 'rgba(235,235,245,.55)' : '#6B7280');
  caption.setAttribute('font-size', 12);
  caption.setAttribute('font-weight', 600);
  caption.textContent = `Текущая неделя: ${nowWeek.week} • ${nowWeek.isoYear}`;
  svg.appendChild(caption);
}

function svgOrbit(cx, cy, r, stroke) {
  const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  c.setAttribute('cx', cx); c.setAttribute('cy', cy);
  c.setAttribute('r', r);
  c.setAttribute('fill', 'transparent');
  c.setAttribute('stroke', stroke);
  c.setAttribute('stroke-width', 2);
  c.setAttribute('stroke-dasharray', '2 10');
  c.setAttribute('opacity', '.9');
  return c;
}
function svgCircle(cx, cy, r, fill, stroke) {
  const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  c.setAttribute('cx', cx); c.setAttribute('cy', cy);
  c.setAttribute('r', r);
  c.setAttribute('fill', fill);
  c.setAttribute('stroke', stroke);
  c.setAttribute('stroke-width', 4);
  return c;
}
function svgLine(x1, y1, x2, y2, stroke) {
  const l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  l.setAttribute('x1', x1); l.setAttribute('y1', y1);
  l.setAttribute('x2', x2); l.setAttribute('y2', y2);
  l.setAttribute('stroke', stroke);
  l.setAttribute('stroke-width', 2);
  return l;
}
function svgText(x, y, text, size, color) {
  const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  t.setAttribute('x', x); t.setAttribute('y', y);
  t.setAttribute('fill', color);
  t.setAttribute('font-size', size);
  t.setAttribute('font-weight', 500);
  t.setAttribute('text-anchor', 'middle');
  t.setAttribute('dominant-baseline', 'middle');
  t.textContent = text;
  return t;
}

function scheduleItemsForWeek(isoYear, week) {
  return state.db.schedule
    .map(s => ({ ...s, dateObj: parseISODate(s.date), tpl: getTemplate(s.templateId) }))
    .filter(s => {
      const w = isoWeek(s.dateObj);
      return w.isoYear === isoYear && w.week === week;
    })
    .filter(s => s.tpl);
}
function computeWeekTotals(isoYear, week) {
  const items = scheduleItemsForWeek(isoYear, week);
  let done = 0, planned = 0, doneCount = 0;
  for (const it of items) {
    planned += it.tpl.points;
    if (it.done) { done += it.tpl.points; doneCount += 1; }
  }
  return { score: done, planned, doneCount, totalCount: items.length, items };
}
function isoWeekDateRange(isoYear, week) {
  const jan4 = new Date(Date.UTC(isoYear, 0, 4));
  const jan4Day = jan4.getUTCDay() || 7;
  const week1Mon = new Date(jan4);
  week1Mon.setUTCDate(jan4.getUTCDate() - (jan4Day - 1));
  const mon = new Date(week1Mon);
  mon.setUTCDate(week1Mon.getUTCDate() + (week - 1) * 7);
  const sun = new Date(mon);
  sun.setUTCDate(mon.getUTCDate() + 6);
  const toISO = (d) => new Date(d.getTime()).toISOString().slice(0, 10);
  return { startISO: toISO(mon), endISO: toISO(sun) };
}

function renderStats() {
  renderStatsCache();
  renderYearChart();
  if (!state.ui.selectedWeek) state.ui.selectedWeek = isoWeek(new Date());
  renderWeekReview(state.ui.selectedWeek.isoYear, state.ui.selectedWeek.week);
}

function updateYearLabels() {
  const year = state.ui.activeYear || new Date().getFullYear();
  if (el.yearTitle) el.yearTitle.textContent = year;
  const appName = state.db.settings?.appName || 'Life Tracker';
  document.title = `${appName} — ${year}`;
}

function setActiveYear(year, opts = {}) {
  const next = Number(year);
  if (!Number.isFinite(next)) return;
  const prev = state.ui.activeYear;
  state.ui.activeYear = next;
  if (prev !== next) {
    state.ui.selectedWeekIndex = null;
    const ref = opts.referenceDate instanceof Date ? opts.referenceDate : new Date(next, 0, 4);
    state.ui.selectedWeek = isoWeek(ref);
  }
  updateYearLabels();
  if (opts.refresh !== false && prev !== next) {
    renderStatsCache();
    renderYearChart();
  }
}

function shiftAuditMonth(delta) {
  let m = state.ui.auditMonth || 1;
  m += delta;
  m = clamp(m, 1, 12);
  state.ui.auditMonth = m;
}

function renderAudit() {
  renderAuditCalendar();
  renderAuditDayList();
}

function renderAuditCalendar() {
  const y = state.ui.activeYear || new Date().getFullYear();
  const m = state.ui.auditMonth || 1;

  if (el.auditMonthLabel) {
    const monthNames = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
    el.auditMonthLabel.textContent = `${monthNames[m - 1]} ${y}`;
  }

  if (!el.auditGrid) return;
  el.auditGrid.innerHTML = '';

  const first = new Date(Date.UTC(y, m - 1, 1));
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const weekday = (first.getUTCDay() + 6) % 7; // Mon=0

  const totalCells = weekday + daysInMonth;
  const rows = Math.ceil(totalCells / 7);
  const cells = rows * 7;

  const today = todayISO();
  const selected = state.ui.auditDate || today;

  const counts = new Map();
  for (const s of state.db.schedule) {
    if (!s.date) continue;
    if (!s.date.startsWith(`${y}-`)) continue;
    counts.set(s.date, (counts.get(s.date) || 0) + 1);
  }

  for (let i = 0; i < cells; i++) {
    const dayNum = i - weekday + 1;
    const cell = document.createElement('div');

    if (dayNum < 1 || dayNum > daysInMonth) {
      cell.className = 'auditDay isEmpty';
      el.auditGrid.appendChild(cell);
      continue;
    }

    const dd = String(dayNum).padStart(2, '0');
    const mm = String(m).padStart(2, '0');
    const dateISO = `${y}-${mm}-${dd}`;

    cell.className = 'auditDay';
    if (dateISO === today) cell.classList.add('isToday');
    if (dateISO === selected) cell.classList.add('isSelected');

    const num = document.createElement('div');
    num.className = 'auditDayNum';
    num.textContent = String(dayNum);
    cell.appendChild(num);

    const c = counts.get(dateISO) || 0;
    if (c > 0) {
      const b = document.createElement('div');
      b.className = 'auditBadge';
      b.textContent = c;
      cell.appendChild(b);
    }

    cell.addEventListener('click', () => {
      setSelectedDateISO(dateISO);
      renderAuditCalendar();
      renderAuditDayList();
      renderMiniCalendar();
      renderDayList();
      renderQuickList();
    });

    el.auditGrid.appendChild(cell);
  }
}

function setSelectedDateISO(dateISO, opts = {}) {
  if (!dateISO) return;
  if (el.datePick) el.datePick.value = dateISO;
  state.ui.auditDate = dateISO;

  const d = parseISODate(dateISO);
  if (opts.updateActiveYear !== false) {
    setActiveYear(d.getFullYear(), { referenceDate: d });
  }
  if (opts.updateMiniMonth !== false) {
    state.ui.miniYear = d.getFullYear();
    state.ui.miniMonth = d.getMonth() + 1;
  }

  state.ui.auditMonth = d.getMonth() + 1;
}

function formatRuDate(dateISO) {
  try {
    const d = parseISODate(dateISO);
    return d.toLocaleDateString('ru', { weekday: 'short', day: 'numeric', month: 'long' });
  } catch {
    return dateISO;
  }
}

function renderMiniCalendar() {
  if (!el.miniGrid || !el.miniMonthLabel) return;
  const y = state.ui.miniYear;
  const m = state.ui.miniMonth;
  const monthNames = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];
  el.miniMonthLabel.textContent = `${monthNames[m - 1]} ${y}`;

  const selected = selectedDateISO();
  if (el.miniSelectedText) el.miniSelectedText.textContent = formatRuDate(selected);

  // Counts (dots) for this month
  const counts = new Map();
  for (const s of state.db.schedule) {
    if (!s.date) continue;
    if (!s.date.startsWith(`${y}-${String(m).padStart(2, '0')}-`)) continue;
    counts.set(s.date, (counts.get(s.date) || 0) + 1);
  }

  el.miniGrid.innerHTML = '';

  const first = new Date(Date.UTC(y, m - 1, 1));
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const weekday = (first.getUTCDay() + 6) % 7; // Mon=0

  const totalCells = weekday + daysInMonth;
  const rows = Math.ceil(totalCells / 7);
  const cells = rows * 7;

  const today = todayISO();

  for (let i = 0; i < cells; i++) {
    const dayNum = i - weekday + 1;
    const cell = document.createElement('div');
    if (dayNum < 1 || dayNum > daysInMonth) {
      cell.className = 'miniDay isEmpty';
      el.miniGrid.appendChild(cell);
      continue;
    }

    const dd = String(dayNum).padStart(2, '0');
    const mm = String(m).padStart(2, '0');
    const dateISO = `${y}-${mm}-${dd}`;

    cell.className = 'miniDay';
    if (dateISO === today) cell.classList.add('isToday');
    if (dateISO === selected) cell.classList.add('isSelected');

    const num = document.createElement('div');
    num.className = 'miniDayNum';
    num.textContent = String(dayNum);
    cell.appendChild(num);

    if ((counts.get(dateISO) || 0) > 0) {
      const dot = document.createElement('div');
      dot.className = 'miniDot';
      cell.appendChild(dot);
    }

    cell.addEventListener('click', () => {
      setSelectedDateISO(dateISO);
      renderMiniCalendar();
      // keep other screens in sync
      renderDayList();
      renderQuickList();
      renderAudit();
    });

    el.miniGrid.appendChild(cell);
  }
}

function auditItemsForDate(dateISO) {
  return state.db.schedule
    .filter(s => s.date === dateISO)
    .map(s => ({ ...s, tpl: getTemplate(s.templateId) }))
    .filter(s => s.tpl);
}

function renderAuditDayList() {
  const dateISO = state.ui.auditDate || todayISO();
  if (el.auditDateLabel) el.auditDateLabel.textContent = dateISO;

  const allItems = auditItemsForDate(dateISO);
  if (!el.auditDayList) return;

  if (allItems.length === 0) {
    el.auditDayList.innerHTML = `<div class="cardHint">На ${dateISO} ничего не запланировано.</div>`;
    return;
  }

  // Truncation logic
  const limit = 5;
  const isExpanded = state.ui.expandedAudit;
  const showMore = !isExpanded && allItems.length > limit;
  const items = showMore ? allItems.slice(0, limit) : allItems;

  el.auditDayList.innerHTML = '';
  items.forEach(s => {
    const t = s.tpl;
    const row = document.createElement('div');
    row.className = 'item';
    row.innerHTML = `
      <div class="meta">
        <div class="topLine">
          <div class="title">${escapeHtml(t.title)}</div>
          <div class="points">${t.points} очк.</div>
        </div>
        ${t.note ? `<div class="desc">${escapeHtml(t.note)}</div>` : ''}
        <div class="badges">
          <span class="badge ${t.mandatory ? 'mand' : ''}">${t.mandatory ? 'обязательная' : 'необязательная'}</span>
          ${s.done ? '<span class="badge done">сделано</span>' : '<span class="badge">не сделано</span>'}
        </div>
      </div>
    `;
    el.auditDayList.appendChild(row);
  });

  if (showMore) {
    const btnBox = document.createElement('div');
    btnBox.style.textAlign = 'center';
    btnBox.style.marginTop = '4px';
    const btn = document.createElement('button');
    btn.className = 'btn ghost';
    btn.textContent = `Ещё ${allItems.length - limit}…`;
    btn.onclick = () => {
      state.ui.expandedAudit = true;
      renderAuditDayList();
    };
    btnBox.appendChild(btn);
    el.auditDayList.appendChild(btnBox);
  }
}

function makeHint(text) {
  const d = document.createElement('div');
  d.className = 'cardHint';
  d.textContent = text;
  return d;
}
function taskMiniRow(tpl, { rightPrimary } = {}) {
  const row = document.createElement('div');
  row.className = 'item';
  row.innerHTML = `
    <div class="meta">
      <div class="topLine">
        <div class="title">${escapeHtml(tpl.title)}</div>
        <span class="badge">${escapeHtml(catName(tpl.catId))}</span>
      </div>
      <div class="sub">${escapeHtml(tpl.desc)}</div>
      <div class="badges">
        <span class="badge">${tpl.points} очк.</span>
        <span class="badge ${tpl.mandatory ? 'mand' : ''}">${tpl.mandatory ? 'обязательная' : 'необязательная'}</span>
        <span class="badge dim">давно: ${timeAgo(tpl.lastDoneAt)}</span>
      </div>
    </div>
    <div class="actions">
      ${rightPrimary ? `<button class="iconBtn primary">${escapeHtml(rightPrimary.label)}</button>` : ''}
      <button class="iconBtn">i</button>
    </div>
  `;
  const buttons = row.querySelectorAll('button');
  const infoBtn = buttons[buttons.length - 1];
  infoBtn.addEventListener('click', () => openTaskModal(tpl.id));
  if (rightPrimary) {
    const pBtn = buttons[0];
    pBtn.addEventListener('click', rightPrimary.onClick);
  }
  return row;
}
function suggestOptionalTasksForWeek(isoYear, week, deficit) {
  const items = scheduleItemsForWeek(isoYear, week);
  const scheduledTplIds = new Set(items.map(i => i.templateId));
  const pool = state.db.templates
    .filter(t => !t.mandatory)
    .filter(t => !scheduledTplIds.has(t.id))
    .slice()
    .sort((a, b) => (a.lastDoneAt || 0) - (b.lastDoneAt || 0));
  let sum = 0;
  const pick = [];
  for (const t of pool) {
    pick.push(t);
    sum += t.points;
    if (sum >= deficit && pick.length >= 2) break;
    if (pick.length >= 6) break;
  }
  if (pick.length === 0) {
    const rnd = state.db.templates.filter(t => !scheduledTplIds.has(t.id));
    rnd.sort(() => Math.random() - 0.5);
    for (const t of rnd.slice(0, 3)) { pick.push(t); sum += t.points; }
  }
  return { items: pick, sum };
}
function renderWeekReview(isoYear, week) {
  const goal = state.db.settings.weeklyGoal || 100;
  const { score, planned, doneCount, totalCount, items } = computeWeekTotals(isoYear, week);
  const col = scoreColor(score, goal);
  const pct = planned > 0 ? Math.round((score / planned) * 100) : 0;

  el.weekSummary.innerHTML = `
    <div style="display:flex; align-items:center; justify-content:space-between; gap: 10px; flex-wrap: wrap;">
      <div>Неделя <b>${week}</b> • <b>${isoYear}</b></div>
      <div style="font-size: 18px; color: ${col};"> ${score} / ${goal} </div>
    </div>
    <div style="margin-top: 8px; font-weight: 800;">
      План: ${planned} очк. • Выполнено задач: ${doneCount}/${totalCount} ${planned > 0 ? `• Закрыто: ${pct}%` : ''}
    </div>
  `;

  const todo = items.filter(x => !x.done);
  const todoMand = todo.filter(x => x.tpl.mandatory);
  const todoOpt = todo.filter(x => !x.tpl.mandatory);

  el.weekLeft.innerHTML = '';
  if (todo.length === 0) {
    el.weekLeft.innerHTML = `<div class="cardHint">На этой неделе по плану всё сделано. Красиво.</div>`;
  } else {
    const blocks = [
      { title: 'Обязательные', arr: todoMand },
      { title: 'Остальное', arr: todoOpt },
    ];
    blocks.forEach(b => {
      if (b.arr.length === 0) return;
      const header = document.createElement('div');
      header.className = 'cardHint';
      header.innerHTML = `<b>${b.title}</b>`;
      el.weekLeft.appendChild(header);
      b.arr.forEach(it => {
        el.weekLeft.appendChild(taskMiniRow(it.tpl, {
          rightPrimary: {
            label: 'Показать день', onClick: () => {
              setSelectedDateISO(it.date);
              showScreen('calendar');
              renderMiniCalendar();
              renderDayList();
              renderQuickList();
              renderAudit();
              toast('Открыт день задачи.');
            }
          }
        }));
      });
    });
  }

  const deficit = Math.max(0, goal - planned);
  el.weekSuggest.innerHTML = '';
  if (deficit === 0) {
    el.weekSuggest.appendChild(makeHint('По плану цель уже закрыта.'));
  } else {
    const pick = suggestOptionalTasksForWeek(isoYear, week, deficit);
    const header = document.createElement('div');
    header.className = 'cardHint';
    header.innerHTML = `Не хватает по плану: <b>${deficit}</b> очк. Вот варианты (необязательные, давно не делал):`;
    el.weekSuggest.appendChild(header);
    if (pick.items.length === 0) {
      el.weekSuggest.appendChild(makeHint('Нет необязательных задач для подсказок.'));
    } else {
      pick.items.forEach(t => {
        el.weekSuggest.appendChild(taskMiniRow(t, {
          rightPrimary: {
            label: 'Запланировать', onClick: () => {
              const targetDate = selectedDateISO();
              const r = scheduleTemplate(t.id, targetDate);
              if (!r.ok) toast(r.msg);
              else {
                toast('Запланировано.');
                renderCalendar(); renderStatsCache(); renderYearChart(); renderWeekReview(isoYear, week);
              }
            }
          }
        }));
      });
      el.weekSuggest.appendChild(makeHint(`Эти варианты дадут примерно: ${pick.sum} очк.`));
    }
  }
}

function renderStatsCache() {
  const year = state.ui.activeYear || new Date().getFullYear();
  const maxW = weeksInISOYear(year);
  const goal = state.db.settings.weeklyGoal || 100;
  const weeks = [];
  for (let w = 1; w <= maxW; w++) {
    const totals = computeWeekTotals(year, w);
    const { startISO, endISO } = isoWeekDateRange(year, w);
    weeks.push({
      isoYear: year,
      week: w,
      score: totals.score,
      planned: totals.planned,
      doneCount: totals.doneCount,
      totalCount: totals.totalCount,
      startISO, endISO,
      color: scoreColor(totals.score, goal),
    });
  }
  state.cache.weeksYear = weeks;
  state.cache.year = year;
  renderSkillMap();
}

let chartCtx = null;
let chartHoverIndex = null;

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function bestWeek() {
  const weeks = state.cache.weeksYear;
  return weeks.reduce((best, w) => w.score > best.score ? w : best, weeks[0] || { week: 1, score: 0 });
}
function worstWeek() {
  const weeks = state.cache.weeksYear;
  return weeks.reduce((worst, w) => w.score < worst.score ? w : worst, weeks[0] || { week: 1, score: 0 });
}

function renderYearChart() {
  if (!el.yearChart) return;
  if (!chartCtx) chartCtx = el.yearChart.getContext('2d', { alpha: true });
  updateYearLabels();

  const canvas = el.yearChart;
  const dpr = window.devicePixelRatio || 1;
  const wrap = canvas.parentElement;
  const cssW = wrap.clientWidth - 20;
  const cssH = 180;
  canvas.style.width = cssW + 'px';
  canvas.style.height = cssH + 'px';
  canvas.width = Math.floor(cssW * dpr);
  canvas.height = Math.floor(cssH * dpr);

  const ctx = chartCtx;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const isDark = document.body.classList.contains('dark');
  const bg = isDark ? 'rgba(11,18,32,0.0)' : 'rgba(255,255,255,0.0)';
  const grid = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(17,24,39,0.10)';
  const text = isDark ? 'rgba(235,235,245,0.72)' : 'rgba(17,24,39,0.72)';

  const year = state.ui.activeYear || new Date().getFullYear();
  const weeks = (state.cache.year === year && state.cache.weeksYear.length)
    ? state.cache.weeksYear
    : (renderStatsCache(), state.cache.weeksYear);
  const goal = state.db.settings.weeklyGoal || 100;

  ctx.clearRect(0, 0, cssW, cssH);
  // subtle grid baseline in both themes
  ctx.save();
  ctx.strokeStyle = grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(10, cssH - 16);
  ctx.lineTo(cssW - 10, cssH - 16);
  ctx.stroke();
  ctx.restore();

  const pad = 10;
  const barAreaW = cssW - pad * 2;
  const barAreaH = cssH - pad * 2 - 18;
  const x0 = pad, y0 = pad;

  const n = weeks.length;
  const gap = n > 40 ? 2 : 4;
  const barW = Math.max(4, Math.floor((barAreaW - gap * (n - 1)) / n));

  const goalY = y0 + barAreaH - (barAreaH * 1.0);
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(17,24,39,.10)';
  ctx.beginPath();
  ctx.moveTo(x0, goalY);
  ctx.lineTo(x0 + barAreaW, goalY);
  ctx.stroke();

  weeks.forEach((w, i) => {
    const x = x0 + i * (barW + gap);
    const ratio = clamp(w.score / goal, 0, 1.25);
    const h = Math.round(barAreaH * Math.min(1.0, ratio));
    const y = y0 + (barAreaH - h);
    const r = Math.min(6, Math.floor(barW / 2));
    ctx.fillStyle = w.color;
    roundRect(ctx, x, y, barW, h, r);
    ctx.fill();

    const isSel = state.ui.selectedWeekIndex === i;
    const isHover = chartHoverIndex === i;
    if (isSel || isHover) {
      ctx.lineWidth = 2;
      ctx.strokeStyle = isSel ? 'rgba(0,122,255,.9)' : 'rgba(17,24,39,.18)';
      roundRect(ctx, x - 1, y - 1, barW + 2, h + 2, r);
      ctx.stroke();
    }
  });

  ctx.fillStyle = 'rgba(107,114,128,.95)';
  ctx.font = '12px -apple-system, BlinkMacSystemFont, SF Pro Text, Arial';
  ctx.textAlign = 'left';
  ctx.fillText(`Недели ${year}`, x0, cssH - 8);

  const best = bestWeek();
  const worst = worstWeek();
  const sum = weeks.reduce((a, w) => a + w.score, 0);
  const avg = weeks.length ? Math.round(sum / weeks.length) : 0;
  el.yearMeta.innerHTML = `Лучшее: <b>неделя ${best.week}</b> (${best.score} очк.) • Худшее: <b>неделя ${worst.week}</b> (${worst.score} очк.) • Среднее: <b>${avg}</b> очк./нед.`;

  if (!canvas._ltBound) {
    canvas._ltBound = true;
    canvas.addEventListener('mousemove', onChartMove);
    canvas.addEventListener('mouseleave', () => { chartHoverIndex = null; renderYearChart(); });
    canvas.addEventListener('click', onChartClick);
    window.addEventListener('resize', () => renderYearChart());
  }
}
function onChartMove(e) {
  const canvas = el.yearChart;
  const rect = canvas.getBoundingClientRect();
  const x = e.clientX - rect.left;

  const weeks = state.cache.weeksYear;
  const wrap = canvas.parentElement;
  const cssW = wrap.clientWidth - 20;
  const pad = 10;
  const barAreaW = cssW - pad * 2;
  const n = weeks.length;
  const gap = n > 40 ? 2 : 4;
  const barW = Math.max(4, Math.floor((barAreaW - gap * (n - 1)) / n));

  const i = Math.floor((x - pad) / (barW + gap));
  if (i >= 0 && i < n) {
    if (chartHoverIndex !== i) {
      chartHoverIndex = i;
      const w = weeks[i];
      canvas.title = `Неделя ${w.week}: ${w.score} очк. (план ${w.planned})`;
      renderYearChart();
    }
  } else if (chartHoverIndex !== null) {
    chartHoverIndex = null;
    renderYearChart();
  }
}
function onChartClick() {
  if (chartHoverIndex == null) return;
  const w = state.cache.weeksYear[chartHoverIndex];
  state.ui.selectedWeek = { isoYear: w.isoYear, week: w.week };
  state.ui.selectedWeekIndex = chartHoverIndex;
  renderWeekReview(w.isoYear, w.week);
  toast(`Открыта неделя ${w.week}.`);
}

el.btnJumpBest.addEventListener('click', () => {
  const b = bestWeek();
  const idx = state.cache.weeksYear.findIndex(w => w.week === b.week);
  state.ui.selectedWeekIndex = idx;
  state.ui.selectedWeek = { isoYear: state.ui.activeYear, week: b.week };
  renderYearChart(); renderWeekReview(state.ui.activeYear, b.week);
});
el.btnJumpWorst.addEventListener('click', () => {
  const w = worstWeek();
  const idx = state.cache.weeksYear.findIndex(x => x.week === w.week);
  state.ui.selectedWeekIndex = idx;
  state.ui.selectedWeek = { isoYear: state.ui.activeYear, week: w.week };
  renderYearChart(); renderWeekReview(state.ui.activeYear, w.week);
});
el.btnResetYear.addEventListener('click', () => {
  state.ui.selectedWeekIndex = null;
  state.ui.selectedWeek = isoWeek(new Date());
  renderYearChart();
  renderWeekReview(state.ui.selectedWeek.isoYear, state.ui.selectedWeek.week);
});

el.btnReview.addEventListener('click', () => {
  state.ui.selectedWeek = isoWeek(new Date());
  renderWeekReview(state.ui.selectedWeek.isoYear, state.ui.selectedWeek.week);
  toast('Итоги обновлены.');
});
el.btnGoal.addEventListener('click', () => {
  const cur = state.db.settings.weeklyGoal || 100;
  const v = prompt('Цель на неделю (баллы):', String(cur));
  if (v === null) return;
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) { toast('Нужно число > 0.'); return; }
  state.db.settings.weeklyGoal = Math.round(n);
  saveDB();
  toast('Цель обновлена.');
  renderStatsCache(); renderYearChart(); renderSkillMap();
  const w = state.ui.selectedWeek || isoWeek(new Date());
  renderWeekReview(w.isoYear, w.week);
});

function exportJSON() {
  const blob = new Blob([JSON.stringify(state.db, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'life-tracker-data.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
el.btnQuickExport.addEventListener('click', exportJSON);

el.btnImport.addEventListener('click', () => {
  el.fileInput.value = '';
  el.fileInput.click();
});
el.fileInput.addEventListener('change', async () => {
  const file = el.fileInput.files?.[0];
  if (!file) return;
  try {
    const text = await file.text();
    const incoming = JSON.parse(text);
    state.db = migrateDB(incoming);
    saveDB();
    toast('Импорт выполнен.');
    applyTheme();
    renderAll();
  } catch (e) {
    console.error(e);
    toast('Не удалось импортировать JSON.');
  }
});

function renderAll() {
  renderNowChip();
  renderCalendar();
  updateDayOfWeek(); // ensure day label is correct
  renderLibrary();
  renderStatsCache();
  renderYearChart();
}

function ensureThemeSetting() {
  const s = state.db.settings || (state.db.settings = {});
  const t = s.theme;
  const isValid = (t === 'light' || t === 'dark');
  if (isValid) return;
  // migrate old 'system' or missing value to explicit light/dark (two themes only)
  const prefersDark = (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  s.theme = prefersDark ? 'dark' : 'light';
  saveDB();
}

(function init() {
  ensureThemeSetting();
  renderNowChip();
  applyUISettings();
  showScreen('calendar');
  state.ui.skillPos = (state.db.settings && state.db.settings.skillPos) ? state.db.settings.skillPos : {};
  // Audit calendar defaults
  const _t = new Date();
  setActiveYear(_t.getFullYear(), { referenceDate: _t, refresh: false });
  state.ui.auditMonth = _t.getMonth() + 1;
  state.ui.auditDate = todayISO();
  // Selected date source of truth
  setSelectedDateISO(state.ui.auditDate, { updateActiveYear: false });

  // Mini calendar controls
  if (el.miniPrev) el.miniPrev.addEventListener('click', () => {
    let y = state.ui.miniYear;
    let m = state.ui.miniMonth - 1;
    if (m < 1) { m = 12; y -= 1; }
    state.ui.miniYear = y; state.ui.miniMonth = m;
    renderMiniCalendar();
  });
  if (el.miniNext) el.miniNext.addEventListener('click', () => {
    let y = state.ui.miniYear;
    let m = state.ui.miniMonth + 1;
    if (m > 12) { m = 1; y += 1; }
    state.ui.miniYear = y; state.ui.miniMonth = m;
    renderMiniCalendar();
  });
  if (el.miniToday) el.miniToday.addEventListener('click', () => {
    setSelectedDateISO(todayISO());
    renderMiniCalendar();
    renderDayList();
    renderQuickList();
    renderAudit();
  });

  applyTheme();
  renderAll();
  initCropper();
  const themeBtn = document.getElementById('themeBtn');
  if (themeBtn) themeBtn.addEventListener('click', toggleTheme);
  if (!storageAvailable()) {
    // Inform user clearly why categories/tasks don't persist (or may not work) on file:// in iOS.
    setTimeout(() => {
      toast('⚠️ Хранилище браузера недоступно (часто бывает при открытии index.html как файл или в приватном режиме). Открой через http(s): например, запусти локальный сервер (python -m http.server) или залей на GitHub Pages.');
    }, 600);
  }
  const btnToggleCats = document.getElementById('btnToggleCats');
  if (btnToggleCats) {
    btnToggleCats.addEventListener('click', () => setCatsCollapsed(!state.ui.catsCollapsed));
  }
  setCatsCollapsed(state.ui.catsCollapsed);
  const btnToggleTpls = document.getElementById('btnToggleTpls');
  if (btnToggleTpls) {
    btnToggleTpls.addEventListener('click', () => {
      setTplsCollapsed(!state.ui.tplsCollapsed);
      saveDB();
    });
  }
  setTplsCollapsed(state.ui.tplsCollapsed);
}

)();
// --- Templates panel behavior (collapsed by default) ---
function updateTplPanelVisibility() {
  const panel = document.getElementById('tplPanel');
  const btn = document.getElementById('tplToggle');
  const name = document.getElementById('taskName');
  if (!panel || !btn || !name) return;

  const hasName = (name.value || '').trim().length > 0;
  const open = !!state.ui.tplPanelOpen && hasName;

  panel.style.display = open ? 'block' : 'none';
  btn.textContent = open ? 'Скрыть шаблоны' : 'Показать шаблоны';
  btn.disabled = !hasName;

  if (!hasName) {
    panel.style.display = 'none';
    btn.textContent = 'Показать шаблоны';
  }
}

function wireTaskModalUX() {
  const btn = document.getElementById('tplToggle');
  const name = document.getElementById('taskName');
  if (btn) {
    btn.addEventListener('click', () => {
      state.ui.tplPanelOpen = !state.ui.tplPanelOpen;
      updateTplPanelVisibility();
      if (state.ui.tplPanelOpen) renderTplList((name?.value) || '');
    });
  }
  if (name) {
    name.addEventListener('input', () => {
      updateTplPanelVisibility();
      if (state.ui.tplPanelOpen) renderTplList(name.value);
    });
  }
  updateTplPanelVisibility();
}

function applyTaskCatFromFilter() {
  const sel = document.getElementById('taskCat');
  if (!sel) return;
  const f = state.ui.catFilter || state.ui.libraryCatFilter || state.ui.currentCatFilter || null;
  if (f && f !== 'all' && f !== '*') {
    const ok = [...sel.options].some(o => o.value === f);
    if (ok) sel.value = f;
  }
}

function applyTheme() {
  const mode = state.db.settings.theme || 'light'; // light | dark
  document.body.classList.remove('dark', 'forceLight');
  if (mode === 'dark') {
    document.body.classList.add('dark');
  } else {
    // force light even if OS is dark
    document.body.classList.add('forceLight');
  }

  const themeBtn = document.getElementById('themeBtn');
  if (themeBtn) themeBtn.textContent = (mode === 'dark') ? '🌙' : '☀️';
}
function toggleTheme() {
  const cur = state.db.settings.theme || 'light';
  const next = (cur === 'dark') ? 'light' : 'dark';
  state.db.settings.theme = next;
  saveDB();
  applyTheme();
  renderSkillMap();
  renderYearChart();
  toast(next === 'dark' ? 'Тема: тёмная' : 'Тема: светлая');
}

function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function toggleCategories() {
  state.ui.catsCollapsed = !state.ui.catsCollapsed;
  saveDB();
  renderLibrary();
}

function setCatsCollapsed(v) {
  state.ui.catsCollapsed = !!v;
  // update button label
  const b = document.getElementById('btnToggleCats');
  if (b) b.textContent = state.ui.catsCollapsed ? 'Показать категории' : 'Скрыть категории';
  renderCatList();
}

function setTplsCollapsed(v) {
  state.ui.tplsCollapsed = !!v;
  const b = document.getElementById('btnToggleTpls');
  const p = document.getElementById('tplPanelLib');
  if (b) b.textContent = state.ui.tplsCollapsed ? 'Показать шаблоны' : 'Скрыть шаблоны';
  if (p) p.style.display = state.ui.tplsCollapsed ? 'none' : 'block';
}

function applyUISettings() {
  const s = state.db.settings || (state.db.settings = {});
  // Logo
  const logo = s.logoDataUrl || '';
  if (el.appLogoImg) {
    const wrap = el.appLogoImg.closest('.icon');
    if (logo) {
      el.appLogoImg.src = logo;
      wrap?.classList.add('hasImg');
    } else {
      el.appLogoImg.removeAttribute('src');
      wrap?.classList.remove('hasImg');
    }
  }
  // App Name
  if (s.appName) {
    const titleEl = $('.brandTitle');
    if (titleEl) titleEl.textContent = s.appName;
  }
  updateYearLabels();
  // Tab labels & icons
  const labels = s.tabLabels || {};
  const icons = s.tabIcons || {};
  el.tabBtns.forEach(btn => {
    const screen = btn.dataset.screen;
    const lblEl = btn.querySelector('.tabLbl');
    const icoEl = btn.querySelector('.tabIco');
    if (lblEl && labels[screen]) lblEl.textContent = labels[screen];
    if (icoEl) {
      const icon = icons[screen];
      if (icon) {
        icoEl.innerHTML = `<img class="tabIconImg" alt="" src="${icon}">`;
      } else {
        // if previously img, restore default emoji by leaving as-is (we keep current text if no custom)
        const hasImg = icoEl.querySelector('img');
        if (hasImg) {
          // fallback per screen
          const fallback = { calendar: '📅', audit: '🗓️', library: '🧩', stats: '📈', settings: '⚙️' }[screen] || '•';
          icoEl.textContent = fallback;
        }
      }
    }
  });
}

// === IMAGE CROPPER LOGIC ===
let cropperState = {
  img: null,
  x: 0, y: 0,
  scale: 1,
  startMouseX: 0, startMouseY: 0,
  startX: 0, startY: 0,
  isDragging: false,
  onSave: null
};

function initCropper() {
  if (!el.cropperViewport) return;

  const ctx = el.cropperCanvas.getContext('2d');

  const startDrag = (ex, ey) => {
    cropperState.isDragging = true;
    cropperState.startMouseX = ex;
    cropperState.startMouseY = ey;
    cropperState.startX = cropperState.x;
    cropperState.startY = cropperState.y;
  };

  const onDrag = (ex, ey) => {
    if (!cropperState.isDragging) return;
    cropperState.x = cropperState.startX + (ex - cropperState.startMouseX);
    cropperState.y = cropperState.startY + (ey - cropperState.startMouseY);
    drawCropper();
  };

  const endDrag = () => {
    cropperState.isDragging = false;
  };

  el.cropperViewport.onmousedown = (e) => startDrag(e.clientX, e.clientY);
  window.onmousemove = (e) => onDrag(e.clientX, e.clientY);
  window.onmouseup = endDrag;

  el.cropperViewport.ontouchstart = (e) => {
    const t = e.touches[0];
    startDrag(t.clientX, t.clientY);
  };
  el.cropperViewport.ontouchmove = (e) => {
    const t = e.touches[0];
    onDrag(t.clientX, t.clientY);
  };
  el.cropperViewport.ontouchend = endDrag;

  el.cropperScale.oninput = () => {
    cropperState.scale = parseFloat(el.cropperScale.value);
    drawCropper();
  };

  el.cropperSave.onclick = () => {
    const finalData = getCroppedDataUrl();
    cropperState.onSave?.(finalData);
    closeCropper();
  };

  el.cropperClose.onclick = closeCropper;
}

function drawCropper() {
  const ctx = el.cropperCanvas.getContext('2d');
  const img = cropperState.img;
  if (!img) return;

  ctx.clearRect(0, 0, el.cropperCanvas.width, el.cropperCanvas.height);
  const sw = img.width * cropperState.scale;
  const sh = img.height * cropperState.scale;

  ctx.drawImage(img, cropperState.x, cropperState.y, sw, sh);
}

function openCropper(file, onSave) {
  const reader = new FileReader();
  reader.onload = (e) => {
    const img = new Image();
    img.onload = () => {
      cropperState.img = img;
      cropperState.onSave = onSave;

      const vW = 300;
      const vH = 300;
      el.cropperCanvas.width = vW;
      el.cropperCanvas.height = vH;

      // Initial scale to fit
      const s = Math.max(vW / img.width, vH / img.height);
      cropperState.scale = s;
      el.cropperScale.value = s;
      el.cropperScale.min = s * 0.5;
      el.cropperScale.max = s * 5;

      // Center image
      cropperState.x = (vW - img.width * s) / 2;
      cropperState.y = (vH - img.height * s) / 2;

      drawCropper();
      el.cropperBackdrop.classList.remove('isHidden');
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function closeCropper() {
  el.cropperBackdrop.classList.add('isHidden');
  cropperState.img = null;
}

function getCroppedDataUrl() {
  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = 300;
  tempCanvas.height = 300;
  const ctx = tempCanvas.getContext('2d');

  // Draw the current view onto a square canvas
  const img = cropperState.img;
  const sw = img.width * cropperState.scale;
  const sh = img.height * cropperState.scale;
  ctx.drawImage(img, cropperState.x, cropperState.y, sw, sh);

  return tempCanvas.toDataURL('image/png');
}

function renderSettings() {
  const s = state.db.settings || (state.db.settings = {});
  s.tabLabels ||= {};
  s.tabIcons ||= {};
  s.notes ||= '';

  // App Name
  if (el.appNameInput) {
    el.appNameInput.value = s.appName || 'Life Tracker';
    el.appNameInput.oninput = () => {
      s.appName = el.appNameInput.value.trim() || 'Life Tracker';
      applyUISettings();
      saveDB();
    };
  }

  // Notes
  if (el.settingsNotes) {
    el.settingsNotes.value = s.notes;
    el.settingsNotes.oninput = () => {
      s.notes = el.settingsNotes.value;
      saveDB();
    };
  }

  // Build tab config rows
  const tabs = [
    { screen: 'calendar', title: 'Календарь', defIco: '📅' },
    { screen: 'audit', title: 'Проверить', defIco: '🗓️' },
    { screen: 'library', title: 'Библиотека', defIco: '🧩' },
    { screen: 'stats', title: 'Статистика', defIco: '📈' },
    { screen: 'settings', title: 'Настройки', defIco: '⚙️' },
  ];
  if (el.tabsCfg) {
    el.tabsCfg.innerHTML = '';
    for (const t of tabs) {
      const row = document.createElement('div');
      row.className = 'tabsCfgRow';
      row.innerHTML = `
        <div class="lbl">${t.title}</div>
        <div class="iconPreview" id="pv_${t.screen}">${s.tabIcons[t.screen] ? `<img alt="" src="${s.tabIcons[t.screen]}">` : t.defIco}</div>
        <input class="search" type="text" id="lbl_${t.screen}" placeholder="Название" value="${escapeHtml(s.tabLabels[t.screen] || t.title)}" />
        <input class="fileHidden" type="file" id="ico_${t.screen}" accept="image/png,image/webp,image/jpeg" /><div class="fileRow">  <button class="btn" type="button" id="pick_${t.screen}">Прикрепить</button>  <div class="fileName" id="name_${t.screen}">Файл не выбран</div></div>
        <button class="btn" id="clr_${t.screen}">Сброс</button>
      `;
      el.tabsCfg.appendChild(row);

      const lbl = row.querySelector(`#lbl_${t.screen}`);
      lbl.addEventListener('input', () => {
        s.tabLabels[t.screen] = lbl.value.trim() || t.title;
        applyUISettings(); saveDB();
      });

      const file = row.querySelector(`#ico_${t.screen}`);
      const pick = row.querySelector(`#pick_${t.screen}`);
      const name = row.querySelector(`#name_${t.screen}`);
      if (pick) pick.addEventListener('click', () => file.click());

      file.addEventListener('change', async () => {
        const f = file.files && file.files[0];
        if (!f) return;
        openCropper(f, (data) => {
          if (name) name.textContent = f.name;
          s.tabIcons[t.screen] = data;
          const pv = row.querySelector(`#pv_${t.screen}`);
          if (pv) pv.innerHTML = `<img alt="" src="${data}">`;
          applyUISettings(); saveDB();
        });
      });

      const clr = row.querySelector(`#clr_${t.screen}`);
      clr.addEventListener('click', () => {
        delete s.tabIcons[t.screen];
        delete s.tabLabels[t.screen];
        const pv = row.querySelector(`#pv_${t.screen}`);
        if (pv) pv.textContent = t.defIco;
        if (name) name.textContent = 'Файл не выбран';
        lbl.value = t.title;
        applyUISettings(); saveDB();
      });
    }
  }

  // Logo upload
  if (el.logoFile) {
    el.logoFile.value = '';
    if (el.logoFileName) el.logoFileName.textContent = 'Файл не выбран';
    el.btnPickLogo && (el.btnPickLogo.onclick = () => el.logoFile.click());
    el.logoFile.onchange = async () => {
      const f = el.logoFile.files && el.logoFile.files[0];
      if (!f) return;
      openCropper(f, (data) => {
        if (el.logoFileName) el.logoFileName.textContent = f.name;
        s.logoDataUrl = data;
        applyUISettings(); saveDB();
      });
    };
  }
  el.btnClearLogo?.addEventListener('click', () => {
    delete s.logoDataUrl;
    applyUISettings(); saveDB();
  });

  // Reset UI
  el.btnResetUI?.addEventListener('click', () => {
    delete s.logoDataUrl;
    delete s.tabLabels;
    delete s.tabIcons;
    s.notes = s.notes || '';
    applyUISettings(); saveDB();
    renderSettings();
  });
  // === Import DB (JSON) ===
  if (el.importDBFile && el.btnPickImport && el.btnImportDB && el.importDBName) {
    el.importDBFile.value = '';
    el.importDBName.textContent = 'Файл не выбран';
    el.btnImportDB.disabled = true;

    el.btnPickImport.onclick = () => el.importDBFile.click();

    el.importDBFile.onchange = () => {
      const f = el.importDBFile.files && el.importDBFile.files[0];
      if (!f) {
        el.importDBName.textContent = 'Файл не выбран';
        el.btnImportDB.disabled = true;
        return;
      }
      el.importDBName.textContent = f.name;
      el.btnImportDB.disabled = false;
    };

    el.btnImportDB.onclick = async () => {
      try {
        const f = el.importDBFile.files && el.importDBFile.files[0];
        if (!f) return toast('Сначала выбери JSON');
        const txt = await fileToText(f);
        const parsed = JSON.parse(txt);
        const next = migrateDB(parsed); // validates + fills defaults
        state.db = next;
        saveDB();
        applyTheme();
        applyUISettings();
        renderAll();
        toast('Импортировано');
        el.importDBFile.value = '';
        el.importDBName.textContent = 'Файл не выбран';
        el.btnImportDB.disabled = true;
      } catch (e) {
        console.error(e);
        toast('Ошибка импорта JSON');
      }
    };
  }

  // Delete All Data
  if (el.btnDeleteAll) {
    el.btnDeleteAll.onclick = () => {
      confirmSheet({
        title: 'Удалить все данные?',
        hint: 'Это действие необратимо. Приложение будет сброшено до начального состояния.',
        confirmText: 'Удалить всё',
        danger: true,
        onConfirm: () => {
          localStorage.removeItem(STORAGE_KEY);
          location.reload();
        }
      });
    };
  }

}


function fileToText(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsText(file);
  });
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}




// === Simple Day of Week Display ===
// === Simple Day of Week Display ===
function updateDayOfWeek() {
  const dateISO = (el.datePick && el.datePick.value) ? el.datePick.value : selectedDateISO();
  const dayLabel = document.getElementById('dateDayLabel');
  const dateLabel = document.getElementById('dateDateLabel');

  if (dateISO) {
    try {
      const d = parseISODate(dateISO);
      const dayNames = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
      if (dayLabel) dayLabel.textContent = dayNames[d.getDay()];
      if (dateLabel) dateLabel.textContent = d.toLocaleDateString('ru', { day: 'numeric', month: 'long', year: 'numeric' });
    } catch (e) {
      if (dayLabel) dayLabel.textContent = '—';
      if (dateLabel) dateLabel.textContent = dateISO;
    }
  } else {
    if (dateLabel) dateLabel.textContent = 'Выберите дату';
  }
}
