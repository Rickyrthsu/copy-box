'use strict';

// 所有資料都存在這個瀏覽器的 localStorage，不會送到任何伺服器。
const STORE_KEY = 'copybox.v2';
const ALL = '__all__';
const PINNED = '__pinned__';
const PREVIEW_BLOCKS = 3;

const $ = (sel) => document.querySelector(sel);
const els = {
  search: $('#search'),
  cats: $('#cats'),
  list: $('#list'),
  empty: $('#empty'),
  viewer: $('#viewer'),
  vTitle: $('#v-title'),
  vMeta: $('#v-meta'),
  vBlocks: $('#v-blocks'),
  vPin: $('#v-pin'),
  editor: $('#editor'),
  form: $('#editor-form'),
  editorTitle: $('#editor-title'),
  fTitle: $('#f-title'),
  fCat: $('#f-cat'),
  fBlocks: $('#f-blocks'),
  catOptions: $('#cat-options'),
  fileImport: $('#file-import'),
  toast: $('#toast'),
};

// 注意：等所有函式和常數都定義好之後，才在檔案最下面讀取資料
let state = { items: [] };
const ui = { cat: ALL, q: '', editingId: null, viewingId: null };

/* ---------- 資料 ---------- */

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function seed() {
  const now = Date.now();
  return [
    {
      id: uid(), title: '我家地址', category: '個人資料', pinned: true, uses: 0, updated: now,
      blocks: [
        { id: uid(), label: '中文', content: '（點這張卡片 → 編輯，換成你的中文地址）' },
        { id: uid(), label: '英文', content: '(Your address in English)' },
      ],
    },
    {
      id: uid(), title: '簡報 prompt', category: 'Prompt', pinned: false, uses: 0, updated: now - 1,
      blocks: [
        { id: uid(), label: '', content: '請幫我把以下內容整理成一份 10 頁的簡報。\n每一頁請給我：\n1. 標題\n2. 3 個重點（每點一句話）\n3. 建議放的圖或圖表\n\n內容如下：\n' },
      ],
    },
  ];
}

const str = (v, max) => (typeof v === 'string' ? v : v == null ? '' : String(v)).slice(0, max);

function cleanBlock(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const content = str(raw.content, 200000);
  if (!content.trim()) return null;
  return { id: str(raw.id, 40) || uid(), label: str(raw.label, 60).trim(), content };
}

function cleanItem(raw) {
  if (!raw || typeof raw !== 'object') return null;
  // 相容舊格式：一張卡片只有一個 content
  const rawBlocks = Array.isArray(raw.blocks) ? raw.blocks : [{ content: raw.content }];
  const blocks = rawBlocks.map(cleanBlock).filter(Boolean).slice(0, 50);
  const title = str(raw.title, 200).trim();
  if (!title && !blocks.length) return null;
  return {
    id: str(raw.id, 40) || uid(),
    title: title || '(未命名)',
    category: str(raw.category, 50).trim(),
    pinned: !!raw.pinned,
    uses: Number.isFinite(raw.uses) ? Math.max(0, Math.floor(raw.uses)) : 0,
    updated: Number.isFinite(raw.updated) ? raw.updated : Date.now(),
    blocks,
  };
}

// 讀取失敗時絕對不能拿範例資料蓋掉原本的資料：先把原始內容另存一份備份
let loadFailed = false;
function load() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORE_KEY);
  } catch (e) {
    loadFailed = true;
    return { items: [] };
  }
  if (raw == null) return { items: seed() }; // 第一次使用才放範例
  try {
    const data = JSON.parse(raw);
    const list = Array.isArray(data) ? data : data && data.items;
    if (!Array.isArray(list)) throw new Error('bad format');
    loadFailed = false;
    return { items: list.map(cleanItem).filter(Boolean) };
  } catch (e) {
    loadFailed = true;
    try { localStorage.setItem(`${STORE_KEY}.backup.${Date.now()}`, raw); } catch (_) { /* ignore */ }
    return { items: [] };
  }
}

function save() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch (e) {
    toast('儲存失敗：瀏覽器空間不足或封鎖了儲存');
  }
}

const findItem = (id) => state.items.find((i) => i.id === id);

