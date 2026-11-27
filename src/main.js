import './style.css';
import { ToolRegistry } from './core/registry.js';
import { Icons } from './core/icons.js';
import { showToast, escapeHtml } from './core/toast.js';
import { L, getLang, setLang } from './core/i18n.js';

class DevPulseApp {
  constructor() {
    this.appEl = document.getElementById('app');
    this.currentTool = null;
    this.theme = localStorage.getItem('devpulse_theme') || 'dark';

    this.init();
  }

  init() {
    this.applyTheme(this.theme);
    this.renderLayout();
    this.bindLayoutEvents();
    this.bindWindowEvents();

    const initialToolId = window.location.hash.replace('#', '') || 'json-formatter';
    this.switchTool(initialToolId);
  }

  applyTheme(theme) {
    this.theme = theme;
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('devpulse_theme', theme);

    const themeToggle = document.getElementById('theme-toggle-checkbox');
    if (themeToggle) {
      themeToggle.checked = theme === 'dark' || theme === 'dim' || theme === 'dracula';
    }
  }

  renderLayout() {
    this.appEl.innerHTML = `
      <div class="drawer lg:drawer-open h-screen w-screen overflow-hidden bg-base-300">
        <!-- Drawer Toggle input for responsive mobile sidebar -->
        <input id="app-drawer-toggle" type="checkbox" class="drawer-toggle" />

        <!-- Drawer Content (Main Page) -->
        <div class="drawer-content flex flex-col h-screen overflow-hidden">
          
          <!-- Top Navbar -->
          <header class="navbar bg-base-100 border-b border-base-content/10 px-3 md:px-5 gap-2 shrink-0 z-30 min-h-[56px] h-14">
            <!-- Mobile Drawer Hamburger Toggle -->
            <div class="flex-none lg:hidden">
              <label for="app-drawer-toggle" aria-label="open sidebar" class="btn btn-square btn-ghost btn-sm">
                ${Icons.sidebar}
              </label>
            </div>

            <!-- Logo (Visible on mobile navbar, on desktop it's in sidebar) -->
            <div class="flex-1 lg:flex-none flex items-center gap-2">
              <a href="#json-formatter" class="flex items-center gap-2 font-bold text-base md:text-lg tracking-tight">
                <span class="w-7 h-7 rounded-lg bg-gradient-to-tr from-sky-400 to-indigo-600 flex items-center justify-center text-white shadow-sm shadow-sky-500/20">
                  ${Icons.logo}
                </span>
                <span class="bg-gradient-to-r from-sky-400 to-indigo-400 bg-clip-text text-transparent">DevPulse</span>
                <span class="badge badge-sm badge-outline text-[12px] font-mono uppercase tracking-wider hidden sm:inline-flex">Toolbox</span>
              </a>
            </div>

            <!-- Global Search Command Palette Button (Responsive: icon on mobile, full bar on desktop) -->
            <div class="flex-1 max-w-md mx-2 md:mx-6 hidden sm:block">
              <button id="btn-open-palette" class="btn btn-sm btn-outline border-base-content/20 hover:border-primary hover:bg-base-200 w-full justify-between font-normal text-xs text-base-content/80">
                <span class="flex items-center gap-2 truncate">
                  ${Icons.search}
                  <span class="truncate">${L('Tìm kiếm công cụ...', 'Search tools...')}</span>
                </span>
                <kbd class="kbd kbd-xs bg-base-300 border-base-content/20 font-mono">Ctrl K</kbd>
              </button>
            </div>

            <!-- Mobile Search Icon Button -->
            <button id="btn-open-palette-mobile" class="btn btn-ghost btn-circle btn-sm sm:hidden ml-auto" title="${L('Tìm kiếm', 'Search')}">
              ${Icons.search}
            </button>

            <!-- Navbar Actions -->
            <div class="flex-none flex items-center gap-1 sm:gap-2">
              <!-- Language switch -->
              <div class="join border border-base-content/20 rounded-lg" role="group" aria-label="Language">
                <button data-set-lang="vi" class="btn btn-xs join-item border-0 font-semibold ${getLang() === 'vi' ? 'btn-primary' : 'btn-ghost'}" title="Tiếng Việt">VI</button>
                <button data-set-lang="en" class="btn btn-xs join-item border-0 font-semibold ${getLang() === 'en' ? 'btn-primary' : 'btn-ghost'}" title="English">EN</button>
              </div>

              <!-- Theme Controller Dropdown -->
              <div class="dropdown dropdown-end">
                <div tabindex="0" role="button" class="btn btn-ghost btn-sm btn-circle" title="${L('Chọn giao diện', 'Choose theme')}">
                  <span class="hidden dark:inline">${Icons.moon}</span>
                  <span class="inline dark:hidden">${Icons.sun}</span>
                </div>
                <ul tabindex="0" class="dropdown-content z-50 menu p-2 shadow-2xl bg-base-100 rounded-box w-40 text-xs border border-base-content/10 mt-2">
                  <li class="menu-title text-[12px] uppercase font-bold text-base-content/65">${L('Giao diện', 'Theme')}</li>
                  <li><button data-set-theme="dark" class="flex justify-between items-center ${this.theme === 'dark' ? 'active' : ''}">Dark <span>🌙</span></button></li>
                  <li><button data-set-theme="dim" class="flex justify-between items-center ${this.theme === 'dim' ? 'active' : ''}">Dim <span>🌑</span></button></li>
                  <li><button data-set-theme="dracula" class="flex justify-between items-center ${this.theme === 'dracula' ? 'active' : ''}">Dracula <span>🧛</span></button></li>
                  <li><button data-set-theme="light" class="flex justify-between items-center ${this.theme === 'light' ? 'active' : ''}">Light <span>☀️</span></button></li>
                </ul>
              </div>

              <!-- Github link -->
              <a href="https://github.com/nothingistoo-late/DevTool" target="_blank" rel="noreferrer" class="btn btn-ghost btn-sm btn-circle" title="${L('Mã nguồn', 'Source code')}">
                ${Icons.code}
              </a>
            </div>
          </header>

          <!-- Main Tool Workspace Container -->
          <main class="flex-1 flex flex-col min-h-0 overflow-hidden bg-base-200">
            <!-- Tool Header Info Bar -->
            <div class="bg-base-100 border-b border-base-content/10 px-4 md:px-6 py-3 flex items-center justify-between gap-4 shrink-0">
              <div class="flex items-center gap-3 min-w-0">
                <div id="current-tool-icon" class="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  ${Icons.json}
                </div>
                <div class="min-w-0">
                  <div class="flex items-center gap-2 flex-wrap">
                    <h1 id="current-tool-title" class="font-bold text-sm md:text-base text-base-content truncate">${L('Đang tải...', 'Loading...')}</h1>
                    <span id="current-tool-badge" class="badge badge-sm badge-primary text-[12px] font-semibold">Tool</span>
                  </div>
                  <p id="current-tool-desc" class="text-xs text-base-content/75 truncate mt-0.5 max-w-xl"></p>
                </div>
              </div>
            </div>

            <!-- Active Tool Content Mount -->
            <div id="tool-container" class="flex-1 flex flex-col min-h-0 p-3 md:p-5 overflow-hidden">
              <!-- Tool views render here -->
            </div>
          </main>
        </div>

        <!-- Drawer Sidebar -->
        <div class="drawer-side z-40">
          <label for="app-drawer-toggle" aria-label="close sidebar" class="drawer-overlay"></label>
          <aside class="w-72 bg-base-100 h-full flex flex-col border-r border-base-content/10 shadow-lg lg:shadow-none">
            <!-- Sidebar Header Brand -->
            <div class="p-4 border-b border-base-content/10 hidden lg:flex items-center gap-2">
              <span class="w-7 h-7 rounded-lg bg-gradient-to-tr from-sky-400 to-indigo-600 flex items-center justify-center text-white shadow-sm shadow-sky-500/20">
                ${Icons.logo}
              </span>
              <span class="font-bold text-base tracking-tight bg-gradient-to-r from-sky-400 to-indigo-400 bg-clip-text text-transparent">DevPulse</span>
              <span class="badge badge-xs badge-primary font-mono text-[11px] ml-auto">v1.0</span>
            </div>

            <!-- Sidebar Search Input -->
            <div class="p-3 border-b border-base-content/5">
              <div class="relative">
                <span class="absolute inset-y-0 left-0 flex items-center pl-3 pointer-events-none text-base-content/55">
                  ${Icons.search}
                </span>
                <input id="sidebar-filter-input" type="text" placeholder="${L('Lọc danh sách tool...', 'Filter tools...')}" class="input input-sm input-bordered w-full pl-9 text-xs focus:input-primary bg-base-200/50" />
              </div>
            </div>

            <!-- Sidebar Tools List -->
            <div id="sidebar-tools-container" class="flex-1 overflow-y-auto p-2 space-y-4">
              <!-- Injected dynamically -->
            </div>

            <!-- Sidebar Footer -->
            <div class="p-3 border-t border-base-content/10 bg-base-200/30 flex items-center justify-between text-xs text-base-content/65">
              <span>${L('Đa công cụ cho Dev', 'Multi-tools for devs')}</span>
              <span class="flex items-center gap-1 font-mono text-emerald-500 font-semibold">
                <span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                ${L('Hoạt động', 'Active')}
              </span>
            </div>
          </aside>
        </div>
      </div>

      <!-- Command Palette Modal (DaisyUI Modal) -->
      <dialog id="palette-modal" class="modal items-start pt-16 sm:pt-24 backdrop-blur-sm">
        <div class="modal-box w-11/12 max-w-xl p-0 bg-base-100 border border-base-content/15 shadow-2xl rounded-2xl mx-auto">
          <div class="p-3 border-b border-base-content/10 flex items-center gap-2">
            <span class="text-base-content/65 pl-2">${Icons.search}</span>
            <input id="palette-input" type="text" placeholder="${L('Tìm kiếm công cụ (vd: json, diff, base64...)', 'Search tools (e.g. json, diff, base64...)')}" class="input input-ghost w-full focus:outline-none focus:bg-transparent text-sm placeholder:text-base-content/55" autocomplete="off" />
            <kbd class="kbd kbd-sm bg-base-200 font-mono text-[12px]">ESC</kbd>
          </div>
          <div id="palette-results" class="max-h-80 overflow-y-auto p-2 space-y-1"></div>
          <div class="p-2.5 bg-base-200/60 border-t border-base-content/10 flex items-center justify-between text-xs text-base-content/65">
            <span>${L('Dùng phím ↑ ↓ để chọn, Enter để mở', 'Use ↑ ↓ to navigate, Enter to open')}</span>
            <span>${L('ESC để đóng', 'ESC to close')}</span>
          </div>
        </div>
        <form method="dialog" class="modal-backdrop">
          <button>close</button>
        </form>
      </dialog>
    `;

    this.renderSidebarTools();
  }

