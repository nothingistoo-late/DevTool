import { Icons } from '../../core/icons.js';
import { L, locale } from '../../core/i18n.js';
import { showToast, escapeHtml as esc } from '../../core/toast.js';
import { I } from './icons.js';
import * as M from './model.js';
import * as H from './http.js';
import { parseCurl, looksLikeCurl, GENERATORS } from './codegen.js';
import { importPostmanJson, exportCollection, exportEnvironment } from './postman.js';
import { runScript, SNIPPETS } from './scripting.js';
import { highlightJson } from './highlight.js';

const RAW_LANGS = [['json', 'JSON'], ['text', 'Text'], ['javascript', 'JavaScript'], ['html', 'HTML'], ['xml', 'XML']];
const BODY_MODES = [['none', 'none'], ['formdata', 'form-data'], ['urlencoded', 'x-www-form-urlencoded'], ['raw', 'raw'], ['binary', 'binary']];
const AUTH_TYPES = () => [['inherit', L('Kế thừa từ collection', 'Inherit from collection')], ['none', 'No Auth'], ['bearer', 'Bearer Token'], ['basic', 'Basic Auth'], ['apikey', 'API Key']];
const REQ_LISTS = new Set(['params', 'headers', 'pathVars', 'urlencoded', 'formdata']);
const PRETTY_LIMIT = 400_000;
const LABEL = 'block text-sm font-semibold mb-1.5';