window.addEventListener('storage', (e) => {
  if (e.key !== STORE_KEY) return;
  state = load();
  render();
  if (ui.viewingId) { if (findItem(ui.viewingId)) renderViewer(); else els.viewer.close(); }
});

/* ---------- 複製 ---------- */

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch (e) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (_) { /* ignore */ }
    ta.remove();
    return ok;
  }
}

async function copyBlock(item, block, btn) {
  const ok = await copyText(block.content);
  if (!ok) { toast('複製失敗，請手動選取'); return; }
  item.uses += 1;
  save();
  toast(`已複製：${item.title}${block.label ? ' · ' + block.label : ''}`);
  if (btn) {
    btn.textContent = '已複製';
    btn.classList.add('done');
    setTimeout(() => { btn.textContent = '複製'; btn.classList.remove('done'); }, 1200);
  }
}

/* ---------- 畫面 ---------- */

function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v; // 一律用 textContent，避免把內容當 HTML 執行
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children) if (c) node.appendChild(c);
  return node;
}

function categories() {
  const counts = new Map();
  for (const it of state.items) {
    const c = it.category || '未分類';
    counts.set(c, (counts.get(c) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0], 'zh-Hant'));
}

function visibleItems() {
  const q = ui.q.trim().toLowerCase();
  return state.items
    .filter((it) => {
      if (ui.cat === PINNED && !it.pinned) return false;
      if (ui.cat !== ALL && ui.cat !== PINNED && (it.category || '未分類') !== ui.cat) return false;
      if (!q) return true;
      const hay = [it.title, it.category, ...it.blocks.map((b) => b.label + '\n' + b.content)].join('\n');
      return hay.toLowerCase().includes(q);
    })
    .sort((a, b) => (b.pinned - a.pinned) || (b.updated - a.updated));
}

function renderCats() {
  const cats = categories();
  const pinnedCount = state.items.filter((i) => i.pinned).length;
  const entries = [[ALL, '全部', state.items.length]];
  if (pinnedCount) entries.push([PINNED, '釘選', pinnedCount]);
  for (const [name, n] of cats) entries.push([name, name, n]);
  if (!entries.some(([key]) => key === ui.cat)) ui.cat = ALL;

  els.cats.replaceChildren(...entries.map(([key, label, n]) =>
    el('button', {
      type: 'button',
      'aria-pressed': String(key === ui.cat),
      onclick: () => { ui.cat = key; render(); },
    }, [document.createTextNode(label), el('span', { class: 'n', text: String(n) })])
  ));
  els.catOptions.replaceChildren(...cats.map(([name]) => el('option', { value: name })));
}

function renderCard(item) {
  const shown = item.blocks.slice(0, PREVIEW_BLOCKS);
  const rest = item.blocks.length - shown.length;

  const rows = shown.map((b) => {
    const btn = el('button', {
      type: 'button', class: 'copy', text: '複製',
      onclick: (e) => { e.stopPropagation(); copyBlock(item, b, btn); },
    });
    return el('div', { class: 'row-block' }, [
      el('div', { class: 'rb-text' }, [
        b.label ? el('div', { class: 'rb-label', text: b.label }) : null,
        el('div', { class: 'rb-content', text: b.content.replace(/\s+/g, ' ').trim() }),
      ]),
      btn,
    ]);
  });

  const open = () => openViewer(item.id);
  return el('article', {
    class: 'card' + (item.pinned ? ' pinned' : ''),
    tabindex: '0',
    title: '點開放大',
    onclick: open,
    onkeydown: (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) open(); },
  }, [
    el('div', { class: 'card-head' }, [
      el('h3', { class: 'card-title', text: item.title }),
      item.pinned ? el('span', { class: 'pin-mark', text: '釘選' }) : null,
      item.category ? el('span', { class: 'chip', text: item.category }) : null,
    ]),
    el('div', { class: 'card-blocks' }, rows),
    el('div', { class: 'card-foot' }, [
      el('span', { text: rest > 0 ? `還有 ${rest} 個區塊` : '' }),
      el('span', { text: `${item.blocks.length} 個區塊` }),
    ]),
  ]);
}