  renderSidebarTools(filterQuery = '') {
    const container = document.getElementById('sidebar-tools-container');
    if (!container) return;

    const filteredTools = ToolRegistry.search(filterQuery);
    if (filteredTools.length === 0) {
      container.innerHTML = `
        <div class="p-6 text-center text-xs text-base-content/65">
          ${L('Không tìm thấy công cụ nào phù hợp với', 'No tools match')} "${escapeHtml(filterQuery)}"
        </div>
      `;
      return;
    }

    const categoriesMap = new Map();
    for (const tool of filteredTools) {
      const cat = tool.category || 'General';
      if (!categoriesMap.has(cat)) {
        categoriesMap.set(cat, []);
      }
      categoriesMap.get(cat).push(tool);
    }

    let html = '';
    for (const [categoryName, tools] of categoriesMap.entries()) {
      html += `
        <div>
          <div class="text-[12px] font-bold uppercase tracking-wider text-base-content/55 px-3 py-1">
            ${escapeHtml(categoryName)}
          </div>
          <ul class="menu menu-sm p-0 space-y-0.5">
      `;
      for (const tool of tools) {
        const isActive = this.currentTool && this.currentTool.id === tool.id;
        html += `
          <li>
            <a class="tool-item-link flex items-center gap-2.5 py-2 px-3 rounded-lg text-xs ${isActive ? 'active font-medium bg-primary text-primary-content shadow-sm' : 'hover:bg-base-200'}" data-tool-id="${tool.id}" href="#${tool.id}">
              <span class="w-5 h-5 flex items-center justify-center shrink-0">${tool.icon}</span>
              <span class="truncate flex-1">${escapeHtml(tool.shortTitle || tool.title)}</span>
              ${tool.badge ? `<span class="badge badge-xs ${isActive ? 'badge-neutral text-primary-content' : 'badge-ghost text-[11px]'}">${escapeHtml(tool.badge)}</span>` : ''}
            </a>
          </li>
        `;
      }
      html += `
          </ul>
        </div>
      `;
    }

    container.innerHTML = html;

    // Click events
    container.querySelectorAll('.tool-item-link').forEach(item => {
      item.addEventListener('click', (e) => {
        e.preventDefault();
        const toolId = item.dataset.toolId;
        this.switchTool(toolId);

        // Close mobile drawer if open
        const drawerToggle = document.getElementById('app-drawer-toggle');
        if (drawerToggle && window.innerWidth < 1024) {
          drawerToggle.checked = false;
        }
      });
    });
  }