const attr = (v) => esc(String(v ?? ''));
const methodShort = (m) => ({ DELETE: 'DEL', OPTIONS: 'OPT' }[m] || m);
const safeName = (s) => String(s).replace(/[\\/:*?"<>|]+/g, '_').trim() || 'export';
const authLabel = (t) => AUTH_TYPES().find(a => a[0] === t)?.[1] || t;
const statusClass = (s) => (s >= 200 && s < 300 ? 'text-success' : s >= 300 && s < 400 ? 'text-info' : s >= 400 && s < 500 ? 'text-warning' : 'text-error');
const decodeSafe = (u) => { try { return decodeURI(u); } catch { return u; } };

function setPath(obj, path, value) {
  let cur = obj;
  for (let i = 0; i < path.length - 1; i++) cur = cur[path[i]];
  cur[path[path.length - 1]] = value;
}

function download(filename, data, type = 'application/json') {
  const blob = data instanceof Blob ? data : new Blob([data], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}

export const RestClientTool = {
  id: 'rest-client',
  get title() { return L('REST API Client', 'REST API Client'); },
  get shortTitle() { return L('REST API Client', 'REST API Client'); },
  get category() { return L('Mạng & API', 'Network & API'); },
  icon: Icons.send,
  get badge() { return L('Pro', 'Pro'); },
  get description() { return L('Client kiểu Postman: nhiều tab, collections, environments & biến {{var}}, auth, scripts/tests, lịch sử, import cURL/Postman, xuất code.', 'Postman-style client: tabs, collections, environments & {{var}} variables, auth, scripts/tests, history, cURL/Postman import, code export.'); },
  tags: ['api', 'rest', 'http', 'fetch', 'postman', 'curl', 'webhook', 'network', 'client', 'environment', 'collection'],

  S: null,
  mounted: false,
  sideFilter: '',
  bulk: {},
  kvOpts: {},
  envSel: null,
  modalKind: null,

  // ==========================================================================
  // Lifecycle
  // ==========================================================================
  init(container) {
    this.container = container;
    if (!this.S) {
      this.S = M.loadState();
      if (window.innerWidth < 1024) this.S.settings.sidebarOpen = false;
    }
    this.mounted = true;
    this._ac = new AbortController();
    this.renderShell();
    this.bindEvents();
  },

  destroy() {
    this.mounted = false;
    this._ac?.abort();
    this.flushSave();
    this.revokePreview();
  },

  persist() {
    clearTimeout(this._saveT);
    this._saveT = setTimeout(() => this.flushSave(), 400);
  },

  flushSave() {
    clearTimeout(this._saveT);
    if (!this.S) return;
    if (!M.saveState(this.S) && !this._warnedQuota) {
      this._warnedQuota = true;
      showToast(L('Không thể lưu dữ liệu (localStorage đầy hoặc bị chặn)', 'Could not save data (localStorage is full or blocked)'), 'warning');
    }
  },

  // ==========================================================================
  // Accessors
  // ==========================================================================
  get tab() { return this.S.tabs.find(t => t.id === this.S.activeTabId) || this.S.tabs[0]; },
  get req() { return this.tab.req; },
  q(sel) { return this.container.querySelector(sel); },
  col(id) { return this.S.collections.find(c => c.id === id); },
  env(id) { return this.S.environments.find(e => e.id === id); },
  activeEnv() { return this.env(this.S.activeEnvId) || null; },
  tabCollection(tab = this.tab) { return tab.savedRef ? this.col(tab.savedRef.colId) || null : null; },

  resolverFor(tab = this.tab, local = {}) {
    const col = this.tabCollection(tab);
    return H.makeResolver(() => [local, H.kvToObject(this.activeEnv()?.vars), H.kvToObject(col?.vars), H.kvToObject(this.S.globals)]);
  },

  safeBuild(req = this.req) {
    try {
      return H.buildHttpRequest(req, { resolve: this.resolverFor().resolve, collection: this.tabCollection() });
    } catch {
      return null;
    }
  },

  // ==========================================================================
  // Shell
  // ==========================================================================
  renderShell() {
    const st = this.S.settings;
    this.container.innerHTML = `
      <div class="relative flex h-full min-h-0 gap-3">
        <aside id="rc-sidebar" class="${st.sidebarOpen ? 'flex' : 'hidden'} w-72 shrink-0 flex-col overflow-hidden rounded-xl border border-base-content/10 bg-base-100 max-lg:absolute max-lg:inset-y-0 max-lg:left-0 max-lg:z-30 max-lg:shadow-2xl"></aside>
        <section class="flex-1 min-w-0 flex flex-col overflow-hidden rounded-xl border border-base-content/10 bg-base-100">
          <div class="flex items-stretch border-b border-base-content/10 bg-base-200/40 shrink-0">
            <button class="px-3 text-base-content/75 hover:text-base-content hover:bg-base-content/5" data-action="toggle-sidebar" title="${L('Ẩn/hiện Collections & Lịch sử', 'Show/hide Collections & History')}">${I('sidebar', 18)}</button>
            <div id="rc-tabs" class="flex-1 min-w-0 flex items-stretch overflow-x-auto"></div>
            <div id="rc-env" class="flex items-center gap-1 px-2 border-l border-base-content/10 shrink-0"></div>
          </div>
          <div id="rc-editor" class="flex-1 min-h-0 flex flex-col"></div>
        </section>
        <dialog id="rc-modal" class="modal">
          <div id="rc-modal-box" class="modal-box p-0"></div>
          <form method="dialog" class="modal-backdrop"><button>close</button></form>
        </dialog>
      </div>`;
    this.renderSidebar();
    this.renderTabs();
    this.renderEnvBar();
    this.renderEditor();
  },

  // ==========================================================================
  // Sidebar: collections & history
  // ==========================================================================
  renderSidebar() {
    const el = this.q('#rc-sidebar');
    const isCol = this.S.settings.sidebarTab === 'collections';
    const seg = (v, icon, label, active) => `
      <button data-action="side-tab" data-v="${v}" class="btn btn-sm border-0 gap-1.5 font-medium ${active ? 'bg-base-100 shadow-sm hover:bg-base-100' : 'btn-ghost text-base-content/75'}">${I(icon, 15)} ${label}</button>`;
    el.innerHTML = `
      <div class="p-2 border-b border-base-content/10">
        <div class="grid grid-cols-2 gap-1 p-1 rounded-lg bg-base-200">
          ${seg('collections', 'folder', 'Collections', isCol)}
          ${seg('history', 'history', L('Lịch sử', 'History'), !isCol)}
        </div>
      </div>
      <div class="p-2 flex items-center gap-1">
        <label class="input input-sm input-bordered flex items-center gap-2 flex-1 min-w-0">
          ${I('search', 14, 'opacity-60')}
          <input id="rc-side-filter" class="grow min-w-0 text-sm" placeholder="${L('Tìm kiếm...', 'Search...')}" value="${attr(this.sideFilter)}" autocomplete="off">
        </label>
        ${isCol
          ? `<button class="btn btn-sm btn-ghost btn-square" data-action="col-new" title="${L('Tạo collection', 'New collection')}">${I('plus')}</button>
             <button class="btn btn-sm btn-ghost btn-square" data-action="import" title="${L('Import cURL / Postman', 'Import cURL / Postman')}">${I('upload')}</button>`
          : `<button class="btn btn-sm btn-ghost btn-square" data-action="history-clear" title="${L('Xóa toàn bộ lịch sử', 'Clear all history')}">${I('trash', 15)}</button>`}
      </div>
      <div id="rc-side-list" class="flex-1 overflow-y-auto px-2 pb-3"></div>`;
    this.renderSideList();
  },

  renderSideList() {
    const el = this.q('#rc-side-list');
    if (!el) return;
    const f = this.sideFilter.trim().toLowerCase();
    if (this.S.settings.sidebarTab === 'history') {
      el.innerHTML = this.historyHtml(f);
      return;
    }
    const cols = this.S.collections;
    if (!cols.length) {
      el.innerHTML = `
        <div class="p-4 text-center space-y-3">
          <p class="text-sm text-base-content/70">${L('Chưa có collection nào. Lưu request (Ctrl+S) hoặc import từ Postman.', 'No collections yet. Save a request (Ctrl+S) or import from Postman.')}</p>
          <div class="flex justify-center gap-2">
            <button class="btn btn-sm btn-primary" data-action="col-new">${I('plus', 14)} ${L('Tạo mới', 'New')}</button>
            <button class="btn btn-sm" data-action="import">${I('upload', 14)} Import</button>
          </div>
        </div>`;
      return;
    }
    const activeRef = this.tab.savedRef;
    const html = cols.map(c => {
      const reqs = c.requests.filter(r => !f || r.name.toLowerCase().includes(f) || r.url.toLowerCase().includes(f));
      if (f && !reqs.length && !c.name.toLowerCase().includes(f)) return '';
      const open = c.open || !!f;
      const rows = reqs.map(r => `
        <div class="rc-tree-row pl-7 ${activeRef && activeRef.reqId === r.id ? 'active' : ''}" data-action="open-saved" data-col="${c.id}" data-req="${r.id}" title="${attr(r.url)}">
          <span class="rc-m rc-m-${r.method} text-[11px] w-11 shrink-0">${methodShort(r.method)}</span>
          <span class="truncate">${esc(r.name)}</span>
          <span class="rc-row-actions">
            <button class="rc-mini-btn" data-action="req-dup" data-col="${c.id}" data-req="${r.id}" title="${L('Nhân bản', 'Duplicate')}">${I('copy', 13)}</button>
            <button class="rc-mini-btn hover:!text-error" data-action="req-delete" data-col="${c.id}" data-req="${r.id}" title="${L('Xóa', 'Delete')}">${I('trash', 13)}</button>
          </span>
        </div>`).join('');
      return `
        <div class="mb-0.5">
          <div class="rc-tree-row font-medium" data-action="col-toggle" data-col="${c.id}">
            <span class="text-base-content/60 transition-transform ${open ? 'rotate-90' : ''}">${I('chevronRight', 14)}</span>
            <span class="text-amber-500">${I('folder', 15)}</span>
            <span class="truncate">${esc(c.name)}</span>
            <span class="text-xs text-base-content/55">${c.requests.length}</span>
            <span class="rc-row-actions">
              <button class="rc-mini-btn" data-action="col-add-req" data-col="${c.id}" title="${L('Thêm request', 'Add request')}">${I('plus', 14)}</button>
              <button class="rc-mini-btn" data-action="col-settings" data-col="${c.id}" title="${L('Cài đặt: auth, biến', 'Settings: auth, variables')}">${I('sliders', 14)}</button>
              <button class="rc-mini-btn" data-action="col-export" data-col="${c.id}" title="${L('Export (Postman v2.1)', 'Export (Postman v2.1)')}">${I('download', 14)}</button>
              <button class="rc-mini-btn hover:!text-error" data-action="col-delete" data-col="${c.id}" title="${L('Xóa collection', 'Delete collection')}">${I('trash', 14)}</button>
            </span>
          </div>
          ${open ? (rows || `<div class="pl-9 py-1.5 text-xs text-base-content/60">${L('Chưa có request', 'No requests')}</div>`) : ''}
        </div>`;
    }).join('');
    el.innerHTML = html || `<div class="p-4 text-center text-sm text-base-content/65">${L('Không có kết quả', 'No results')}</div>`;
  },

  historyHtml(f) {
    const items = this.S.history.filter(h => !f || h.url.toLowerCase().includes(f) || h.method.toLowerCase().includes(f) || (h.name || '').toLowerCase().includes(f));
    if (!items.length) {
      return `<div class="p-4 text-center text-sm text-base-content/70">${f ? L('Không có kết quả', 'No results') : L('Chưa có lịch sử. Các request đã gửi sẽ xuất hiện ở đây.', 'No history yet. Sent requests will show up here.')}</div>`;
    }
    const today = new Date().toDateString();
    const yesterday = new Date(Date.now() - 864e5).toDateString();
    let lastLabel = '';
    let html = '';
    for (const h of items) {
      const d = new Date(h.ts);
      const ds = d.toDateString();
      const label = ds === today ? L('Hôm nay', 'Today') : ds === yesterday ? L('Hôm qua', 'Yesterday') : d.toLocaleDateString(locale());
      if (label !== lastLabel) {
        html += `<div class="text-xs font-semibold uppercase tracking-wide text-base-content/60 px-2 pt-3 pb-1">${label}</div>`;
        lastLabel = label;
      }
      html += `
        <div class="rc-tree-row" data-action="open-history" data-id="${h.id}" title="${attr(h.url)}">
          <span class="rc-m rc-m-${h.method} text-[11px] w-11 shrink-0">${methodShort(h.method)}</span>
          <span class="truncate flex-1 font-code text-xs">${esc(h.url)}</span>
          <span class="text-xs font-semibold ${h.status ? statusClass(h.status) : 'text-error'}">${h.status || 'ERR'}</span>
          <span class="rc-row-actions !ml-0">
            <button class="rc-mini-btn hover:!text-error" data-action="history-del" data-id="${h.id}" title="${L('Xóa', 'Delete')}">${I('x', 13)}</button>
          </span>
        </div>`;
    }
    return html;
  },

  // ==========================================================================
  // Tabs bar + environment selector
  // ==========================================================================
  renderTabs() {
    const el = this.q('#rc-tabs');
    if (!el) return;
    el.innerHTML = this.S.tabs.map(t => `
      <div class="rc-tab ${t.id === this.S.activeTabId ? 'active' : ''}" data-action="tab-activate" data-tab="${t.id}" title="${attr(t.req.name)}${t.req.url ? '\n' + attr(t.req.url) : ''}">
        ${t.loading ? '<span class="loading loading-spinner loading-xs text-primary"></span>' : `<span class="rc-m rc-m-${t.req.method} text-[11px]">${methodShort(t.req.method)}</span>`}
        <span class="truncate">${esc(t.req.name)}</span>
        ${t.dirty ? `<span class="rc-dirty" title="${L('Chưa lưu', 'Unsaved')}"></span>` : ''}
        <button class="rc-tab-x" data-action="tab-close" data-tab="${t.id}" title="${L('Đóng tab (chuột giữa)', 'Close tab (middle click)')}">${I('x', 13)}</button>
      </div>`).join('') + `
      <button class="px-3 shrink-0 text-base-content/70 hover:text-base-content hover:bg-base-content/5" data-action="tab-new" title="${L('Tab mới', 'New tab')}">${I('plus', 16)}</button>`;
    el.querySelector('.rc-tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  },

  renderEnvBar() {
    const el = this.q('#rc-env');
    if (!el) return;
    el.innerHTML = `
      <span class="text-base-content/60 hidden md:inline" title="Environment">${I('globe', 15)}</span>
      <select id="rc-env-select" class="select select-sm select-bordered max-w-[12rem] text-sm" title="${L('Environment đang dùng', 'Active environment')}">
        <option value="">${L('Không dùng environment', 'No environment')}</option>
        ${this.S.environments.map(e => `<option value="${e.id}" ${e.id === this.S.activeEnvId ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}
      </select>
      <button class="btn btn-sm btn-ghost btn-square" data-action="env-manage" title="${L('Quản lý environments & biến', 'Manage environments & variables')}">${I('edit', 15)}</button>
      <button class="btn btn-sm btn-ghost btn-square" data-action="settings" title="${L('Cài đặt (CORS proxy, bố cục...)', 'Settings (CORS proxy, layout...)')}">${I('sliders', 16)}</button>`;
  },

  // ==========================================================================
  // Request editor
  // ==========================================================================
  renderEditor() {
    const t = this.tab;
    const r = t.req;
    const st = this.S.settings;
    const col = this.tabCollection(t);
    this.q('#rc-editor').innerHTML = `
      <div class="px-4 pt-3 pb-2 flex items-center gap-2 min-w-0">
        <div class="flex items-center gap-1.5 min-w-0 flex-1">
          ${col ? `<span class="text-sm text-base-content/65 truncate max-w-[40%]">${esc(col.name)}</span><span class="text-base-content/40">/</span>` : ''}
          <input data-bind="req.name" value="${attr(r.name)}" class="flex-1 min-w-0 bg-transparent font-semibold text-base outline-none rounded-md px-1.5 py-0.5 hover:bg-base-content/5 focus:bg-base-content/5" spellcheck="false" title="${L('Đổi tên request', 'Rename request')}">
        </div>
        <div class="join">
          <button class="btn btn-sm join-item gap-1.5" data-action="save" title="${L('Lưu', 'Save')} (Ctrl+S)">${I('save', 15)} ${L('Lưu', 'Save')}</button>
          <div class="dropdown dropdown-end">
            <div tabindex="0" role="button" class="btn btn-sm join-item px-1.5" data-action="noop" title="${L('Tùy chọn lưu', 'Save options')}">${I('chevronDown', 14)}</div>
            <ul tabindex="0" class="dropdown-content menu z-40 mt-1 w-56 rounded-box border border-base-content/10 bg-base-100 p-1.5 shadow-xl text-sm">
              <li><button data-action="save-as">${L('Lưu thành request mới…', 'Save as new request…')}</button></li>
              <li><button data-action="tab-dup">${L('Nhân bản sang tab mới', 'Duplicate to a new tab')}</button></li>
            </ul>
          </div>
        </div>
        <button class="btn btn-sm btn-ghost gap-1.5" data-action="code" title="${L('Xuất code (cURL, fetch, C#...)', 'Generate code (cURL, fetch, C#...)')}">${I('code', 15)}<span class="hidden sm:inline">Code</span></button>
        <button class="btn btn-sm btn-ghost btn-square hidden lg:inline-flex" data-action="toggle-layout" title="${L('Đổi bố cục ngang/dọc', 'Toggle horizontal/vertical layout')}">${I(st.layout === 'h' ? 'rows' : 'columns', 16)}</button>
      </div>
      <div class="px-4 pb-3">
        <div class="flex gap-2">
          <div class="join flex-1 min-w-0">
            <select id="rc-method" data-bind="req.method" class="select select-bordered join-item rc-m rc-m-${r.method} w-[7.5rem] text-sm">
              ${M.METHODS.map(m => `<option value="${m}" ${m === r.method ? 'selected' : ''}>${m}</option>`).join('')}
            </select>
            <input id="rc-url" data-bind="req.url" value="${attr(r.url)}" class="input input-bordered join-item flex-1 min-w-0 font-code text-sm" placeholder="${L('Nhập URL (dùng {{biến}}) hoặc dán lệnh cURL', 'Enter a URL (use {{variables}}) or paste a cURL command')}" spellcheck="false" autocomplete="off">
          </div>
          <button id="rc-send" class="btn btn-primary min-w-[6.5rem] gap-2"></button>
        </div>
        <div id="rc-url-preview" class="mt-1.5 text-xs font-code truncate min-h-[1.25rem]"></div>
      </div>
      <div id="rc-split" class="rc-split ${st.layout === 'h' ? 'h' : ''} flex-1 min-h-0 border-t border-base-content/10">
        <div id="rc-req-pane" class="flex flex-col min-h-0 min-w-0 overflow-hidden" style="flex: 0 0 ${st.split}%">
          <div id="rc-req-tabs" class="rc-subtabs"></div>
          <div id="rc-req-body" class="flex-1 min-h-0 overflow-auto"></div>
        </div>
        <div id="rc-resizer" class="rc-resizer" title="${L('Kéo để thay đổi kích thước', 'Drag to resize')}"></div>
        <div id="rc-res-pane" class="flex-1 flex flex-col min-h-0 min-w-0 overflow-hidden"></div>
      </div>`;
    this.updateSendBtn();
    this.updateUrlPreview();
    this.renderReqPane();
    this.renderResponse();
  },

  updateSendBtn() {
    const b = this.q('#rc-send');
    if (!b) return;
    const loading = this.tab.loading;
    b.dataset.action = loading ? 'cancel' : 'send';
    b.className = `btn ${loading ? 'btn-error btn-outline' : 'btn-primary'} min-w-[6.5rem] gap-2`;
    b.innerHTML = loading ? `${I('stop', 15)} ${L('Hủy', 'Cancel')}` : `${I('send', 15)} ${L('Gửi', 'Send')}`;
    b.title = loading ? L('Hủy request', 'Cancel request') : L('Gửi request (Ctrl+Enter)', 'Send request (Ctrl+Enter)');
  },

  updateUrlPreview() {
    const el = this.q('#rc-url-preview');
    if (!el) return;
    const r = this.req;
    const proxyNote = this.S.settings.proxyUrl ? `<span class="text-warning ml-2">• ${L('qua CORS proxy', 'via CORS proxy')}</span>` : '';
    const needs = /\{\{|\/:/.test(r.url) || (r.auth.type === 'apikey' && r.auth.apikey.in === 'query');
    if (!r.url.trim() || !needs) {
      el.innerHTML = proxyNote;
      el.title = '';
      return;
    }
    const resolver = this.resolverFor();
    const built = this.safeBuild();
    if (!built) { el.innerHTML = ''; return; }
    const missing = resolver.unresolved(resolver.resolve(r.url)).map(m => `{{${m}}}`);
    const missingPath = r.pathVars.filter(p => !p.value).map(p => `:${p.key}`);
    const all = [...missing, ...missingPath];
    el.innerHTML = `<span class="text-base-content/55">→</span> <span class="text-base-content/80">${esc(decodeSafe(built.url))}</span>`
      + (all.length ? `<span class="text-error ml-2">⚠ ${L('Chưa có giá trị', 'Missing values')}: ${esc(all.join(', '))}</span>` : '')
      + proxyNote;
    el.title = built.url;
  },

  renderReqPane() {
    this.renderReqTabs();
    this.renderReqBody();
  },

  renderReqTabs() {
    const el = this.q('#rc-req-tabs');
    if (!el) return;
    const t = this.tab;
    const r = t.req;
    const cnt = (list) => list.filter(x => x.enabled && x.key).length;
    const tabs = [
      ['params', 'Params', cnt(r.params) + r.pathVars.length],
      ['auth', 'Authorization', 0, r.auth.type !== 'none'],
      ['headers', 'Headers', cnt(r.headers)],
      ['body', 'Body', 0, r.body.mode !== 'none'],
      ['pre', 'Pre-request', 0, !!r.preScript.trim()],
      ['tests', 'Tests', 0, !!r.tests.trim()],
      ['settings', L('Cài đặt', 'Settings'), 0, false],
    ];
    el.innerHTML = tabs.map(([id, label, count, flag]) => `
      <button class="rc-subtab ${t.reqTab === id ? 'active' : ''}" data-action="req-tab" data-v="${id}">${label}${count ? `<span class="rc-count">(${count})</span>` : ''}${flag ? '<span class="rc-flag"></span>' : ''}</button>`).join('');
  },

  renderReqBody() {
    const el = this.q('#rc-req-body');
    if (!el) return;
    const t = this.tab;
    const r = t.req;
    switch (t.reqTab) {
      case 'auth':
        el.innerHTML = this.authEditor('req', r.auth, { allowInherit: true, col: this.tabCollection() });
        break;
      case 'headers':
        el.innerHTML = this.headersPane(r);
        break;
      case 'body':
        el.innerHTML = this.bodyPane(r);
        this.updateJsonStatus();
        break;
      case 'pre':
      case 'tests':
        el.innerHTML = this.scriptPane(t.reqTab, r);
        break;
      case 'settings':
        el.innerHTML = this.settingsPane(r);
        break;
      default:
        el.innerHTML = `
          <div class="p-4 space-y-5">
            <div>
              <div class="flex items-center justify-between mb-2">
                <h3 class="text-sm font-semibold">Query Params</h3>
                ${this.bulkToggle('params')}
              </div>
              ${this.kvEditor('params', r.params)}
            </div>
            ${r.pathVars.length ? `
              <div>
                <h3 class="text-sm font-semibold mb-2">Path Variables</h3>
                ${this.kvTable('pathVars', r.pathVars, { fixedKeys: true, valPh: L('Giá trị (hỗ trợ {{biến}})', 'Value (supports {{variables}})') })}
              </div>` : `<p class="text-xs text-base-content/65">${L('Mẹo: dùng <code class="font-code text-primary">/:id</code> trong URL để tạo path variable.', 'Tip: use <code class="font-code text-primary">/:id</code> in the URL to create a path variable.')}</p>`}
          </div>`;
    }
  },

  // ---------------------------------------------------------------------------
  // Key/value tables
  // ---------------------------------------------------------------------------
  bulkToggle(name) {
    return `<button class="btn btn-xs btn-ghost" data-action="bulk-toggle" data-kv="${name}">${this.bulk[name] ? L('Dạng bảng', 'Table view') : 'Bulk Edit'}</button>`;
  },

  kvEditor(name, rows, opts = {}) {
    if (!this.bulk[name]) return this.kvTable(name, rows, opts);
    const text = rows.filter(r => r.key || r.value).map(r => `${r.enabled ? '' : '//'}${r.key}:${r.value}`).join('\n');
    return `
      <textarea class="rc-code" rows="8" data-bulk="${name}" spellcheck="false" placeholder="${L('key:value (mỗi dòng một cặp, thêm // ở đầu để tắt)', 'key:value (one per line, prefix // to disable)')}">${esc(text)}</textarea>
      <p class="text-xs text-base-content/65 mt-1">${L('Mỗi dòng một cặp <code>key:value</code>. Thêm <code>//</code> ở đầu dòng để tắt.', 'One <code>key:value</code> pair per line. Prefix a line with <code>//</code> to disable it.')}</p>`;
  },

  kvTable(name, rows, opts = {}) {
    this.kvOpts[name] = opts;
    return `
      <table class="rc-kv">
        <thead><tr>
          <th class="w-9"></th>
          <th>${opts.keyPh || 'Key'}</th>
          ${opts.file ? `<th class="w-24">${L('Loại', 'Type')}</th>` : ''}
          <th>${opts.valHead || 'Value'}</th>
          <th class="w-9"></th>
        </tr></thead>
        <tbody data-kv-body="${name}">${this.kvRows(name, rows, opts)}</tbody>
      </table>`;
  },

  kvRows(name, rows, opts) {
    return rows.map((r, i) => this.kvRow(name, r, i, opts, i === rows.length - 1)).join('');
  },

  kvDelBtn(name, i) {
    return `<button class="rc-mini-btn rc-row-del hover:!text-error" data-action="kv-del" data-kv="${name}" data-i="${i}" title="${L('Xóa dòng', 'Remove row')}">${I('x', 14)}</button>`;
  },

  kvRow(name, r, i, opts = {}, isLast = false) {
    const placeholder = !opts.fixedKeys && isLast && !r.key && !r.value && !r.file;
    const d = `data-kv="${name}" data-i="${i}"`;
    let valueCell;
    if (opts.file && r.type === 'file') {
      valueCell = `
        <div class="flex items-center gap-2 px-2 py-1">
          <input type="file" class="file-input file-input-xs file-input-bordered w-full max-w-[14rem]" ${d} data-f="file">
          ${r.file ? `<span class="text-xs truncate">${esc(r.file.name)}</span>` : (r.value ? `<span class="text-xs text-warning truncate" title="${L('File không được lưu lại sau khi tải lại trang', 'Files are not kept after a page reload')}">${L('Chọn lại', 'Re-select')}: ${esc(r.value)}</span>` : '')}
        </div>`;
    } else {
      valueCell = `<input class="rc-cell" ${d} data-f="value" value="${attr(r.value)}" placeholder="${opts.valPh || 'Value'}" spellcheck="false" autocomplete="off">`;
    }
    return `
      <tr class="${r.enabled ? '' : 'rc-disabled'}">
        <td class="rc-kv-check">${opts.fixedKeys ? '' : `<input type="checkbox" class="checkbox checkbox-xs checkbox-primary align-middle ${placeholder ? 'invisible' : ''}" ${d} data-f="enabled" ${r.enabled ? 'checked' : ''}>`}</td>
        <td><input class="rc-cell" ${d} data-f="key" value="${attr(r.key)}" placeholder="${opts.keyPh || 'Key'}" ${opts.fixedKeys ? 'readonly' : ''} ${opts.keyList ? `list="${opts.keyList}"` : ''} spellcheck="false" autocomplete="off"></td>
        ${opts.file ? `<td><select class="rc-cell !py-1 cursor-pointer" ${d} data-f="type"><option value="text">Text</option><option value="file" ${r.type === 'file' ? 'selected' : ''}>File</option></select></td>` : ''}
        <td>${valueCell}</td>
        <td class="rc-kv-act">${opts.fixedKeys || placeholder ? '' : this.kvDelBtn(name, i)}</td>
      </tr>`;
  },

  kvList(name) {
    const r = this.req;
    if (name === 'params' || name === 'headers' || name === 'pathVars') return r[name];
    if (name === 'urlencoded' || name === 'formdata') return r.body[name];
    if (name === 'globals') return this.S.globals;
    if (name.startsWith('env:')) return this.env(name.slice(4))?.vars;
    if (name.startsWith('colvars:')) return this.col(name.slice(8))?.vars;
    return null;
  },

  rerenderKv(name) {
    const tbody = this.q(`[data-kv-body="${CSS.escape(name)}"]`);
    const list = this.kvList(name);
    if (tbody && list) tbody.innerHTML = this.kvRows(name, list, this.kvOpts[name] || {});
  },

  // ---------------------------------------------------------------------------
  // Panes
  // ---------------------------------------------------------------------------
  authEditor(target, auth, { allowInherit = false, col = null } = {}) {
    const b = (path) => `data-bind="${target}.auth.${path}"`;
    const types = AUTH_TYPES().filter(([v]) => allowInherit || v !== 'inherit');
    const input = (path, value, ph, extra = '') => `<input ${b(path)} value="${attr(value)}" placeholder="${attr(ph)}" class="input input-sm input-bordered w-full font-code" spellcheck="false" autocomplete="off" ${extra}>`;
    const secret = (path, value, ph) => `
      <div class="join w-full">
        <input type="password" ${b(path)} value="${attr(value)}" placeholder="${attr(ph)}" class="input input-sm input-bordered join-item flex-1 font-code" autocomplete="new-password">
        <button class="btn btn-sm join-item" data-action="toggle-secret" type="button">${L('Hiện', 'Show')}</button>
      </div>`;
    const descs = {
      inherit: L('Dùng cấu hình auth của collection chứa request này.', 'Uses the auth settings of this request\'s collection.'),
      none: L('Request không gửi thông tin xác thực.', 'The request sends no credentials.'),
      bearer: L('Gửi header Authorization: Bearer &lt;token&gt;.', 'Sends the header Authorization: Bearer &lt;token&gt;.'),
      basic: L('Gửi header Authorization: Basic base64(username:password).', 'Sends the header Authorization: Basic base64(username:password).'),
      apikey: L('Gửi một cặp key/value qua header hoặc query param.', 'Sends a key/value pair as a header or query param.'),
    };
    let body;
    switch (auth.type) {
      case 'inherit': {
        const ca = col?.auth;
        body = col
          ? `<div class="rounded-lg border border-base-content/10 bg-base-200/50 p-4 text-sm space-y-2">
               <div>${L('Đang dùng auth của collection', 'Using the auth of collection')} <b>${esc(col.name)}</b>: <span class="badge badge-sm badge-primary badge-outline">${authLabel(ca?.type || 'none')}</span></div>
               <button class="btn btn-xs" data-action="col-settings" data-col="${col.id}">${L('Sửa auth của collection', 'Edit collection auth')}</button>
             </div>`
          : `<div class="rounded-lg border border-base-content/10 bg-base-200/50 p-4 text-sm">${L('Request chưa thuộc collection nào → không gửi auth. Lưu request vào collection để kế thừa.', 'This request is not in a collection → no auth is sent. Save it to a collection to inherit.')}</div>`;
        break;
      }
      case 'bearer':
        body = `<label class="${LABEL}">Token</label>${input('bearer.token', auth.bearer.token, L('eyJhbGciOi... hoặc {{token}}', 'eyJhbGciOi... or {{token}}'))}
          <p class="text-xs text-base-content/65 mt-2">${L('Mẹo: lưu token vào environment bằng script Tests của request login', 'Tip: store the token in an environment from the login request\'s Tests script')}: <code class="text-primary">pm.environment.set("token", pm.response.json().data.token)</code></p>`;
        break;
      case 'basic':
        body = `<div><label class="${LABEL}">Username</label>${input('basic.username', auth.basic.username, 'username')}</div>
          <div><label class="${LABEL}">Password</label>${secret('basic.password', auth.basic.password, 'password')}</div>`;
        break;
      case 'apikey':
        body = `<div><label class="${LABEL}">Key</label>${input('apikey.key', auth.apikey.key, 'X-API-Key')}</div>
          <div><label class="${LABEL}">Value</label>${input('apikey.value', auth.apikey.value, L('giá trị hoặc {{apiKey}}', 'value or {{apiKey}}'))}</div>
          <div><label class="${LABEL}">${L('Gửi qua', 'Add to')}</label>
            <select ${b('apikey.in')} class="select select-sm select-bordered">
              <option value="header" ${auth.apikey.in === 'header' ? 'selected' : ''}>Header</option>
              <option value="query" ${auth.apikey.in === 'query' ? 'selected' : ''}>Query Params</option>
            </select></div>`;
        break;
      default:
        body = `<div class="text-sm text-base-content/70 pt-7">${L('Không có cấu hình cho loại này.', 'Nothing to configure for this type.')}</div>`;
    }
    return `
      <div class="p-4 space-y-4 max-w-2xl break-words">
        <div>
          <label class="${LABEL}">${L('Loại xác thực', 'Auth type')}</label>
          <select ${b('type')} class="select select-sm select-bordered w-full max-w-xs">
            ${types.map(([v, l]) => `<option value="${v}" ${auth.type === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select>
          <p class="text-xs text-base-content/65 mt-2 leading-relaxed">${descs[auth.type] || ''}</p>
        </div>
        <div class="space-y-3 min-w-0">${body}</div>
      </div>`;
  },

  headersPane(r) {
    const built = this.safeBuild();
    const autos = built ? built.headers.filter(h => h.auto) : [];
    return `
      <div class="p-4 space-y-5">
        <div>
          <div class="flex items-center justify-between mb-2">
            <h3 class="text-sm font-semibold">Headers</h3>
            ${this.bulkToggle('headers')}
          </div>
          ${this.kvEditor('headers', r.headers, { keyPh: 'Header', keyList: 'rc-header-names' })}
          <datalist id="rc-header-names">${['Accept', 'Accept-Language', 'Authorization', 'Cache-Control', 'Content-Type', 'If-None-Match', 'X-Api-Key', 'X-Requested-With', 'X-Request-Id'].map(h => `<option value="${h}">`).join('')}</datalist>
        </div>
        <div>
          <h3 class="text-sm font-semibold mb-2 flex items-center gap-1.5">${I('lock', 14, 'opacity-70')} ${L('Headers tự động', 'Auto-generated headers')} <span class="text-xs font-normal text-base-content/65">(${L('từ Authorization & Body', 'from Authorization & Body')})</span></h3>
          ${autos.length ? `
            <table class="rc-kv">
              <tbody>${autos.map(h => `
                <tr><td class="w-[35%]"><input class="rc-cell" readonly value="${attr(h.key)}"></td>
                    <td><input class="rc-cell" readonly value="${attr(h.value)}"></td>
                    <td class="w-24 text-center"><span class="badge badge-sm badge-ghost">${h.auto === 'auth' ? 'Auth' : 'Body'}</span></td></tr>`).join('')}
              </tbody>
            </table>` : `<p class="text-xs text-base-content/65">${L('Không có.', 'None.')}</p>`}
          <p class="text-xs text-base-content/65 mt-2">${L('Trình duyệt tự thêm/quản lý các header như <code>User-Agent</code>, <code>Origin</code>, <code>Cookie</code>, <code>Host</code> – không thể ghi đè từ web.', 'The browser adds/manages headers such as <code>User-Agent</code>, <code>Origin</code>, <code>Cookie</code>, <code>Host</code> – they cannot be overridden from a web page.')}</p>
        </div>
      </div>`;
  },

  bodyPane(r) {
    const b = r.body;
    const isGet = r.method === 'GET' || r.method === 'HEAD';
    let content;
    switch (b.mode) {
      case 'raw':
        content = `
          <textarea id="rc-body-raw" data-bind="req.body.raw" class="rc-code flex-1" spellcheck="false" placeholder="${b.rawLang === 'json' ? '{\n  &quot;key&quot;: &quot;value&quot;\n}' : L('Nội dung body...', 'Body content...')}">${esc(b.raw)}</textarea>
          <div id="rc-json-status" class="text-xs min-h-[1rem]"></div>`;
        break;
      case 'urlencoded':
        content = `<div>${this.kvEditor('urlencoded', b.urlencoded)}</div>`;
        break;
      case 'formdata':
        content = `<div>${this.kvTable('formdata', b.formdata, { file: true })}</div>
          <p class="text-xs text-base-content/65">${L('Content-Type multipart/form-data (kèm boundary) do trình duyệt tự đặt. File không được lưu lại sau khi tải lại trang.', 'The browser sets Content-Type multipart/form-data (with boundary) itself. Files are not kept after a page reload.')}</p>`;
        break;
      case 'binary':
        content = `
          <div class="flex flex-col gap-2">
            <input type="file" data-bind="req.body.binary" class="file-input file-input-sm file-input-bordered w-full max-w-md">
            <div class="text-sm">${b.binary ? `${L('Đã chọn', 'Selected')}: <b>${esc(b.binary.name)}</b> (${H.formatBytes(b.binary.size)})` : `<span class="text-base-content/65">${L('Chưa chọn file.', 'No file selected.')}</span>`}</div>
          </div>`;
        break;
      default:
        content = `<div class="flex-1 grid place-items-center text-sm text-base-content/65 py-10">${L('Request này không có body.', 'This request has no body.')}</div>`;
    }
    return `
      <div class="p-4 flex flex-col gap-3 h-full min-h-[16rem]">
        <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
          ${BODY_MODES.map(([v, l]) => `
            <label class="flex items-center gap-1.5 text-sm cursor-pointer">
              <input type="radio" name="rc-body-mode" class="radio radio-xs radio-primary" data-bind="req.body.mode" value="${v}" ${b.mode === v ? 'checked' : ''}> ${l}
            </label>`).join('')}
          ${b.mode === 'raw' ? `
            <div class="flex items-center gap-1 ml-auto">
              <select data-bind="req.body.rawLang" class="select select-xs select-bordered">
                ${RAW_LANGS.map(([v, l]) => `<option value="${v}" ${b.rawLang === v ? 'selected' : ''}>${l}</option>`).join('')}
              </select>
              ${b.rawLang === 'json' ? '<button class="btn btn-xs btn-ghost" data-action="beautify">Beautify</button>' : ''}
            </div>` : (b.mode === 'urlencoded' ? `<div class="ml-auto">${this.bulkToggle('urlencoded')}</div>` : '')}
        </div>
        ${isGet && b.mode !== 'none' ? `<div class="alert alert-warning py-2 text-sm">${I('alert', 16)} ${L(`Trình duyệt không cho phép gửi body với ${r.method} – body sẽ bị bỏ qua. Đổi method sang POST/PUT/PATCH nếu cần gửi body.`, `Browsers cannot send a body with ${r.method} – it will be ignored. Switch to POST/PUT/PATCH to send a body.`)}</div>` : ''}
        ${content}
      </div>`;
  },

  updateJsonStatus() {
    const el = this.q('#rc-json-status');
    if (!el) return;
    const b = this.req.body;
    if (b.mode !== 'raw' || b.rawLang !== 'json' || !b.raw.trim()) { el.innerHTML = ''; return; }
    try {
      JSON.parse(b.raw.replace(H.VAR_RE, '0'));
      el.innerHTML = `<span class="text-success">${I('check', 12, 'inline -mt-0.5')} ${L('JSON hợp lệ', 'Valid JSON')}</span>`;
    } catch (e) {
      el.innerHTML = `<span class="text-error">${I('alert', 12, 'inline -mt-0.5')} ${esc(e.message)}</span>`;
    }
  },

  scriptPane(kind, r) {
    const isPre = kind === 'pre';
    const snippets = SNIPPETS[isPre ? 'prerequest' : 'test'];
    return `
      <div class="p-4 h-full flex gap-4 min-h-[16rem]">
        <div class="flex-1 flex flex-col min-w-0 gap-2">
          <p class="text-xs text-base-content/70">${isPre
            ? L('Chạy <b>trước</b> khi gửi request. Dùng <code>pm.environment.set()</code>, <code>pm.request.headers.upsert()</code>, <code>await pm.sendRequest()</code>...', 'Runs <b>before</b> the request is sent. Use <code>pm.environment.set()</code>, <code>pm.request.headers.upsert()</code>, <code>await pm.sendRequest()</code>...')
            : L('Chạy <b>sau</b> khi nhận response. Dùng <code>pm.test()</code>, <code>pm.expect()</code>, <code>pm.response.json()</code>, lưu biến bằng <code>pm.environment.set()</code>.', 'Runs <b>after</b> the response arrives. Use <code>pm.test()</code>, <code>pm.expect()</code>, <code>pm.response.json()</code>, store variables with <code>pm.environment.set()</code>.')}</p>
          <textarea id="rc-script" data-bind="req.${isPre ? 'preScript' : 'tests'}" class="rc-code flex-1" spellcheck="false" placeholder="// JavaScript">${esc(isPre ? r.preScript : r.tests)}</textarea>
        </div>
        <div class="w-56 shrink-0 hidden md:flex flex-col overflow-auto">
          <div class="text-xs font-semibold uppercase tracking-wide text-base-content/65 mb-2">Snippets</div>
          ${snippets.map((s, i) => `<button class="text-left text-sm text-primary hover:underline py-1" data-action="snippet" data-kind="${isPre ? 'prerequest' : 'test'}" data-i="${i}">${esc(s.label)}</button>`).join('')}
          <div class="mt-3 text-xs text-base-content/65 leading-relaxed">${L('Kết quả test xem ở tab <b>Tests</b>, log ở tab <b>Console</b> của response.', 'See test results in the <b>Tests</b> tab and logs in the <b>Console</b> tab of the response.')}</div>
        </div>
      </div>`;
  },

  settingsPane(r) {
    const s = r.settings;
    const row = (title, desc, control) => `
      <div class="flex items-start justify-between gap-6 py-3 border-b border-base-content/10">
        <div><div class="text-sm font-medium">${title}</div><div class="text-xs text-base-content/65 mt-0.5">${desc}</div></div>
        <div class="shrink-0">${control}</div>
      </div>`;
    return `
      <div class="p-4 max-w-2xl">
        ${row('Timeout (ms)', L('Tự hủy request nếu quá thời gian này. 0 = không giới hạn.', 'Abort the request after this long. 0 = no limit.'),
          `<input type="number" min="0" step="500" data-bind="req.settings.timeout" value="${s.timeout}" class="input input-sm input-bordered w-28">`)}
        ${row('Redirect', L('Cách xử lý response 3xx.', 'How 3xx responses are handled.'),
          `<select data-bind="req.settings.redirect" class="select select-sm select-bordered">
             ${[['follow', L('Tự động theo', 'Follow')], ['manual', L('Không theo', 'Don\'t follow')], ['error', L('Báo lỗi', 'Error')]].map(([v, l]) => `<option value="${v}" ${s.redirect === v ? 'selected' : ''}>${l}</option>`).join('')}
           </select>`)}
        ${row('Cookies (credentials)', L('"include" gửi kèm cookie của trình duyệt tới API khác domain (server phải bật Access-Control-Allow-Credentials).', '"include" sends browser cookies to cross-origin APIs (the server must enable Access-Control-Allow-Credentials).'),
          `<select data-bind="req.settings.credentials" class="select select-sm select-bordered">
             ${['same-origin', 'include', 'omit'].map(v => `<option value="${v}" ${s.credentials === v ? 'selected' : ''}>${v}</option>`).join('')}
           </select>`)}
      </div>`;
  },

  // ==========================================================================
  // Response
  // ==========================================================================
  renderResponse() {
    const el = this.q('#rc-res-pane');
    if (!el) return;
    const t = this.tab;
    const res = t.response;
    if (t.loading) {
      el.innerHTML = `
        <div class="rc-subtabs"><span class="rc-subtab active">Response</span></div>
        <div class="flex-1 grid place-items-center">
          <div class="flex flex-col items-center gap-3 text-base-content/75">
            <span class="loading loading-spinner loading-md text-primary"></span>
            <div class="text-sm">${L('Đang gửi request...', 'Sending request...')}</div>
            <button class="btn btn-sm btn-outline" data-action="cancel">${L('Hủy', 'Cancel')}</button>
          </div>
        </div>`;
      return;
    }
    if (!res) {
      el.innerHTML = `
        <div class="rc-subtabs"><span class="rc-subtab active">Response</span></div>
        <div class="flex-1 grid place-items-center p-6">
          <div class="text-center max-w-sm space-y-3">
            <div class="mx-auto w-14 h-14 rounded-2xl bg-primary/10 text-primary grid place-items-center">${I('send', 26)}</div>
            <div class="text-base font-semibold">${L('Chưa có response', 'No response yet')}</div>
            <p class="text-sm text-base-content/70">${L('Nhập URL rồi nhấn <b>Gửi</b> hoặc', 'Enter a URL and click <b>Send</b> or press')} <kbd class="kbd kbd-sm">Ctrl</kbd> + <kbd class="kbd kbd-sm">Enter</kbd>.</p>
          </div>
        </div>`;
      return;
    }
    const tests = res.tests || [];
    const passed = tests.filter(x => x.pass).length;
    const nH = res.headers?.length || 0;
    const tabs = [
      ['body', 'Body', ''],
      ['headers', 'Headers', nH ? `<span class="rc-count">(${nH})</span>` : ''],
      ['tests', 'Tests', tests.length ?`<span class="ml-1 text-xs font-semibold ${passed === tests.length ? 'text-success' : 'text-error'}">(${passed}/${tests.length})</span>` : ''],
      ['console', 'Console', res.logs?.some(l => l.level === 'error' || l.level === 'warn') ? '<span class="rc-flag !bg-warning"></span>' : ''],
    ];
    const meta = res.error
      ? `<span class="font-semibold text-error">${res.error.aborted ? L('Đã hủy', 'Cancelled') : res.error.timeout ? 'Timeout' : L('Lỗi kết nối', 'Connection error')}</span>`
      : `<b class="${statusClass(res.status)}" title="Status">${res.status} ${esc(res.statusText)}</b>
         <span class="text-base-content/40">·</span><span title="${L('Thời gian phản hồi', 'Response time')}">${res.time} ms</span>
         <span class="text-base-content/40">·</span><span title="${L('Kích thước body', 'Body size')}">${H.formatBytes(res.size)}</span>`;
    el.innerHTML = `
      <div class="rc-subtabs items-center">
        ${tabs.map(([id, label, extra]) => `<button class="rc-subtab ${t.resTab === id ? 'active' : ''}" data-action="res-tab" data-v="${id}">${label}${extra}</button>`).join('')}
        <div class="ml-auto flex items-center gap-1.5 pl-3 text-xs font-code whitespace-nowrap">${meta}</div>
      </div>
      <div id="rc-res-body" class="flex-1 min-h-0 flex flex-col"></div>`;
    this.renderResBody();
  },

  renderResBody() {
    const el = this.q('#rc-res-body');
    if (!el) return;
    const t = this.tab;
    const res = t.response;
    if (!res) return;
    const note = (html) => `<div class="p-6 text-sm text-base-content/75">${html}</div>`;

    if (t.resTab === 'headers') {
      el.innerHTML = `
        <div class="flex-1 overflow-auto p-4">
          ${res.headers?.length ? `
            <table class="rc-kv">
              <thead><tr><th class="w-[35%]">Header</th><th>Value</th></tr></thead>
              <tbody>${res.headers.map(([k, v]) => `<tr><td class="px-3 py-1.5 font-code font-medium">${esc(k)}</td><td class="px-3 py-1.5 font-code break-all select-all">${esc(v)}</td></tr>`).join('')}</tbody>
            </table>` : `<p class="text-sm text-base-content/70">${L('Không có header.', 'No headers.')}</p>`}
          <p class="text-xs text-base-content/65 mt-3">${L('Do CORS, trình duyệt chỉ hiển thị các header an toàn và header được server khai báo trong <code>Access-Control-Expose-Headers</code>.', 'Because of CORS, the browser only exposes safelisted headers and those listed by the server in <code>Access-Control-Expose-Headers</code>.')}</p>
        </div>`;
      return;
    }

    if (t.resTab === 'tests') {
      const tests = res.tests || [];
      el.innerHTML = `<div class="flex-1 overflow-auto">${tests.length ? tests.map(x => `
        <div class="flex items-start gap-3 px-4 py-2.5 border-b border-base-content/10">
          <span class="badge badge-sm font-bold ${x.skipped ? 'badge-ghost' : x.pass ? 'badge-success' : 'badge-error'} mt-0.5">${x.skipped ? 'SKIP' : x.pass ? 'PASS' : 'FAIL'}</span>
          <div class="min-w-0">
            <div class="text-sm">${esc(x.name)}</div>
            ${x.error ? `<div class="text-xs text-error font-code mt-0.5 break-words">${esc(x.error)}</div>` : ''}
          </div>
        </div>`).join('') : note(L('Chưa có test nào. Viết test ở tab <b>Tests</b> của request, ví dụ: <code>pm.test("OK", () =&gt; pm.response.to.have.status(200))</code>.', 'No tests yet. Write tests in the request\'s <b>Tests</b> tab, e.g. <code>pm.test("OK", () =&gt; pm.response.to.have.status(200))</code>.'))}</div>`;
      return;
    }

    if (t.resTab === 'console') {
      const color = { error: 'text-error', warn: 'text-warning', req: 'text-info font-semibold', info: 'text-base-content', log: 'text-base-content/85' };
      el.innerHTML = `<div class="flex-1 overflow-auto">${(res.logs || []).map(l => `
        <div class="rc-console-row ${color[l.level] || ''}"><span class="text-base-content/50 mr-2 text-xs">[${esc(l.src || 'log')}]</span>${esc(l.msg)}</div>`).join('') || note(L('Console trống.', 'Console is empty.'))}</div>`;
      return;
    }

    // --- Body tab -------------------------------------------------------------
    if (res.error) {
      el.innerHTML = `<div class="flex-1 overflow-auto p-5">${this.errorHtml(res)}</div>`;
      return;
    }
    const ct = (res.contentType || '').toLowerCase();
    const text = res.text ?? '';
    let json;
    if (!res.blob && (/json/.test(ct) || /^\s*[[{]/.test(text))) {
      try { json = JSON.parse(text); } catch { /* not JSON */ }
    }
    const kind = res.blob ? (ct.split(';')[0] || 'binary') : json !== undefined ? 'JSON' : /html/.test(ct) ? 'HTML' : /xml/.test(ct) ? 'XML' : 'Text';
    const view = t.resView || 'pretty';
    const wrap = this.S.settings.wrap;
    const vbtn = (v, l) => `<button class="btn btn-xs join-item ${view === v ? 'btn-active btn-primary' : ''}" data-action="res-view" data-v="${v}">${l}</button>`;

    let content;
    if (res.type === 'opaqueredirect') {
      content = note(L('Server trả về redirect nhưng Redirect = "Không theo". Trình duyệt ẩn chi tiết của response redirect.', 'The server returned a redirect but Redirect = "Don\'t follow". Browsers hide the details of redirect responses.'));
    } else if (res.blob) {
      if (ct.startsWith('image/')) {
        this.revokePreview();
        this.previewUrl = URL.createObjectURL(res.blob);
        content = `<div class="p-4"><img src="${this.previewUrl}" class="max-w-full rounded border border-base-content/10" alt="Response image"></div>`;
      } else {
        content = note(L(`Response nhị phân (<code>${esc(ct || 'unknown')}</code>, ${H.formatBytes(res.size)}). Nhấn nút tải về để lưu file.`, `Binary response (<code>${esc(ct || 'unknown')}</code>, ${H.formatBytes(res.size)}). Use the download button to save it.`));
      }
    } else if (!text) {
      content = note(L('Response không có body.', 'The response has no body.'));
    } else if (view === 'preview' && /html/.test(ct)) {
      content = `<iframe sandbox="" class="w-full h-full min-h-[300px] bg-white" srcdoc="${attr(text)}" title="HTML preview"></iframe>`;
    } else {
      let display = text;
      let html;
      if (view !== 'raw' && json !== undefined) {
        display = JSON.stringify(json, null, 2);
        html = display.length <= PRETTY_LIMIT ? highlightJson(display) : esc(display);
      } else {
        html = esc(display);
      }
      const lineCount = display.split('\n').length;
      const gutter = !wrap && lineCount <= 50000
        ? `<pre class="rc-gutter py-3 pl-3">${Array.from({ length: lineCount }, (_, i) => i + 1).join('\n')}</pre>`
        : '';
      content = `<div class="flex rc-res-code ${wrap ? '' : 'min-w-max'}">${gutter}<pre class="py-3 px-4 flex-1 ${wrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre'}">${html}</pre></div>`;
    }

    el.innerHTML = `
      <div class="flex items-center gap-2 px-3 py-2 border-b border-base-content/10 shrink-0">
        <div class="join">${vbtn('pretty', 'Pretty')}${vbtn('raw', 'Raw')}${vbtn('preview', L('Xem trước', 'Preview'))}</div>
        <span class="badge badge-sm badge-ghost">${esc(kind)}</span>
        <div class="ml-auto flex items-center gap-0.5">
          <button class="btn btn-xs btn-ghost btn-square ${wrap ? 'btn-active' : ''}" data-action="res-wrap" title="${L('Tự xuống dòng', 'Word wrap')}">${I('wrap', 14)}</button>
          <button class="btn btn-xs btn-ghost btn-square" data-action="res-copy" title="${L('Copy body', 'Copy body')}">${I('copy', 14)}</button>
          <button class="btn btn-xs btn-ghost btn-square" data-action="res-download" title="${L('Tải response về', 'Download response')}">${I('download', 14)}</button>
        </div>
      </div>
      <div class="flex-1 min-h-0 overflow-auto bg-base-200/40">${content}</div>`;
  },

  errorHtml(res) {
    const e = res.error;
    if (e.aborted) return `<div class="text-sm">${L('Request đã bị hủy.', 'The request was cancelled.')}</div>`;
    if (e.timeout) return `<div class="text-sm">${L(`Request vượt quá thời gian chờ (${this.req.settings.timeout} ms). Có thể tăng ở tab <b>Cài đặt</b>.`, `The request timed out (${this.req.settings.timeout} ms). You can raise it in the <b>Settings</b> tab.`)}</div>`;
    const url = res.url || '';
    const tips = [
      L(`<b>CORS</b>: server chưa trả header <code>Access-Control-Allow-Origin</code> cho origin <code>${esc(location.origin)}</code>. Hãy bật CORS ở server (thêm origin này), hoặc cấu hình <a class="link link-primary" data-action="settings">CORS proxy</a>.`, `<b>CORS</b>: the server did not return <code>Access-Control-Allow-Origin</code> for origin <code>${esc(location.origin)}</code>. Enable CORS on the server (allow this origin) or configure a <a class="link link-primary" data-action="settings">CORS proxy</a>.`),
      L('Server không chạy, sai URL/port, hoặc DNS không phân giải được (VPN/mạng nội bộ?).', 'The server is down, the URL/port is wrong, or DNS cannot resolve it (VPN / internal network?).'),
      L('<b>HTTPS tự ký</b> (self-signed): mở URL API trực tiếp trên trình duyệt một lần để chấp nhận chứng chỉ, rồi thử lại.', '<b>Self-signed HTTPS</b>: open the API URL directly in the browser once to accept the certificate, then retry.'),
    ];
    if (location.protocol === 'https:' && /^http:\/\//i.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])/i.test(url)) {
      tips.unshift(L('<b>Mixed content</b>: trang đang chạy HTTPS nên trình duyệt chặn gọi API HTTP. Dùng HTTPS cho API hoặc chạy DevPulse ở localhost.', '<b>Mixed content</b>: this page runs on HTTPS, so the browser blocks calls to HTTP APIs. Use HTTPS for the API or run DevPulse on localhost.'));
    }
    return `
      <div class="rounded-xl border border-error/30 bg-error/5 p-4 space-y-3">
        <div class="flex items-center gap-2 text-error font-semibold">${I('alert', 18)} ${L('Không nhận được response', 'No response received')}</div>
        <div class="font-code text-sm break-words">${esc(e.message)}</div>
        <div class="text-sm text-base-content/85">${L('Nguyên nhân thường gặp', 'Common causes')}:</div>
        <ul class="list-disc pl-5 space-y-1.5 text-sm text-base-content/85">${tips.map(x => `<li>${x}</li>`).join('')}</ul>
        <div class="text-xs text-base-content/65">${L('Xem tab <b>Console</b> để biết request thực tế đã gửi. Trình duyệt không tiết lộ chi tiết lỗi CORS cho JavaScript – mở DevTools (F12) → Console để xem lý do chính xác.', 'Check the <b>Console</b> tab for the request that was actually sent. Browsers hide CORS error details from JavaScript – open DevTools (F12) → Console for the exact reason.')}</div>
      </div>`;
  },

  revokePreview() {
    if (this.previewUrl) URL.revokeObjectURL(this.previewUrl);
    this.previewUrl = null;
  },

  // ==========================================================================
  // Sending
  // ==========================================================================
  async send() {
    const tab = this.tab;
    if (tab.loading) return;
    if (!tab.req.url.trim()) {
      showToast(L('Vui lòng nhập URL', 'Please enter a URL'), 'warning');
      this.q('#rc-url')?.focus();
      return;
    }
    const col = this.tabCollection(tab);
    const env = this.activeEnv();
    const logs = [];
    const local = {};
    const scopes = { local, env, globals: this.S.globals, colVars: col?.vars || null };
    const resolver = H.makeResolver(() => [local, H.kvToObject(env?.vars), H.kvToObject(col?.vars), H.kvToObject(this.S.globals)]);
    const workReq = structuredClone(tab.req);
    const ctrl = new AbortController();
    let timedOut = false;
    let timer = null;
    let built = null;
    const tests = [];

    tab.loading = true;
    tab.abort = ctrl;
    tab.response = null;
    this.renderTabs();
    if (this.tab === tab) { this.updateSendBtn(); this.renderResponse(); }

    const scriptCtx = (event, code, response) => ({
      event, code, logs, workReq, response, scopes, resolver,
      onVarsChanged: () => { this.updateUrlPreview(); this.persist(); },
      sendRequest: (opts) => this.scriptSendRequest(opts, resolver, ctrl.signal),
    });

    try {
      const pre = await runScript(scriptCtx('prerequest', workReq.preScript));
      tests.push(...pre.tests);
      if (ctrl.signal.aborted) throw new DOMException('Aborted', 'AbortError');

      built = H.buildHttpRequest(workReq, { resolve: resolver.resolve, collection: col });
      const leftovers = new Set([
        ...resolver.unresolved(resolver.resolve(workReq.url)),
        ...built.headers.flatMap(h => resolver.unresolved(h.value)),
        ...(built.body?.text ? resolver.unresolved(built.body.text) : []),
      ]);
      leftovers.forEach(n => logs.push({ level: 'warn', msg: L(`Biến {{${n}}} chưa được định nghĩa (chọn environment hoặc khai báo biến).`, `Variable {{${n}}} is not defined (select an environment or declare it).`), src: 'request' }));
      built.warnings.forEach(w => logs.push({ level: 'warn', msg: w, src: 'request' }));
      logs.push({ level: 'req', msg: `→ ${built.method} ${built.url}`, src: 'request' });
      logs.push({ level: 'log', msg: built.headers.length ? 'Headers:\n' + built.headers.map(h => `  ${h.key}: ${h.value}`).join('\n') : `Headers: ${L('(không có)', '(none)')}`, src: 'request' });
      if (built.body?.text) logs.push({ level: 'log', msg: `Body:\n${built.body.text.length > 3000 ? built.body.text.slice(0, 3000) + '\n…' : built.body.text}`, src: 'request' });
      if (built.body?.type === 'formdata') logs.push({ level: 'log', msg: `Body (form-data): ${built.body.parts.map(p => p.key + (p.type === 'file' ? `=@${p.fileName}` : `=${p.value}`)).join(', ')}`, src: 'request' });

      const timeout = Number(workReq.settings.timeout) || 0;
      if (timeout > 0) timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, timeout);
      const res = await H.executeHttp(built, workReq.settings, {
        proxyUrl: this.S.settings.proxyUrl,
        signal: ctrl.signal,
        warn: (m) => logs.push({ level: 'warn', msg: m, src: 'request' }),
      });
      clearTimeout(timer);
      logs.push({ level: res.status >= 400 ? 'warn' : 'info', msg: `← ${res.status} ${res.statusText} · ${res.time} ms · ${H.formatBytes(res.size)}`, src: 'response' });

      const post = await runScript(scriptCtx('test', workReq.tests, res));
      tests.push(...post.tests);
      tab.response = { ...res, tests, logs };
      this.addHistory(tab.req, res.status);
    } catch (err) {
      clearTimeout(timer);
      const aborted = err?.name === 'AbortError';
      logs.push({ level: 'error', msg: timedOut ? L(`Timeout sau ${workReq.settings.timeout} ms`, `Timed out after ${workReq.settings.timeout} ms`) : aborted ? L('Request đã bị hủy', 'Request cancelled') : `${L('Lỗi', 'Error')}: ${err?.message || err}`, src: 'request' });
      tab.response = { error: { message: err?.message || String(err), aborted: aborted && !timedOut, timeout: timedOut }, url: built?.url || tab.req.url, tests, logs, headers: [] };
      if (!aborted) this.addHistory(tab.req, 0);
    } finally {
      tab.loading = false;
      tab.abort = null;
      this.persist();
      if (this.mounted) {
        this.renderTabs();
        if (this.tab === tab) { this.updateSendBtn(); this.renderResponse(); }
      }
    }
  },

  async scriptSendRequest(opts, resolver, signal) {
    const o = typeof opts === 'string' ? { url: opts, method: 'GET' } : (opts || {});
    const url = resolver.resolve(typeof o.url === 'string' ? o.url : o.url?.raw || '');
    const headers = new Headers();
    const hdr = o.header || o.headers;
    if (Array.isArray(hdr)) hdr.forEach(h => h?.key && headers.append(h.key, resolver.resolve(h.value)));
    else if (hdr && typeof hdr === 'object') Object.entries(hdr).forEach(([k, v]) => headers.append(k, resolver.resolve(v)));
    let body;
    const b = o.body;
    if (typeof b === 'string') body = resolver.resolve(b);
    else if (b?.mode === 'raw') body = resolver.resolve(typeof b.raw === 'string' ? b.raw : JSON.stringify(b.raw));
    else if (b?.mode === 'urlencoded') body = new URLSearchParams((b.urlencoded || []).map(p => [p.key, resolver.resolve(p.value)]));
    const t0 = performance.now();
    const res = await fetch(H.applyProxy(url, this.S.settings.proxyUrl), { method: (o.method || 'GET').toUpperCase(), headers, body, signal });
    const text = await res.text();
    return {
      code: res.status,
      status: res.statusText || H.STATUS_TEXT[res.status] || '',
      responseTime: Math.round(performance.now() - t0),
      headers: { get: (n) => res.headers.get(n), has: (n) => res.headers.has(n) },
      text: () => text,
      json: () => JSON.parse(text),
    };
  },

  addHistory(req, status) {
    this.S.history.unshift({ id: M.uid(), ts: Date.now(), method: req.method, url: req.url, name: req.name, status, req: M.serializeRequest(req) });
    if (this.S.history.length > M.MAX_HISTORY) this.S.history.length = M.MAX_HISTORY;
    if (this.mounted && this.S.settings.sidebarTab === 'history') this.renderSideList();
  },

  // ==========================================================================
  // Tabs & saving
  // ==========================================================================
  markDirty() {
    const t = this.tab;
    if (!t.dirty) { t.dirty = true; this.renderTabs(); }
  },

  openInTab(req, savedRef = null) {
    const cur = this.tab;
    const pristine = cur && !cur.savedRef && !cur.dirty && !cur.req.url && !cur.response && !cur.loading;
    const tab = M.newTab(req, savedRef);
    if (pristine) this.S.tabs.splice(this.S.tabs.indexOf(cur), 1, tab);
    else this.S.tabs.push(tab);
    this.activateTab(tab.id);
    if (window.innerWidth < 1024 && this.S.settings.sidebarOpen) this.toggleSidebar(false);
    return tab;
  },

  activateTab(id) {
    this.S.activeTabId = id;
    this.revokePreview();
    this.renderTabs();
    this.renderEditor();
    this.renderSideList();
    this.persist();
  },

  closeTab(id) {
    const t = this.S.tabs.find(x => x.id === id);
    if (!t) return;
    if (t.dirty && t.savedRef && !confirm(L(`"${t.req.name}" có thay đổi chưa lưu. Vẫn đóng tab?`, `"${t.req.name}" has unsaved changes. Close anyway?`))) return;
    t.abort?.abort();
    const idx = this.S.tabs.indexOf(t);
    this.S.tabs.splice(idx, 1);
    if (!this.S.tabs.length) this.S.tabs.push(M.newTab());
    if (this.S.activeTabId === id) {
      this.activateTab(this.S.tabs[Math.min(idx, this.S.tabs.length - 1)].id);
    } else {
      this.renderTabs();
      this.persist();
    }
  },

  save() {
    const t = this.tab;
    const col = this.tabCollection(t);
    const idx = col ? col.requests.findIndex(r => r.id === t.savedRef.reqId) : -1;
    if (col && idx >= 0) {
      const copy = M.cloneRequest(t.req);
      copy.id = t.savedRef.reqId;
      col.requests[idx] = copy;
      t.dirty = false;
      this.renderTabs();
      this.renderSideList();
      this.persist();
      showToast(L('Đã lưu request', 'Request saved'), 'success', 1500);
      return;
    }
    this.openSaveModal();
  },

  openSaveModal() {
    const t = this.tab;
    const cols = this.S.collections;
    this.modalKind = 'save';
    this.openModal({
      title: L('Lưu request', 'Save request'),
      body: `
        <div class="space-y-4">
          <div><label class="${LABEL}">${L('Tên request', 'Request name')}</label><input id="rc-save-name" class="input input-sm input-bordered w-full" value="${attr(t.req.name)}"></div>
          <div>
            <label class="${LABEL}">${L('Lưu vào collection', 'Save to collection')}</label>
            <select id="rc-save-col" class="select select-sm select-bordered w-full">
              ${cols.map(c => `<option value="${c.id}" ${c.id === t.savedRef?.colId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}
              <option value="__new" ${cols.length ? '' : 'selected'}>+ ${L('Tạo collection mới…', 'New collection…')}</option>
            </select>
            <input id="rc-save-newcol" class="input input-sm input-bordered w-full mt-2 ${cols.length ? 'hidden' : ''}" placeholder="${L('Tên collection mới', 'New collection name')}" value="My Collection">
          </div>
        </div>`,
      footer: `<button class="btn btn-sm btn-ghost" data-action="modal-close">${L('Hủy', 'Cancel')}</button><button class="btn btn-sm btn-primary" data-action="save-confirm">${L('Lưu', 'Save')}</button>`,
    });
    setTimeout(() => this.q('#rc-save-name')?.select(), 30);
  },

  saveConfirm() {
    const t = this.tab;
    const name = this.q('#rc-save-name').value.trim() || 'Untitled Request';
    let colId = this.q('#rc-save-col').value;
    if (colId === '__new') {
      const c = M.newCollection(this.q('#rc-save-newcol').value.trim() || 'New Collection');
      this.S.collections.push(c);
      colId = c.id;
    }
    const col = this.col(colId);
    const copy = M.cloneRequest(t.req);
    copy.id = M.uid();
    copy.name = name;
    col.requests.push(copy);
    col.open = true;
    t.req.name = name;
    t.savedRef = { colId, reqId: copy.id };
    t.dirty = false;
    this.S.settings.sidebarTab = 'collections';
    this.closeModal();
    this.renderTabs();
    this.renderEditor();
    this.renderSidebar();
    this.persist();
    showToast(L(`Đã lưu vào "${col.name}"`, `Saved to "${col.name}"`), 'success', 1800);
  },

  openSaved(colId, reqId) {
    const existing = this.S.tabs.find(t => t.savedRef?.reqId === reqId);
    if (existing) { this.activateTab(existing.id); return; }
    const r = this.col(colId)?.requests.find(x => x.id === reqId);
    if (r) this.openInTab(M.cloneRequest(r), { colId, reqId });
  },

  toggleSidebar(force) {
    const st = this.S.settings;
    st.sidebarOpen = force ?? !st.sidebarOpen;
    const el = this.q('#rc-sidebar');
    el.classList.toggle('hidden', !st.sidebarOpen);
    el.classList.toggle('flex', st.sidebarOpen);
    this.persist();
  },

  // ==========================================================================
  // URL <-> params sync
  // ==========================================================================
  syncUrlToParams() {
    const r = this.req;
    const { query } = H.splitUrl(r.url);
    const parsed = H.parseQuery(query || '').map(p => M.kv(p.key, p.value));
    const disabled = r.params.filter(p => !p.enabled && (p.key || p.value));
    r.params = M.ensureTrailing([...parsed, ...disabled]);
    const names = H.extractPathVars(r.url);
    r.pathVars = names.map(n => r.pathVars.find(p => p.key === n) || M.kv(n, ''));
    if (this.tab.reqTab === 'params' && !this.bulk.params) this.renderReqBody();
  },

  syncParamsToUrl() {
    const r = this.req;
    const { base, hash } = H.splitUrl(r.url);
    const qs = H.buildQuery(r.params);
    r.url = base + (qs ? `?${qs}` : '') + hash;
    const input = this.q('#rc-url');
    if (input && input.value !== r.url) input.value = r.url;
    this.updateUrlPreview();
  },

  // ==========================================================================
  // Modals
  // ==========================================================================
  openModal({ title, body, footer = '', wide = false }) {
    const dlg = this.q('#rc-modal');
    const box = this.q('#rc-modal-box');
    box.className = `modal-box p-0 w-11/12 ${wide ? 'max-w-4xl' : 'max-w-lg'} border border-base-content/10 bg-base-100 flex flex-col max-h-[85vh]`;
    box.innerHTML = `
      <div class="flex items-center gap-3 px-5 py-3.5 border-b border-base-content/10 shrink-0">
        <h3 class="font-semibold text-base flex-1 truncate">${title}</h3>
        <button class="btn btn-sm btn-ghost btn-square" data-action="modal-close" title="${L('Đóng', 'Close')}">${I('x', 16)}</button>
      </div>
      <div class="p-5 overflow-auto flex-1">${body}</div>
      ${footer ? `<div class="flex items-center justify-end gap-2 px-5 py-3 border-t border-base-content/10 shrink-0">${footer}</div>` : ''}`;
    if (!dlg.open) dlg.showModal();
  },

  closeModal() {
    const dlg = this.q('#rc-modal');
    if (dlg?.open) dlg.close();
  },

  onModalClosed() {
    const kind = this.modalKind;
    this.modalKind = null;
    const resolve = this._askResolve;
    this._askResolve = null;
    resolve?.(null);
    if (kind === 'col' || kind === 'env' || kind === 'settings') {
      this.renderSideList();
      this.renderEnvBar();
      this.renderEditor();
    }
  },

  askText(title, label, value = '') {
    return new Promise(resolve => {
      this.modalKind = 'ask';
      this.openModal({
        title,
        body: `<label class="${LABEL}">${label}</label><input id="rc-ask-input" class="input input-sm input-bordered w-full" value="${attr(value)}">`,
        footer: `<button class="btn btn-sm btn-ghost" data-action="modal-close">${L('Hủy', 'Cancel')}</button><button class="btn btn-sm btn-primary" data-action="ask-ok">OK</button>`,
      });
      this._askResolve = resolve;
      setTimeout(() => this.q('#rc-ask-input')?.select(), 30);
    });
  },

  askOk() {
    const v = this.q('#rc-ask-input')?.value.trim();
    const resolve = this._askResolve;
    this._askResolve = null;
    this.closeModal();
    resolve?.(v || null);
  },

  openColModal(id) {
    const c = this.col(id);
    if (!c) return;
    this.modalKind = 'col';
    this.openModal({
      title: L('Cài đặt collection', 'Collection settings'),
      wide: true,
      body: `
        <div class="space-y-6">
          <div><label class="${LABEL}">${L('Tên collection', 'Collection name')}</label><input data-bind="col:${id}.name" class="input input-sm input-bordered w-full" value="${attr(c.name)}"></div>
          <div>
            <div class="${LABEL}">Authorization <span class="font-normal text-xs text-base-content/65">– ${L('áp dụng cho các request chọn "Kế thừa từ collection"', 'used by requests set to "Inherit from collection"')}</span></div>
            <div id="rc-col-auth" class="rounded-lg border border-base-content/10">${this.authEditor(`col:${id}`, c.auth)}</div>
          </div>
          <div>
            <div class="${LABEL}">${L('Biến của collection', 'Collection variables')} <span class="font-normal text-xs text-base-content/65">– ${L('dùng {{tên}}; environment được ưu tiên hơn', 'use {{name}}; environments take precedence')}</span></div>
            ${this.kvTable(`colvars:${id}`, c.vars, { keyPh: L('Tên biến', 'Variable'), valPh: L('Giá trị', 'Value') })}
          </div>
        </div>`,
      footer: `<button class="btn btn-sm btn-primary" data-action="modal-close">${L('Xong', 'Done')}</button>`,
    });
  },

  openEnvModal(selId) {
    this.modalKind = 'env';
    this.envSel = selId || this.envSel || this.S.activeEnvId || 'globals';
    if (this.envSel !== 'globals' && !this.env(this.envSel)) this.envSel = 'globals';
    this.openModal({
      title: L('Environments & biến', 'Environments & variables'),
      wide: true,
      body: '<div id="rc-env-modal" class="flex flex-col md:flex-row gap-5 min-h-[22rem]"></div>',
      footer: `<span class="text-xs text-base-content/65 mr-auto">${L('Dùng <code>{{tên_biến}}</code> trong URL, params, headers, body, auth. Ưu tiên: Environment › Collection › Globals.', 'Use <code>{{variable}}</code> in URL, params, headers, body, auth. Precedence: Environment › Collection › Globals.')}</span><button class="btn btn-sm btn-primary" data-action="modal-close">${L('Xong', 'Done')}</button>`,
    });
    this.renderEnvModal();
  },

  renderEnvModal() {
    const el = this.q('#rc-env-modal');
    if (!el) return;
    const sel = this.envSel;
    const item = (id, name, isActive) => `
      <button class="rc-tree-row w-full ${sel === id ? 'active' : ''}" data-action="env-select" data-env="${id}">
        <span class="truncate flex-1 text-left">${esc(name)}</span>${isActive ? `<span class="badge badge-success badge-sm">${L('đang dùng', 'active')}</span>` : ''}
      </button>`;
    const left = `
      <div class="md:w-60 shrink-0 flex flex-col gap-0.5">
        ${item('globals', 'Globals', false)}
        <div class="text-xs font-semibold uppercase tracking-wide text-base-content/60 mt-3 mb-1 px-2">Environments</div>
        ${this.S.environments.map(e => item(e.id, e.name, e.id === this.S.activeEnvId)).join('')}
        <button class="btn btn-sm btn-ghost justify-start gap-1.5 mt-1" data-action="env-new">${I('plus', 14)} ${L('Tạo environment', 'New environment')}</button>
        <label class="btn btn-sm btn-ghost justify-start gap-1.5">${I('upload', 14)} ${L('Import (Postman)', 'Import (Postman)')}<input type="file" accept=".json,application/json" class="hidden" id="rc-env-import"></label>
      </div>`;
    let right;
    if (sel === 'globals') {
      right = `
        <div class="flex-1 min-w-0 space-y-3">
          <div><div class="text-base font-semibold">Globals</div><p class="text-xs text-base-content/65">${L('Biến dùng chung cho mọi request, ưu tiên thấp nhất.', 'Variables shared by every request, lowest precedence.')}</p></div>
          ${this.kvTable('globals', this.S.globals, { keyPh: L('Tên biến', 'Variable'), valPh: L('Giá trị', 'Value') })}
        </div>`;
    } else {
      const e = this.env(sel);
      const active = e.id === this.S.activeEnvId;
      right = `
        <div class="flex-1 min-w-0 space-y-3">
          <div class="flex flex-wrap items-center gap-2">
            <input data-bind="env:${e.id}.name" class="input input-sm input-bordered flex-1 min-w-[10rem] font-semibold" value="${attr(e.name)}">
            <button class="btn btn-sm ${active ? '' : 'btn-primary'}" data-action="env-activate" data-env="${active ? '' : e.id}">${active ? L('Bỏ chọn', 'Deactivate') : L('Dùng env này', 'Use this env')}</button>
            <button class="btn btn-sm btn-ghost btn-square" data-action="env-dup" data-env="${e.id}" title="${L('Nhân bản', 'Duplicate')}">${I('copy', 15)}</button>
            <button class="btn btn-sm btn-ghost btn-square" data-action="env-export" data-env="${e.id}" title="${L('Export (Postman)', 'Export (Postman)')}">${I('download', 15)}</button>
            <button class="btn btn-sm btn-ghost btn-square hover:text-error" data-action="env-delete" data-env="${e.id}" title="${L('Xóa', 'Delete')}">${I('trash', 15)}</button>
          </div>
          ${this.kvTable(`env:${e.id}`, e.vars, { keyPh: L('Tên biến', 'Variable'), valPh: L('Giá trị', 'Value') })}
        </div>`;
    }
    el.innerHTML = left + right;
  },

  openSettingsModal() {
    this.modalKind = 'settings';
    const st = this.S.settings;
    this.openModal({
      title: L('Cài đặt REST Client', 'REST Client settings'),
      body: `
        <div class="space-y-6">
          <div>
            <label class="${LABEL}">${L('CORS proxy (tùy chọn)', 'CORS proxy (optional)')}</label>
            <input data-bind="settings.proxyUrl" value="${attr(st.proxyUrl)}" class="input input-sm input-bordered w-full font-code" placeholder="https://my-proxy.example.com/?url={url}" spellcheck="false">
            <p class="text-xs text-base-content/70 mt-2 leading-relaxed">${L('Dùng khi API chưa bật CORS. <code>{url}</code> sẽ được thay bằng URL đã encode; nếu không có <code>{url}</code>, URL được nối thẳng vào cuối (kiểu cors-anywhere).', 'For APIs without CORS. <code>{url}</code> is replaced by the encoded URL; without <code>{url}</code> the URL is appended as-is (cors-anywhere style).')}<br>
            <span class="text-warning">⚠ ${L('Proxy sẽ thấy toàn bộ request (token, body) – chỉ dùng proxy do bạn tự host hoặc tin tưởng.', 'The proxy sees the whole request (tokens, body) – only use a proxy you host or trust.')}</span></p>
          </div>
          <div>
            <div class="${LABEL}">${L('Bố cục Request / Response', 'Request / Response layout')}</div>
            <div class="join">
              <button class="btn btn-sm join-item gap-1.5 ${st.layout === 'h' ? 'btn-active btn-primary' : ''}" data-action="set-layout" data-v="h">${I('columns', 15)} ${L('Ngang', 'Side by side')}</button>
              <button class="btn btn-sm join-item gap-1.5 ${st.layout === 'v' ? 'btn-active btn-primary' : ''}" data-action="set-layout" data-v="v">${I('rows', 15)} ${L('Dọc', 'Stacked')}</button>
            </div>
          </div>
          <div class="border-t border-base-content/10 pt-5">
            <div class="${LABEL}">${L('Dữ liệu', 'Data')}</div>
            <p class="text-xs text-base-content/70">${L('Tab, collections, environments và lịch sử được lưu trong trình duyệt này (localStorage). File đính kèm và response không được lưu.', 'Tabs, collections, environments and history are stored in this browser (localStorage). Attached files and responses are not saved.')}</p>
            <button class="btn btn-sm btn-outline btn-error mt-3" data-action="reset-all">${I('trash', 14)} ${L('Xóa toàn bộ dữ liệu REST Client', 'Reset all REST Client data')}</button>
          </div>
        </div>`,
      footer: `<button class="btn btn-sm btn-primary" data-action="modal-close">${L('Xong', 'Done')}</button>`,
    });
  },

  openCodeModal() {
    this.modalKind = 'code';
    this.openModal({
      title: 'Code snippet',
      wide: true,
      body: `
        <div class="flex items-center gap-2 mb-3">
          <select id="rc-code-lang" class="select select-sm select-bordered">
            ${GENERATORS.map(g => `<option value="${g.id}" ${g.id === this.S.settings.codeLang ? 'selected' : ''}>${g.label}</option>`).join('')}
          </select>
          <button class="btn btn-sm ml-auto gap-1.5" data-action="code-copy">${I('copy', 14)} Copy</button>
        </div>
        <pre id="rc-code-out" class="rc-res-code bg-base-200 rounded-lg p-4 overflow-auto max-h-[60vh] whitespace-pre"></pre>
        <p class="text-xs text-base-content/65 mt-2">${L('Code dùng giá trị biến của environment hiện tại (pre-request script không được chạy).', 'The code uses variable values from the active environment (pre-request scripts are not run).')}</p>`,
    });
    this.renderCode();
  },

  renderCode() {
    const gen = GENERATORS.find(g => g.id === this.S.settings.codeLang) || GENERATORS[0];
    const built = this.safeBuild();
    const out = this.q('#rc-code-out');
    if (out) out.textContent = built ? gen.gen(built) : L('// Không thể tạo code cho request này', '// Cannot generate code for this request');
  },

  openImportModal() {
    this.modalKind = 'import';
    this.openModal({
      title: 'Import',
      wide: true,
      body: `
        <p class="text-sm text-base-content/80 mb-3">${L('Dán lệnh <b>cURL</b> (Chrome DevTools → Network → Copy as cURL), hoặc JSON <b>Postman Collection v2.x</b> / <b>Postman Environment</b>.', 'Paste a <b>cURL</b> command (Chrome DevTools → Network → Copy as cURL), or a <b>Postman Collection v2.x</b> / <b>Postman Environment</b> JSON.')}</p>
        <textarea id="rc-import-text" class="rc-code" rows="12" spellcheck="false" placeholder="curl 'https://api.example.com/users' -H 'Authorization: Bearer ...'"></textarea>
        <label class="btn btn-sm btn-ghost gap-1.5 mt-3">${I('upload', 14)} ${L('Chọn file JSON', 'Choose JSON file')}<input id="rc-import-file" type="file" accept=".json,application/json" class="hidden"></label>`,
      footer: `<button class="btn btn-sm btn-ghost" data-action="modal-close">${L('Hủy', 'Cancel')}</button><button class="btn btn-sm btn-primary" data-action="import-confirm">Import</button>`,
    });
    setTimeout(() => this.q('#rc-import-text')?.focus(), 30);
  },

  importText(text) {
    const s = (text || '').trim();
    if (!s) throw new Error(L('Nội dung trống', 'Nothing to import'));
    if (looksLikeCurl(s)) {
      this.openInTab(parseCurl(s));
      showToast(L('Đã import cURL vào tab mới', 'cURL imported into a new tab'), 'success');
      return;
    }
    let data;
    try { data = JSON.parse(s); } catch { throw new Error(L('Không phải lệnh cURL hoặc JSON hợp lệ', 'Not a valid cURL command or JSON')); }
    const out = importPostmanJson(data);
    if (out.kind === 'collection') {
      this.S.collections.push(out.collection);
      this.S.settings.sidebarTab = 'collections';
      if (!this.S.settings.sidebarOpen) this.toggleSidebar(true);
      this.renderSidebar();
      showToast(L(`Đã import "${out.collection.name}" (${out.collection.requests.length} request)`, `Imported "${out.collection.name}" (${out.collection.requests.length} requests)`), 'success');
    } else {
      this.S.environments.push(out.environment);
      this.envSel = out.environment.id;
      this.renderEnvBar();
      if (this.modalKind === 'env') this.renderEnvModal();
      showToast(L(`Đã import environment "${out.environment.name}"`, `Imported environment "${out.environment.name}"`), 'success');
    }
    this.persist();
  },

  // ==========================================================================
  // Events
  // ==========================================================================
  bindEvents() {
    const sig = { signal: this._ac.signal };
    const c = this.container;
    c.addEventListener('click', (e) => this.onClick(e), sig);
    c.addEventListener('auxclick', (e) => {
      const tabEl = e.button === 1 && e.target.closest('.rc-tab');
      if (tabEl) { e.preventDefault(); this.closeTab(tabEl.dataset.tab); }
    }, sig);
    c.addEventListener('input', (e) => this.onInput(e), sig);
    c.addEventListener('change', (e) => this.onInput(e), sig);
    c.addEventListener('keydown', (e) => this.onLocalKey(e), sig);
    c.addEventListener('paste', (e) => this.onPaste(e), sig);
    c.addEventListener('pointerdown', (e) => { if (e.target.id === 'rc-resizer') this.startResize(e); }, sig);
    // <dialog> "close" does not bubble -> listen in capture phase
    c.addEventListener('close', (e) => { if (e.target.id === 'rc-modal') this.onModalClosed(); }, { ...sig, capture: true });
    window.addEventListener('keydown', (e) => this.onGlobalKey(e), sig);
    window.addEventListener('beforeunload', () => this.flushSave(), sig);
  },

  onGlobalKey(e) {
    if (!this.mounted) return;
    const mod = e.ctrlKey || e.metaKey;
    if (!mod) return;
    const modalOpen = this.q('#rc-modal')?.open;
    if (e.key === 'Enter' && !modalOpen) {
      e.preventDefault();
      this.send();
    } else if ((e.key === 's' || e.key === 'S') && !e.shiftKey) {
      e.preventDefault();
      if (!modalOpen) this.save();
    }
  },

  onLocalKey(e) {
    const el = e.target;
    if (e.key === 'Tab' && !e.shiftKey && el.matches('textarea.rc-code')) {
      e.preventDefault();
      el.setRangeText('  ', el.selectionStart, el.selectionEnd, 'end');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    } else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      if (el.id === 'rc-url') { e.preventDefault(); this.send(); }
      else if (el.id === 'rc-ask-input') { e.preventDefault(); this.askOk(); }
      else if (el.id === 'rc-save-name' || el.id === 'rc-save-newcol') { e.preventDefault(); this.saveConfirm(); }
    }
  },

  onPaste(e) {
    if (e.target.id !== 'rc-url') return;
    const text = e.clipboardData?.getData('text') || '';
    if (!looksLikeCurl(text)) return;
    e.preventDefault();
    try {
      const parsed = parseCurl(text);
      const t = this.tab;
      if (t.savedRef) parsed.name = t.req.name;
      t.req = parsed;
      t.dirty = true;
      this.renderTabs();
      this.renderEditor();
      showToast(L('Đã chuyển lệnh cURL thành request', 'cURL command converted to a request'), 'success');
    } catch (err) {
      showToast(`${L('cURL không hợp lệ', 'Invalid cURL')}: ${err.message}`, 'error');
    }
  },

  onInput(e) {
    const el = e.target;
    const isChangeType = el.tagName === 'SELECT' || el.type === 'checkbox' || el.type === 'radio' || el.type === 'file';
    if (isChangeType !== (e.type === 'change')) return;

    if (el.dataset.bind) return this.handleBind(el);
    if (el.dataset.kv) return this.handleKv(el);
    if (el.dataset.bulk) return this.handleBulk(el);

    switch (el.id) {
      case 'rc-side-filter':
        this.sideFilter = el.value;
        this.renderSideList();
        break;
      case 'rc-env-select':
        this.S.activeEnvId = el.value || null;
        this.updateUrlPreview();
        if (this.tab.reqTab === 'headers') this.renderReqBody();
        this.persist();
        break;
      case 'rc-save-col':
        this.q('#rc-save-newcol')?.classList.toggle('hidden', el.value !== '__new');
        break;
      case 'rc-code-lang':
        this.S.settings.codeLang = el.value;
        this.renderCode();
        this.persist();
        break;
      case 'rc-import-file':
      case 'rc-env-import': {
        const file = el.files?.[0];
        if (!file) break;
        file.text().then(txt => {
          try {
            this.importText(txt);
            if (el.id === 'rc-import-file') this.closeModal();
          } catch (err) {
            showToast(err.message, 'error');
          }
        });
        el.value = '';
        break;
      }
      default:
        break;
    }
  },

  bindRoot(root) {
    if (root === 'req') return this.req;
    if (root === 'settings') return this.S.settings;
    if (root.startsWith('col:')) return this.col(root.slice(4));
    if (root.startsWith('env:')) return this.env(root.slice(4));
    return null;
  },

  handleBind(el) {
    const [root, ...path] = el.dataset.bind.split('.');
    const target = this.bindRoot(root);
    if (!target) return;
    let v;
    if (el.type === 'checkbox') v = el.checked;
    else if (el.type === 'file') v = el.files?.[0] || null;
    else if (el.type === 'number') v = Math.max(0, parseInt(el.value, 10) || 0);
    else v = el.value;
    setPath(target, path, v);
    const p = path.join('.');

    if (root === 'req') {
      this.afterReqChange(p, el, v);
    } else if (root.startsWith('col:')) {
      if (p === 'auth.type') {
        const box = this.q('#rc-col-auth');
        if (box) box.innerHTML = this.authEditor(root, target.auth);
      }
      if (p === 'name') this.renderSideList();
    } else if (root.startsWith('env:')) {
      if (p === 'name') {
        const span = this.q(`[data-action="env-select"][data-env="${CSS.escape(target.id)}"] span`);
        if (span) span.textContent = v;
        this.renderEnvBar();
      }
      this.updateUrlPreview();
    } else if (root === 'settings') {
      this.updateUrlPreview();
    }
    this.persist();
  },

  afterReqChange(p, el, v) {
    switch (p) {
      case 'url':
        this.syncUrlToParams();
        this.updateUrlPreview();
        this.renderReqTabs();
        break;
      case 'method':
        el.className = el.className.replace(/rc-m-[A-Z]+/, `rc-m-${v}`);
        this.renderTabs();
        if (this.tab.reqTab === 'body') this.renderReqBody();
        break;
      case 'name':
        this.renderTabs();
        break;
      case 'auth.type':
      case 'body.mode':
      case 'body.rawLang':
      case 'body.binary':
        this.renderReqBody();
        this.renderReqTabs();
        this.updateUrlPreview();
        break;
      case 'body.raw':
        this.updateJsonStatus();
        break;
      case 'preScript':
      case 'tests':
        this.renderReqTabs();
        break;
      default:
        if (p.startsWith('auth.')) this.updateUrlPreview();
    }
    this.markDirty();
  },

  handleKv(el) {
    const name = el.dataset.kv;
    const list = this.kvList(name);
    if (!list) return;
    const i = Number(el.dataset.i);
    const row = list[i];
    if (!row) return;
    const f = el.dataset.f;
    const opts = this.kvOpts[name] || {};

    if (f === 'enabled') {
      row.enabled = el.checked;
      el.closest('tr')?.classList.toggle('rc-disabled', !row.enabled);
    } else if (f === 'type') {
      row.type = el.value;
      row.value = '';
      row.file = null;
    } else if (f === 'file') {
      row.file = el.files?.[0] || null;
      row.value = row.file?.name || '';
    } else {
      row[f] = el.value;
    }

    const needsTrailing = !opts.fixedKeys && i === list.length - 1 && (row.key || row.value || row.file);
    if (needsTrailing) list.push(M.kv('', '', true, opts.file ? { type: 'text' } : {}));

    if (f === 'type' || f === 'file') {
      this.rerenderKv(name);
    } else if (needsTrailing) {
      const tr = el.closest('tr');
      tr.querySelector('input[type=checkbox]')?.classList.remove('invisible');
      const act = tr.querySelector('.rc-kv-act');
      if (act) act.innerHTML = this.kvDelBtn(name, i);
      el.closest('tbody')?.insertAdjacentHTML('beforeend', this.kvRow(name, list[list.length - 1], list.length - 1, opts, true));
    }
    this.afterKvChange(name);
  },

  handleBulk(el) {
    const name = el.dataset.bulk;
    const list = this.kvList(name);
    if (!list) return;
    const rows = el.value.split('\n').filter(l => l.trim()).map(line => {
      let l = line;
      let enabled = true;
      if (l.trimStart().startsWith('//')) { enabled = false; l = l.trimStart().slice(2); }
      const idx = l.indexOf(':');
      return M.kv(idx < 0 ? l.trim() : l.slice(0, idx).trim(), idx < 0 ? '' : l.slice(idx + 1).trim(), enabled);
    });
    list.splice(0, list.length, ...M.ensureTrailing(rows));
    this.afterKvChange(name);
  },

  afterKvChange(name) {
    if (name === 'params') this.syncParamsToUrl();
    if (REQ_LISTS.has(name)) {
      this.markDirty();
      this.renderReqTabs();
    }
    this.updateUrlPreview();
    this.persist();
  },

  startResize(e) {
    const split = this.q('#rc-split');
    const pane = this.q('#rc-req-pane');
    const bar = e.target;
    const horiz = getComputedStyle(split).flexDirection === 'row';
    const rect = split.getBoundingClientRect();
    bar.setPointerCapture(e.pointerId);
    bar.classList.add('dragging');
    document.body.style.userSelect = 'none';
    const move = (ev) => {
      const raw = horiz ? (ev.clientX - rect.left) / rect.width : (ev.clientY - rect.top) / rect.height;
      const pct = Math.round(Math.min(80, Math.max(20, raw * 100)));
      pane.style.flex = `0 0 ${pct}%`;
      this.S.settings.split = pct;
    };
    const up = () => {
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('pointerup', up);
      bar.classList.remove('dragging');
      document.body.style.userSelect = '';
      this.persist();
    };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', up);
  },

  // ---------------------------------------------------------------------------
  // Click actions
  // ---------------------------------------------------------------------------
  async onClick(e) {
    const el = e.target.closest('[data-action]');
    if (!el || !this.container.contains(el)) return;
    const a = el.dataset.action;
    const d = el.dataset;
    if (a === 'noop') return;
    if (el.closest('.dropdown-content')) document.activeElement?.blur?.();
    const t = this.tab;

    switch (a) {
      // --- layout / sidebar ---
      case 'toggle-sidebar': this.toggleSidebar(); break;
      case 'side-tab':
        this.S.settings.sidebarTab = d.v;
        this.renderSidebar();
        this.persist();
        break;
      case 'toggle-layout':
        this.S.settings.layout = this.S.settings.layout === 'h' ? 'v' : 'h';
        this.renderEditor();
        this.persist();
        break;
      case 'set-layout':
        this.S.settings.layout = d.v;
        this.persist();
        this.openSettingsModal();
        break;

      // --- collections ---
      case 'col-new': {
        const name = await this.askText(L('Tạo collection', 'New collection'), L('Tên collection', 'Collection name'), 'New Collection');
        if (!name) break;
        this.S.collections.push(M.newCollection(name));
        this.renderSideList();
        this.persist();
        break;
      }
      case 'col-toggle': {
        const c = this.col(d.col);
        if (c) { c.open = !c.open; this.renderSideList(); this.persist(); }
        break;
      }
      case 'col-add-req': {
        const c = this.col(d.col);
        if (!c) break;
        const r = M.newRequest({ name: 'New Request', auth: M.newAuth('inherit') });
        c.requests.push(r);
        c.open = true;
        this.openInTab(M.cloneRequest(r), { colId: c.id, reqId: r.id });
        this.persist();
        setTimeout(() => this.q('#rc-url')?.focus(), 30);
        break;
      }
      case 'col-settings': this.openColModal(d.col); break;
      case 'col-export': {
        const c = this.col(d.col);
        if (c) download(`${safeName(c.name)}.postman_collection.json`, JSON.stringify(exportCollection(c), null, 2));
        break;
      }
      case 'col-delete': {
        const c = this.col(d.col);
        if (!c || !confirm(L(`Xóa collection "${c.name}" và ${c.requests.length} request bên trong?`, `Delete collection "${c.name}" and its ${c.requests.length} requests?`))) break;
        this.S.collections = this.S.collections.filter(x => x !== c);
        this.S.tabs.forEach(tb => { if (tb.savedRef?.colId === c.id) { tb.savedRef = null; tb.dirty = true; } });
        this.renderSideList();
        this.renderTabs();
        this.renderEditor();
        this.persist();
        break;
      }
      case 'open-saved': this.openSaved(d.col, d.req); break;
      case 'req-dup': {
        const c = this.col(d.col);
        const idx = c ? c.requests.findIndex(r => r.id === d.req) : -1;
        if (idx < 0) break;
        const copy = M.cloneRequest(c.requests[idx]);
        copy.id = M.uid();
        copy.name += ' (copy)';
        c.requests.splice(idx + 1, 0, copy);
        this.renderSideList();
        this.persist();
        break;
      }
      case 'req-delete': {
        const c = this.col(d.col);
        const r = c?.requests.find(x => x.id === d.req);
        if (!r || !confirm(L(`Xóa request "${r.name}"?`, `Delete request "${r.name}"?`))) break;
        c.requests = c.requests.filter(x => x !== r);
        this.S.tabs.forEach(tb => { if (tb.savedRef?.reqId === r.id) { tb.savedRef = null; tb.dirty = true; } });
        this.renderSideList();
        this.renderTabs();
        this.persist();
        break;
      }

      // --- history ---
      case 'open-history': {
        const h = this.S.history.find(x => x.id === d.id);
        if (h) this.openInTab(M.normalizeRequest(JSON.parse(JSON.stringify(h.req))));
        break;
      }
      case 'history-del':
        this.S.history = this.S.history.filter(x => x.id !== d.id);
        this.renderSideList();
        this.persist();
        break;
      case 'history-clear':
        if (this.S.history.length && confirm(L('Xóa toàn bộ lịch sử request?', 'Clear the whole request history?'))) {
          this.S.history = [];
          this.renderSideList();
          this.persist();
        }
        break;

      // --- tabs ---
      case 'tab-activate': if (d.tab !== this.S.activeTabId) this.activateTab(d.tab); break;
      case 'tab-close': this.closeTab(d.tab); break;
      case 'tab-new': {
        const nt = M.newTab();
        this.S.tabs.push(nt);
        this.activateTab(nt.id);
        setTimeout(() => this.q('#rc-url')?.focus(), 30);
        break;
      }
      case 'tab-dup': {
        const copy = M.cloneRequest(t.req);
        copy.id = M.uid();
        copy.name += ' (copy)';
        const nt = M.newTab(copy);
        nt.dirty = true;
        this.S.tabs.push(nt);
        this.activateTab(nt.id);
        break;
      }

      // --- request ---
      case 'save': this.save(); break;
      case 'save-as': this.openSaveModal(); break;
      case 'save-confirm': this.saveConfirm(); break;
      case 'send': this.send(); break;
      case 'cancel': t.abort?.abort(); break;
      case 'code': this.openCodeModal(); break;
      case 'code-copy': {
        const txt = this.q('#rc-code-out')?.textContent || '';
        navigator.clipboard.writeText(txt).then(() => showToast(L('Đã copy code', 'Code copied'), 'success', 1500));
        break;
      }
      case 'req-tab':
        t.reqTab = d.v;
        this.renderReqPane();
        break;
      case 'bulk-toggle':
        this.bulk[d.kv] = !this.bulk[d.kv];
        this.renderReqBody();
        break;
      case 'kv-del': {
        const list = this.kvList(d.kv);
        if (!list) break;
        list.splice(Number(d.i), 1);
        M.ensureTrailing(list, (this.kvOpts[d.kv] || {}).file ? { type: 'text' } : {});
        this.rerenderKv(d.kv);
        this.afterKvChange(d.kv);
        break;
      }
      case 'beautify': {
        const b = t.req.body;
        try {
          b.raw = JSON.stringify(JSON.parse(b.raw), null, 2);
          const ta = this.q('#rc-body-raw');
          if (ta) ta.value = b.raw;
          this.updateJsonStatus();
          this.markDirty();
          this.persist();
        } catch (err) {
          showToast(/\{\{/.test(b.raw) ? L('Không format được: JSON chứa {{biến}} không nằm trong dấu ngoặc kép', 'Cannot format: the JSON contains unquoted {{variables}}') : `${L('JSON không hợp lệ', 'Invalid JSON')}: ${err.message}`, 'warning');
        }
        break;
      }
      case 'snippet': {
        const ta = this.q('#rc-script');
        const snip = SNIPPETS[d.kind]?.[Number(d.i)];
        if (!ta || !snip) break;
        const pos = ta.selectionStart ?? ta.value.length;
        const prefix = pos > 0 && ta.value[pos - 1] !== '\n' ? '\n' : '';
        ta.focus();
        ta.setRangeText(`${prefix}${snip.code}\n`, pos, ta.selectionEnd ?? pos, 'end');
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        break;
      }
      case 'toggle-secret': {
        const inp = el.parentElement.querySelector('input');
        if (inp) { inp.type = inp.type === 'password' ? 'text' : 'password'; el.textContent = inp.type === 'password' ? L('Hiện', 'Show') : L('Ẩn', 'Hide'); }
        break;
      }

      // --- response ---
      case 'res-tab': t.resTab = d.v; this.renderResponse(); break;
      case 'res-view': t.resView = d.v; this.renderResBody(); break;
      case 'res-wrap':
        this.S.settings.wrap = !this.S.settings.wrap;
        this.renderResBody();
        this.persist();
        break;
      case 'res-copy': {
        const res = t.response;
        if (!res || res.error || res.text == null) break;
        let txt = res.text;
        if (t.resView !== 'raw') { try { txt = JSON.stringify(JSON.parse(txt), null, 2); } catch { /* keep raw */ } }
        navigator.clipboard.writeText(txt).then(() => showToast(L('Đã copy response', 'Response copied'), 'success', 1500));
        break;
      }
      case 'res-download': {
        const res = t.response;
        if (!res || res.error) break;
        const ct = (res.contentType || '').toLowerCase();
        const ext = /json/.test(ct) ? 'json' : /html/.test(ct) ? 'html' : /xml/.test(ct) ? 'xml' : res.blob ? (ct.split('/')[1]?.split(';')[0] || 'bin') : 'txt';
        download(`response.${ext}`, res.blob || new Blob([res.text || ''], { type: ct || 'text/plain' }));
        break;
      }

      // --- modals ---
      case 'modal-close': this.closeModal(); break;
      case 'ask-ok': this.askOk(); break;
      case 'import': this.openImportModal(); break;
      case 'import-confirm':
        try {
          this.importText(this.q('#rc-import-text')?.value);
          this.closeModal();
        } catch (err) {
          showToast(err.message, 'error');
        }
        break;
      case 'settings': this.openSettingsModal(); break;
      case 'reset-all':
        if (!confirm(L('Xóa toàn bộ tab, collections, environments và lịch sử của REST Client?', 'Delete all REST Client tabs, collections, environments and history?'))) break;
        this.S = M.defaultState();
        this.flushSave();
        this.modalKind = null;
        this.closeModal();
        this.renderShell();
        showToast(L('Đã khôi phục dữ liệu mặc định', 'Defaults restored'), 'info');
        break;

      // --- environments ---
      case 'env-manage': this.openEnvModal(); break;
      case 'env-select': this.envSel = d.env; this.renderEnvModal(); break;
      case 'env-new': {
        const env = M.newEnvironment('New Environment');
        this.S.environments.push(env);
        this.envSel = env.id;
        this.renderEnvModal();
        this.renderEnvBar();
        this.persist();
        setTimeout(() => this.q(`[data-bind="env:${env.id}.name"]`)?.select(), 30);
        break;
      }
      case 'env-activate':
        this.S.activeEnvId = d.env || null;
        this.renderEnvModal();
        this.renderEnvBar();
        this.updateUrlPreview();
        this.persist();
        break;
      case 'env-dup': {
        const src = this.env(d.env);
        if (!src) break;
        const env = { ...JSON.parse(JSON.stringify(src)), id: M.uid(), name: `${src.name} (copy)` };
        this.S.environments.push(env);
        this.envSel = env.id;
        this.renderEnvModal();
        this.renderEnvBar();
        this.persist();
        break;
      }
      case 'env-export': {
        const env = this.env(d.env);
        if (env) download(`${safeName(env.name)}.postman_environment.json`, JSON.stringify(exportEnvironment(env), null, 2));
        break;
      }
      case 'env-delete': {
        const env = this.env(d.env);
        if (!env || !confirm(L(`Xóa environment "${env.name}"?`, `Delete environment "${env.name}"?`))) break;
        this.S.environments = this.S.environments.filter(x => x !== env);
        if (this.S.activeEnvId === env.id) this.S.activeEnvId = null;
        this.envSel = 'globals';
        this.renderEnvModal();
        this.renderEnvBar();
        this.persist();
        break;
      }
      default:
        break;
    }
  },
};