function render() {
  renderCats();
  const items = visibleItems();
  els.list.replaceChildren(...items.map(renderCard));
  els.empty.hidden = items.length > 0;
  els.empty.textContent = state.items.length === 0 ? '還沒有東西，按「新增」加一張卡片。' : '沒有符合的項目。';
}

/* ---------- 放大檢視 ---------- */

function openViewer(id) {
  ui.viewingId = id;
  renderViewer();
  if (!els.viewer.open) els.viewer.showModal();
  els.viewer.querySelector('.copy')?.focus();
}

function renderViewer() {
  const item = findItem(ui.viewingId);
  if (!item) return;
  els.vTitle.textContent = item.title;
  els.vMeta.textContent = [item.category || '未分類', `${item.blocks.length} 個區塊`, `複製 ${item.uses} 次`].join('　·　');
  els.vPin.textContent = item.pinned ? '取消釘選' : '釘選';
  els.vBlocks.replaceChildren(...item.blocks.map((b) => {
    const btn = el('button', { type: 'button', class: 'copy', text: '複製', onclick: () => copyBlock(item, b, btn).then(updateMeta) });
    return el('section', { class: 'v-block' }, [
      el('div', { class: 'vb-head' }, [
        el('span', { class: 'vb-label', text: b.label || '內容' }),
        btn,
      ]),
      el('div', { class: 'vb-content', text: b.content }),
    ]);
  }));
  function updateMeta() {
    els.vMeta.textContent = [item.category || '未分類', `${item.blocks.length} 個區塊`, `複製 ${item.uses} 次`].join('　·　');
  }
}

function closeViewer() {
  els.viewer.close();
}
els.viewer.addEventListener('close', () => { ui.viewingId = null; });
// 點對話框外面的黑色區域就關閉
els.viewer.addEventListener('click', (e) => { if (e.target === els.viewer) closeViewer(); });

$('#v-close').addEventListener('click', closeViewer);
els.vPin.addEventListener('click', () => {
  const item = findItem(ui.viewingId);
  if (!item) return;
  item.pinned = !item.pinned;
  save(); render(); renderViewer();
});
$('#v-edit').addEventListener('click', () => {
  const item = findItem(ui.viewingId);
  closeViewer();
  if (item) openEditor(item);
});
$('#v-delete').addEventListener('click', () => {
  const item = findItem(ui.viewingId);
  if (!item) return;
  if (!confirm(`確定要刪除「${item.title}」整張卡片嗎？刪掉就救不回來了。`)) return;
  state.items = state.items.filter((i) => i.id !== item.id);
  save();
  closeViewer();
  render();
  toast('已刪除');
});

/* ---------- 新增 / 編輯 ---------- */

function addBlockField(block = { label: '', content: '' }, focus = false) {
  const label = el('input', { class: 'fb-label', maxlength: '60', placeholder: '區塊名稱（可不填，例如：中文、英文）' });
  label.value = block.label;
  const content = el('textarea', { class: 'fb-content', rows: '5', placeholder: '要複製的內容' });
  content.value = block.content;
  const wrap = el('div', { class: 'f-block' }, [
    el('div', { class: 'fb-head' }, [
      label,
      el('button', {
        type: 'button', class: 'red', text: '移除',
        onclick: () => {
          if (els.fBlocks.children.length <= 1) { toast('至少要有一個區塊'); return; }
          wrap.remove();
        },
      }),
    ]),
    content,
  ]);
  els.fBlocks.appendChild(wrap);
  if (focus) label.focus();
}

function openEditor(item = null) {
  ui.editingId = item ? item.id : null;
  els.editorTitle.textContent = item ? '編輯' : '新增';
  els.fTitle.value = item ? item.title : '';
  els.fCat.value = item ? item.category : (ui.cat !== ALL && ui.cat !== PINNED ? ui.cat : '');
  els.fBlocks.replaceChildren();
  (item && item.blocks.length ? item.blocks : [{ label: '', content: '' }]).forEach((b) => addBlockField(b));
  els.editor.showModal();
  els.fTitle.focus();
}

function closeEditor() {
  els.editor.close();
  ui.editingId = null;
}