  switchTool(toolId) {
    const targetTool = ToolRegistry.getById(toolId) || ToolRegistry.getAll()[0];
    if (!targetTool) return;

    if (this.currentTool && this.currentTool.destroy) {
      try {
        this.currentTool.destroy();
      } catch (e) {
        console.error('Error destroying tool:', e);
      }
    }

    this.currentTool = targetTool;
    window.location.hash = targetTool.id;

    // Update Header
    document.getElementById('current-tool-title').textContent = targetTool.title;
    document.getElementById('current-tool-desc').textContent = targetTool.description;
    document.getElementById('current-tool-icon').innerHTML = targetTool.icon;
    const badgeEl = document.getElementById('current-tool-badge');
    badgeEl.textContent = targetTool.badge || targetTool.category;

    // Update Active in Sidebar
    document.querySelectorAll('.tool-item-link').forEach(item => {
      const match = item.dataset.toolId === targetTool.id;
      if (match) {
        item.className = 'tool-item-link flex items-center gap-2.5 py-2 px-3 rounded-lg text-xs active font-medium bg-primary text-primary-content shadow-sm';
      } else {
        item.className = 'tool-item-link flex items-center gap-2.5 py-2 px-3 rounded-lg text-xs hover:bg-base-200 text-base-content/80';
      }
    });

    // Mount Tool
    const toolContainer = document.getElementById('tool-container');
    toolContainer.innerHTML = '';
    targetTool.init(toolContainer);
  }