function submitEditor() {
  const title = els.fTitle.value.trim();
  const category = els.fCat.value.trim();
  const blocks = [...els.fBlocks.querySelectorAll('.f-block')]
    .map((w) => ({ id: uid(), label: w.querySelector('.fb-label').value.trim(), content: w.querySelector('.fb-content').value }))
    .filter((b) => b.content.trim());
  if (!title) { toast('請填標題'); els.fTitle.focus(); return; }
  if (!blocks.length) { toast('至少要有一個有內容的區塊'); return; }

  let id = ui.editingId;
  if (id) {
    const it = findItem(id);
    if (it) Object.assign(it, { title, category, blocks, updated: Date.now() });
    toast('已更新');
  } else {
    id = uid();
    state.items.push({ id, title, category, blocks, pinned: false, uses: 0, updated: Date.now() });
    toast('已新增');
  }
  save();
  closeEditor();
  render();
  openViewer(id);
}

/* ---------- 匯出 / 匯入 ---------- */

function exportData() {
  const blob = new Blob([JSON.stringify({ app: 'CopyBox', version: 2, exported: new Date().toISOString(), items: state.items }, null, 2)], { type: 'application/json' });
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const a = el('a', { href: URL.createObjectURL(blob), download: `copybox-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.json` });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast('已下載備份檔');
}

async function importData(file) {
  try {
    const data = JSON.parse(await file.text());
    const incoming = (Array.isArray(data) ? data : data.items || []).map(cleanItem).filter(Boolean);
    if (!incoming.length) { toast('檔案裡沒有可匯入的資料'); return; }
    if (!confirm(`要匯入 ${incoming.length} 張卡片嗎？\n（同一張會被覆蓋，其他的會保留）`)) return;
    const byId = new Map(state.items.map((i) => [i.id, i]));
    for (const it of incoming) byId.set(it.id, it);
    state.items = [...byId.values()];
    save();
    render();
    toast(`已匯入 ${incoming.length} 張`);
  } catch (e) {
    toast('匯入失敗：檔案格式不對');
  }
}

/* ---------- 小工具 ---------- */

let toastTimer;
function toast(msg) {
  // 對話框開著時，提示要放進對話框裡才看得到
  const host = [els.editor, els.viewer].find((d) => d.open) || document.body;
  if (els.toast.parentElement !== host) host.appendChild(els.toast);
  els.toast.textContent = msg;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), 1800);
}

/* ---------- 事件 ---------- */

$('#btn-new').addEventListener('click', () => openEditor());
$('#btn-cancel').addEventListener('click', closeEditor);
$('#btn-add-block').addEventListener('click', () => addBlockField(undefined, true));
$('#btn-export').addEventListener('click', exportData);
$('#btn-import').addEventListener('click', () => els.fileImport.click());
els.fileImport.addEventListener('change', () => {
  const f = els.fileImport.files[0];
  if (f) importData(f);
  els.fileImport.value = '';
});

els.form.addEventListener('submit', (e) => { e.preventDefault(); submitEditor(); });
els.form.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submitEditor(); }
});

els.search.addEventListener('input', () => { ui.q = els.search.value; render(); });
els.search.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    // 複製第一張卡片裡最符合搜尋字的區塊（例如搜「英文」就複製英文那塊）
    const first = visibleItems()[0];
    if (!first || !first.blocks.length) return;
    const q = ui.q.trim().toLowerCase();
    const idx = Math.max(0, first.blocks.findIndex((b) => q && (b.label + '\n' + b.content).toLowerCase().includes(q)));
    const btn = idx < PREVIEW_BLOCKS ? els.list.querySelector('.card')?.querySelectorAll('.copy')[idx] : null;
    copyBlock(first, first.blocks[idx], btn);
  } else if (e.key === 'Escape') {
    els.search.value = ''; ui.q = ''; render(); els.search.blur();
  }
});

document.addEventListener('keydown', (e) => {
  if (els.editor.open || els.viewer.open) return;
  const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName);
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === '/') { e.preventDefault(); els.search.focus(); }
  else if (e.key === 'n' || e.key === 'N') { e.preventDefault(); openEditor(); }
});

/* ---------- 啟動 ---------- */

state = load();
render();
if (loadFailed) toast('讀取資料失敗，原始資料已另存備份，請告訴開發者');
// 請瀏覽器盡量不要在空間不足時自動清掉這個網站的資料
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