  /** Re-render the whole shell in the new language and re-mount the active tool (its state is kept). */
  rerenderForLanguage() {
    const toolId = this.currentTool?.id;
    if (this.currentTool?.destroy) {
      try { this.currentTool.destroy(); } catch (e) { console.error('Error destroying tool:', e); }
    }
    this.currentTool = null;
    this.renderLayout();
    this.bindLayoutEvents();
    this.switchTool(toolId);
  }

  openPalette() {
    const modal = document.getElementById('palette-modal');
    const paletteInput = document.getElementById('palette-input');
    modal.showModal();
    paletteInput.value = '';
    this.paletteSelectedIndex = 0;
    this.renderPaletteResults('');
    setTimeout(() => paletteInput.focus(), 50);
  }

  bindWindowEvents() {
    // Hash change
    window.addEventListener('hashchange', () => {
      const hashToolId = window.location.hash.replace('#', '');
      if (hashToolId && (!this.currentTool || this.currentTool.id !== hashToolId)) {
        this.switchTool(hashToolId);
      }
    });

    // Keyboard Shortcuts (Ctrl + K)
    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {
        e.preventDefault();
        const modal = document.getElementById('palette-modal');
        if (modal.open) modal.close();
        else this.openPalette();
      }
    });

    window.addEventListener('devpulse:langchange', () => this.rerenderForLanguage());
  }

  bindLayoutEvents() {
    // Language switch
    document.querySelectorAll('[data-set-lang]').forEach(btn => {
      btn.addEventListener('click', () => setLang(btn.dataset.setLang));
    });

    // Theme buttons in dropdown
    document.querySelectorAll('[data-set-theme]').forEach(btn => {
      btn.addEventListener('click', () => {
        const theme = btn.dataset.setTheme;
        this.applyTheme(theme);
        showToast(L(`Đã chuyển sang theme ${theme}`, `Switched to ${theme} theme`), 'info', 1500);
      });
    });

    // Sidebar search filter
    const sidebarFilter = document.getElementById('sidebar-filter-input');
    if (sidebarFilter) {
      sidebarFilter.addEventListener('input', (e) => {
        this.renderSidebarTools(e.target.value);
      });
    }

    // Palette modal
    const modal = document.getElementById('palette-modal');
    const paletteInput = document.getElementById('palette-input');

    this.paletteSelectedIndex = 0;

    const openPalette = () => this.openPalette();

    const btnOpenPalette = document.getElementById('btn-open-palette');
    const btnOpenMobile = document.getElementById('btn-open-palette-mobile');
    if (btnOpenPalette) btnOpenPalette.addEventListener('click', openPalette);
    if (btnOpenMobile) btnOpenMobile.addEventListener('click', openPalette);

    if (paletteInput) {
      paletteInput.addEventListener('input', (e) => {
        this.paletteSelectedIndex = 0;
        this.renderPaletteResults(e.target.value);
      });

      paletteInput.addEventListener('keydown', (e) => {
        const items = document.querySelectorAll('#palette-results .palette-item');
        if (!items.length) return;

        if (e.key === 'ArrowDown') {
          e.preventDefault();
          this.paletteSelectedIndex = (this.paletteSelectedIndex + 1) % items.length;
          this.updatePaletteHighlight();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          this.paletteSelectedIndex = (this.paletteSelectedIndex - 1 + items.length) % items.length;
          this.updatePaletteHighlight();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          const selected = items[this.paletteSelectedIndex];
          if (selected) {
            const toolId = selected.dataset.toolId;
            this.switchTool(toolId);
            modal.close();
          }
        }
      });
    }

  }

  updatePaletteHighlight() {
    const items = document.querySelectorAll('#palette-results .palette-item');
    items.forEach((item, idx) => {
      if (idx === this.paletteSelectedIndex) {
        item.classList.add('bg-base-200');
        item.scrollIntoView({ block: 'nearest' });
      } else {
        item.classList.remove('bg-base-200');
      }
    });
  }

  renderPaletteResults(query) {
    const listEl = document.getElementById('palette-results');
    const tools = ToolRegistry.search(query);

    if (tools.length === 0) {
      listEl.innerHTML = `<div class="p-6 text-center text-xs text-base-content/55">${L('Không tìm thấy công cụ', 'No tools found')}</div>`;
      return;
    }

    if (this.paletteSelectedIndex >= tools.length) {
      this.paletteSelectedIndex = 0;
    }

    listEl.innerHTML = tools.map((tool, idx) => `
      <div class="palette-item p-2.5 rounded-lg flex items-center gap-3 cursor-pointer hover:bg-base-200 transition-colors ${idx === this.paletteSelectedIndex ? 'bg-base-200' : ''}" data-tool-id="${tool.id}" data-index="${idx}">
        <span class="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">${tool.icon}</span>
        <div class="flex-1 min-w-0">
          <div class="font-medium text-xs text-base-content truncate">${escapeHtml(tool.title)}</div>
          <div class="text-xs text-base-content/65 truncate">${escapeHtml(tool.description)}</div>
        </div>
        <span class="badge badge-sm badge-ghost text-[12px] shrink-0">${escapeHtml(tool.category)}</span>
      </div>
    `).join('');

    const modal = document.getElementById('palette-modal');
    listEl.querySelectorAll('.palette-item').forEach((item, idx) => {
      item.addEventListener('mouseenter', () => {
        this.paletteSelectedIndex = idx;
        this.updatePaletteHighlight();
      });
      item.addEventListener('click', () => {
        const toolId = item.dataset.toolId;
        this.switchTool(toolId);
        modal.close();
      });
    });
  }
}

// Boot application
new DevPulseApp();
