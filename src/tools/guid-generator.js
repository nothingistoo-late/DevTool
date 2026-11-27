import { Icons } from '../core/icons.js';
import { L, locale } from '../core/i18n.js';
import { showToast, escapeHtml } from '../core/toast.js';

export const GuidGeneratorTool = {
  id: 'guid-generator',
  get title() { return L('Tạo & kiểm tra GUID / UUID', 'GUID / UUID Generator & Inspector'); },
  get shortTitle() { return L('Tạo GUID', 'GUID Generator'); },
  get category() { return L('Trình tạo', 'Generators'); },
  icon: Icons.fingerprint,
  get badge() { return L('Mới', 'New'); },
  get description() { return L('Tạo hàng loạt UUID v4, v7 (theo thời gian) an toàn mật mã, hoặc phân tích và kiểm tra GUID có sẵn.', 'Generate bulk cryptographically secure UUID v4, v7 (time-ordered), or inspect and validate existing GUIDs.'); },
  tags: ['guid', 'uuid', 'v4', 'v7', 'generator', 'unique', 'identifier', 'rfc9562', 'random'],

  state: {
    version: 'v4', // 'v4' | 'v7' | 'v1' | 'nil'
    quantity: 5,
    uppercase: false,
    hyphens: true,
    brackets: 'none', // 'none' | 'braces' | 'parentheses'
    quotes: 'none', // 'none' | 'double' | 'single'
    wrapper: 'list', // 'list' | 'json' | 'csharp' | 'sql'
    generatedList: [],
    activeTab: 'generator', // 'generator' | 'inspector'
  },

  init(container) {
    this.container = container;
    this.render();
    this.bindEvents();
    this.generateGuids();
  },

  destroy() {},

  render() {
    this.container.innerHTML = `
      <div class="flex flex-col h-full gap-3 overflow-hidden">
        
        <!-- Header Toolbar: Mode Tabs & Actions -->
        <div class="bg-base-100 border border-base-content/10 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0 shadow-sm">
          <div class="tabs tabs-boxed bg-base-300/60 p-0.5 gap-0.5" id="guid-tabs">
            <button class="tab tab-xs sm:tab-sm tab-active font-medium" data-tab="generator">${Icons.fingerprint} ${L('Tạo GUID', 'Generator')}</button>
            <button class="tab tab-xs sm:tab-sm font-medium" data-tab="inspector">${Icons.search} ${L('Kiểm tra & Phân tích', 'Inspector & Validator')}</button>
          </div>

          <div class="flex items-center gap-1.5 ml-auto">
            <button class="btn btn-primary btn-xs sm:btn-sm gap-1.5 font-medium shadow-sm" id="btn-generate-main">
              ${Icons.refresh} <span>${L('Tạo mới', 'Generate')}</span>
            </button>
            <button class="btn btn-ghost btn-xs sm:btn-sm gap-1" id="btn-copy-all" title="${L('Sao chép toàn bộ danh sách', 'Copy the whole list')}">
              ${Icons.copy} <span class="hidden sm:inline text-xs">${L('Copy tất cả', 'Copy all')}</span>
            </button>
            <button class="btn btn-ghost btn-xs sm:btn-sm gap-1" id="btn-download-guids" title="${L('Tải về file .txt', 'Download as .txt')}">
              ${Icons.download} <span class="hidden sm:inline text-xs">${L('Tải .txt', 'Download .txt')}</span>
            </button>
          </div>
        </div>

        <!-- Tab 1: GUID Generator View -->
        <div id="view-generator" class="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1 min-h-0 overflow-hidden">
          
          <!-- Left Configuration Card -->
          <div class="lg:col-span-4 card bg-base-100 border border-base-content/10 shadow-sm overflow-y-auto p-4 flex flex-col gap-3.5 shrink-0">
            <div class="font-bold text-xs uppercase tracking-wider text-base-content/65 pb-1 border-b border-base-content/10">
              ${L('Cấu hình GUID / UUID', 'GUID / UUID settings')}
            </div>

            <!-- Version Selection -->
            <div>
              <label class="label p-0 pb-1.5 text-xs font-semibold text-base-content">${L('Phiên bản UUID', 'UUID version')}</label>
              <div class="grid grid-cols-2 gap-1.5" id="guid-version-group">
                <button class="btn btn-xs btn-active justify-start font-medium" data-ver="v4">
                  <span class="badge badge-xs badge-primary font-mono">v4</span> ${L('Ngẫu nhiên (chuẩn)', 'Random (standard)')}
                </button>
                <button class="btn btn-xs btn-ghost justify-start font-medium" data-ver="v7" title="${L('UUID v7 theo thời gian, tối ưu Primary Key DB', 'Time-ordered UUID v7, ideal for DB primary keys')}">
                  <span class="badge badge-xs badge-accent font-mono">v7</span> ${L('Theo thời gian', 'Time-ordered')}
                </button>
                <button class="btn btn-xs btn-ghost justify-start font-medium" data-ver="v1">
                  <span class="badge badge-xs badge-neutral font-mono">v1</span> Timestamp
                </button>
                <button class="btn btn-xs btn-ghost justify-start font-medium" data-ver="nil">
                  <span class="badge badge-xs badge-ghost font-mono">nil</span> ${L('Rỗng / Nil', 'Empty / Nil')}
                </button>
              </div>
            </div>

            <!-- Quantity -->
            <div>
              <label class="label p-0 pb-1.5 flex justify-between text-xs font-semibold text-base-content">
                <span>${L('Số lượng', 'Quantity')}</span>
                <span id="quantity-label" class="badge badge-sm badge-ghost font-mono text-xs">5</span>
              </label>
              <div class="join w-full" id="guid-qty-group">
                <button class="join-item btn btn-xs flex-1" data-qty="1">1</button>
                <button class="join-item btn btn-xs flex-1 btn-active" data-qty="5">5</button>
                <button class="join-item btn btn-xs flex-1" data-qty="10">10</button>
                <button class="join-item btn btn-xs flex-1" data-qty="25">25</button>
                <button class="join-item btn btn-xs flex-1" data-qty="50">50</button>
              </div>
            </div>

            <div class="divider my-0.5"></div>

            <!-- Format Options -->
            <div class="space-y-2">
              <label class="label p-0 text-xs font-semibold text-base-content">${L('Định dạng hiển thị', 'Display format')}</label>
              
              <!-- Hyphens & Uppercase Toggles -->
              <div class="space-y-1.5 bg-base-200/50 p-2.5 rounded-lg border border-base-content/5">
                <label class="label cursor-pointer p-0 flex justify-between">
                  <span class="text-xs">${L('Dấu gạch ngang (-)', 'Hyphens (-)')}</span>
                  <input type="checkbox" id="opt-hyphens" class="checkbox checkbox-xs checkbox-primary" checked />
                </label>
                <label class="label cursor-pointer p-0 flex justify-between">
                  <span class="text-xs">${L('Chữ in hoa', 'Uppercase')}</span>
                  <input type="checkbox" id="opt-uppercase" class="checkbox checkbox-xs checkbox-primary" />
                </label>
              </div>
            </div>

            <!-- Brackets & Quotes -->
            <div class="grid grid-cols-2 gap-2">
              <div>
                <label class="label p-0 pb-1 text-xs text-base-content/80">${L('Dấu ngoặc', 'Brackets')}</label>
                <select id="select-brackets" class="select select-bordered select-xs w-full text-xs">
                  <option value="none">${L('Không có', 'None')}</option>
                  <option value="braces">{...} ${L('Ngoặc nhọn', 'Braces')}</option>
                  <option value="parentheses">(...) ${L('Ngoặc tròn', 'Parentheses')}</option>
                </select>
              </div>
              <div>
                <label class="label p-0 pb-1 text-xs text-base-content/80">${L('Dấu nháy', 'Quotes')}</label>
                <select id="select-quotes" class="select select-bordered select-xs w-full text-xs">
                  <option value="none">${L('Không có', 'None')}</option>
                  <option value="double">"..." ${L('Nháy kép', 'Double')}</option>
                  <option value="single">'...' ${L('Nháy đơn', 'Single')}</option>
                </select>
              </div>
            </div>

            <!-- Wrapper format (C#, JSON, SQL) -->
            <div>
              <label class="label p-0 pb-1 text-xs text-base-content/80">${L('Định dạng code xuất ra', 'Output code format')}</label>
              <select id="select-wrapper" class="select select-bordered select-xs w-full text-xs">
                <option value="list">${L('Danh sách từng dòng (mặc định)', 'One per line (default)')}</option>
                <option value="json">${L('Mảng JSON', 'JSON array')} ["...", "..."]</option>
                <option value="csharp">C# Guid.Parse("...")</option>
                <option value="sql">SQL IN ('...', '...')</option>
              </select>
            </div>
          </div>

          <!-- Right Results Card -->
          <div class="lg:col-span-8 card bg-base-100 border border-base-content/10 shadow-sm flex flex-col h-full overflow-hidden">
            <div class="px-4 py-2.5 bg-base-200/50 border-b border-base-content/10 flex items-center justify-between shrink-0">
              <div class="flex items-center gap-2">
                <span class="font-semibold text-xs text-base-content">${L('Danh sách GUID / UUID đã tạo', 'Generated GUIDs / UUIDs')}</span>
                <span id="result-count-badge" class="badge badge-sm badge-ghost font-mono text-[12px]">5 GUIDs</span>
              </div>
              <div class="text-xs text-base-content/65">
                ${L('Click vào từng dòng để sao chép nhanh', 'Click a row to copy it')}
              </div>
            </div>

            <!-- GUID List Output Area -->
            <div id="guid-list-mount" class="flex-1 overflow-auto p-3 space-y-1.5 font-code text-xs bg-base-300/20">
              <!-- Dynamically populated -->
            </div>

            <!-- Formatted code preview area (if JSON, C#, or SQL is selected) -->
            <div id="guid-code-mount" class="flex-1 overflow-auto p-3 font-code text-xs bg-base-300/30 hidden">
              <pre class="whitespace-pre-wrap break-all text-base-content" id="guid-code-pre"></pre>
            </div>

            <!-- Footer Stats -->
            <div class="px-3 py-1.5 bg-base-200/50 border-t border-base-content/10 flex items-center justify-between text-xs text-base-content/75 shrink-0">
              <span id="guid-meta-summary">${L('Được tạo bằng bộ sinh số ngẫu nhiên an toàn mật mã (Crypto API).', 'Generated with a cryptographically secure random generator (Crypto API).')}</span>
              <span class="font-mono">RFC 4122 / RFC 9562</span>
            </div>
          </div>
        </div>

        <!-- Tab 2: GUID Inspector & Validator View -->
        <div id="view-inspector" class="card bg-base-100 border border-base-content/10 shadow-sm flex flex-col flex-1 min-h-0 overflow-auto p-4 gap-4 hidden">
          <div>
            <h2 class="text-sm font-bold text-base-content mb-1">${L('Kiểm tra & giải mã chi tiết UUID / GUID', 'Inspect & decode a UUID / GUID')}</h2>
            <p class="text-xs text-base-content/75">${L('Dán bất kỳ chuỗi UUID nào vào đây để kiểm tra tính hợp lệ và giải mã ngày giờ tạo (cho UUID v1 và UUID v7).', 'Paste any UUID to validate it and decode its creation time (for UUID v1 and v7).')}</p>
          </div>

          <div class="flex gap-2">
            <input type="text" id="inspector-input" placeholder="${L('Dán UUID vào đây (ví dụ', 'Paste a UUID here (e.g.')}: 018e69d7-84a1-79b8-a764-a690e50f3b0c)..." class="input input-bordered input-sm flex-1 font-code text-xs focus:input-primary" spellcheck="false" />
            <button class="btn btn-primary btn-sm text-xs" id="btn-inspect-trigger">${L('Kiểm tra', 'Inspect')}</button>
          </div>

          <div id="inspector-result-card" class="bg-base-200/50 border border-base-content/10 rounded-xl p-4 space-y-3">
            <div class="flex items-center gap-2">
              <span class="text-xs font-semibold text-base-content">${L('Trạng thái', 'Status')}:</span>
              <span id="inspect-status-badge" class="badge badge-neutral text-xs">${L('Chưa nhập', 'Empty')}</span>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs" id="inspect-details-grid">
              <div class="bg-base-100 p-3 rounded-lg border border-base-content/5">
                <span class="text-base-content/65 block text-xs">${L('Phiên bản (Version)', 'Version')}</span>
                <span id="inspect-val-version" class="font-semibold text-base-content font-mono">-</span>
              </div>
              <div class="bg-base-100 p-3 rounded-lg border border-base-content/5">
                <span class="text-base-content/65 block text-xs">${L('Biến thể (Variant)', 'Variant')}</span>
                <span id="inspect-val-variant" class="font-semibold text-base-content font-mono">-</span>
              </div>
              <div class="bg-base-100 p-3 rounded-lg border border-base-content/5 md:col-span-2">
                <span class="text-base-content/65 block text-xs">${L('Thời gian khởi tạo (trích từ UUID)', 'Creation time (extracted timestamp)')}</span>
                <span id="inspect-val-timestamp" class="font-semibold text-base-content font-mono">-</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  },

  bindEvents() {
    // Mode tabs (Generator vs Inspector)
    const tabBtns = this.container.querySelectorAll('#guid-tabs button');
    tabBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        tabBtns.forEach(b => b.classList.remove('tab-active'));
        btn.classList.add('tab-active');
        this.state.activeTab = btn.dataset.tab;

        const viewGen = this.container.querySelector('#view-generator');
        const viewInsp = this.container.querySelector('#view-inspector');
        if (this.state.activeTab === 'generator') {
          viewGen.classList.remove('hidden');
          viewInsp.classList.add('hidden');
        } else {
          viewGen.classList.add('hidden');
          viewInsp.classList.remove('hidden');
        }
      });
    });

    // Version buttons
    const verBtns = this.container.querySelectorAll('#guid-version-group button');
    verBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        verBtns.forEach(b => {
          b.className = 'btn btn-xs btn-ghost justify-start font-medium';
        });
        btn.className = 'btn btn-xs btn-active justify-start font-medium';
        this.state.version = btn.dataset.ver;
        this.generateGuids();
      });
    });

    // Quantity buttons
    const qtyBtns = this.container.querySelectorAll('#guid-qty-group button');
    qtyBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        qtyBtns.forEach(b => b.classList.remove('btn-active'));
        btn.classList.add('btn-active');
        this.state.quantity = parseInt(btn.dataset.qty, 10);
        this.container.querySelector('#quantity-label').textContent = this.state.quantity;
        this.generateGuids();
      });
    });

    // Checkboxes
    const chkHyphens = this.container.querySelector('#opt-hyphens');
    chkHyphens.addEventListener('change', () => {
      this.state.hyphens = chkHyphens.checked;
      this.renderCurrentList();
    });

    const chkUppercase = this.container.querySelector('#opt-uppercase');
    chkUppercase.addEventListener('change', () => {
      this.state.uppercase = chkUppercase.checked;
      this.renderCurrentList();
    });

    // Selects
    const selectBrackets = this.container.querySelector('#select-brackets');
    selectBrackets.addEventListener('change', () => {
      this.state.brackets = selectBrackets.value;
      this.renderCurrentList();
    });

    const selectQuotes = this.container.querySelector('#select-quotes');
    selectQuotes.addEventListener('change', () => {
      this.state.quotes = selectQuotes.value;
      this.renderCurrentList();
    });

    const selectWrapper = this.container.querySelector('#select-wrapper');
    selectWrapper.addEventListener('change', () => {
      this.state.wrapper = selectWrapper.value;
      this.renderCurrentList();
    });

    // Generate button
    this.container.querySelector('#btn-generate-main').addEventListener('click', () => {
      this.generateGuids();
      showToast(L('Đã tạo danh sách GUID mới', 'Generated new GUIDs'), 'success');
    });

    // Copy all
    this.container.querySelector('#btn-copy-all').addEventListener('click', () => {
      this.copyAllOutput();
    });

    // Download .txt
    this.container.querySelector('#btn-download-guids').addEventListener('click', () => {
      this.downloadOutput();
    });

    // Inspector events
    const inspectInput = this.container.querySelector('#inspector-input');
    const inspectBtn = this.container.querySelector('#btn-inspect-trigger');
    inspectBtn.addEventListener('click', () => {
      this.inspectGuid(inspectInput.value.trim());
    });
    inspectInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        this.inspectGuid(inspectInput.value.trim());
      }
    });
  },

  // Generates fresh raw UUIDs (in standard lowercase hyphenated form)
  generateGuids() {
    const list = [];
    for (let i = 0; i < this.state.quantity; i++) {
      if (this.state.version === 'v4') {
        list.push(this.createUuidV4());
      } else if (this.state.version === 'v7') {
        list.push(this.createUuidV7());
      } else if (this.state.version === 'v1') {
        list.push(this.createUuidV1());
      } else if (this.state.version === 'nil') {
        list.push('00000000-0000-0000-0000-000000000000');
      }
    }
    this.state.generatedList = list;
    this.renderCurrentList();
  },

  // UUID v4: Cryptographically secure random
  createUuidV4() {
    if (typeof crypto !== 'undefined' && crypto.randomUUID) {
      return crypto.randomUUID();
    }
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40; // Version 4
    bytes[8] = (bytes[8] & 0x3f) | 0x80; // Variant RFC 4122
    return this.bytesToUuid(bytes);
  },

  // UUID v7: Time-ordered (RFC 9562)
  createUuidV7() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);

    const now = Date.now();
    // 48-bit timestamp in milliseconds
    bytes[0] = (now / 0x10000000000) & 0xff;
    bytes[1] = (now / 0x100000000) & 0xff;
    bytes[2] = (now / 0x1000000) & 0xff;
    bytes[3] = (now / 0x10000) & 0xff;
    bytes[4] = (now / 0x100) & 0xff;
    bytes[5] = now & 0xff;

    // Version 7
    bytes[6] = (bytes[6] & 0x0f) | 0x70;
    // Variant RFC 9562
    bytes[8] = (bytes[8] & 0x3f) | 0x80;

    return this.bytesToUuid(bytes);
  },

  // UUID v1: Timestamp-based fallback
  createUuidV1() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);

    // Gregorian epoch offset (1582-10-15) to Unix epoch (1970-01-01) in 100-ns intervals
    const now100ns = BigInt(Date.now()) * 10000n + 122192928000000000n;
    const timeLow = Number(now100ns & 0xffffffffn);
    const timeMid = Number((now100ns >> 32n) & 0xffffn);
    const timeHiAndVer = Number((now100ns >> 48n) & 0x0fffn) | 0x1000; // v1

    bytes[0] = (timeLow >>> 24) & 0xff;
    bytes[1] = (timeLow >>> 16) & 0xff;
    bytes[2] = (timeLow >>> 8) & 0xff;
    bytes[3] = timeLow & 0xff;
    bytes[4] = (timeMid >>> 8) & 0xff;
    bytes[5] = timeMid & 0xff;
    bytes[6] = (timeHiAndVer >>> 8) & 0xff;
    bytes[7] = timeHiAndVer & 0xff;
    bytes[8] = (bytes[8] & 0x3f) | 0x80; // Variant RFC

    return this.bytesToUuid(bytes);
  },

  bytesToUuid(bytes) {
    const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  },

  // Format a single raw UUID string based on current options
  formatSingleGuid(rawGuid) {
    let formatted = rawGuid;

    // Hyphens
    if (!this.state.hyphens) {
      formatted = formatted.replace(/-/g, '');
    }

    // Casing
    if (this.state.uppercase) {
      formatted = formatted.toUpperCase();
    } else {
      formatted = formatted.toLowerCase();
    }

    // Brackets
    if (this.state.brackets === 'braces') {
      formatted = `{${formatted}}`;
    } else if (this.state.brackets === 'parentheses') {
      formatted = `(${formatted})`;
    }

    // Quotes
    if (this.state.quotes === 'double') {
      formatted = `"${formatted}"`;
    } else if (this.state.quotes === 'single') {
      formatted = `'${formatted}'`;
    }

    return formatted;
  },

  renderCurrentList() {
    const mountList = this.container.querySelector('#guid-list-mount');
    const mountCode = this.container.querySelector('#guid-code-mount');
    const codePre = this.container.querySelector('#guid-code-pre');
    const countBadge = this.container.querySelector('#result-count-badge');

    countBadge.textContent = `${this.state.generatedList.length} GUIDs`;

    const formattedList = this.state.generatedList.map(raw => this.formatSingleGuid(raw));

    // Special wrapper outputs (JSON, C#, SQL)
    if (this.state.wrapper !== 'list') {
      mountList.classList.add('hidden');
      mountCode.classList.remove('hidden');

      let outputCode = '';
      if (this.state.wrapper === 'json') {
        outputCode = JSON.stringify(formattedList, null, 2);
      } else if (this.state.wrapper === 'csharp') {
        outputCode = formattedList.map(g => `var guid = Guid.Parse("${g.replace(/['"{}]/g, '')}");`).join('\n');
      } else if (this.state.wrapper === 'sql') {
        outputCode = `IN (\n  ` + formattedList.map(g => `'${g.replace(/['"{}]/g, '')}'`).join(',\n  ') + `\n)`;
      }
      codePre.textContent = outputCode;
      return;
    }

    // Standard list view
    mountList.classList.remove('hidden');
    mountCode.classList.add('hidden');
    mountList.innerHTML = '';

    formattedList.forEach((guidText, idx) => {
      const row = document.createElement('div');
      row.className = 'group p-2 rounded-lg bg-base-100 hover:bg-base-200 border border-base-content/5 hover:border-primary/30 flex items-center justify-between gap-2 transition-all cursor-pointer';
      row.innerHTML = `
        <div class="flex items-center gap-2.5 truncate">
          <span class="text-base-content/45 text-[12px] select-none w-4 text-right">${idx + 1}</span>
          <span class="font-mono text-xs select-all text-base-content">${escapeHtml(guidText)}</span>
        </div>
        <button class="btn btn-ghost btn-xs opacity-0 group-hover:opacity-100 text-xs gap-1 font-normal" data-copy="${escapeHtml(guidText)}">
          ${Icons.copy} Copy
        </button>
      `;

      row.addEventListener('click', () => {
        navigator.clipboard.writeText(guidText);
        showToast(`${L('Đã sao chép', 'Copied')}: ${guidText}`, 'success', 2000);
      });

      mountList.appendChild(row);
    });
  },

  copyAllOutput() {
    let textToCopy = '';
    const formattedList = this.state.generatedList.map(raw => this.formatSingleGuid(raw));

    if (this.state.wrapper === 'json') {
      textToCopy = JSON.stringify(formattedList, null, 2);
    } else if (this.state.wrapper === 'csharp') {
      textToCopy = formattedList.map(g => `var guid = Guid.Parse("${g.replace(/['"{}]/g, '')}");`).join('\n');
    } else if (this.state.wrapper === 'sql') {
      textToCopy = `IN (\n  ` + formattedList.map(g => `'${g.replace(/['"{}]/g, '')}'`).join(',\n  ') + `\n)`;
    } else {
      textToCopy = formattedList.join('\n');
    }

    navigator.clipboard.writeText(textToCopy);
    showToast(L(`Đã sao chép toàn bộ ${formattedList.length} GUID vào clipboard!`, `Copied all ${formattedList.length} GUIDs to the clipboard!`), 'success');
  },

  downloadOutput() {
    let content = '';
    const formattedList = this.state.generatedList.map(raw => this.formatSingleGuid(raw));

    if (this.state.wrapper === 'json') {
      content = JSON.stringify(formattedList, null, 2);
    } else {
      content = formattedList.join('\n');
    }

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `guids_${Date.now()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(L('Đã bắt đầu tải file guids.txt', 'Downloading guids.txt'), 'success');
  },

  // Inspect any UUID string
  inspectGuid(uuid) {
    const clean = uuid.trim().replace(/[{()}'"]/g, '');
    const badge = this.container.querySelector('#inspect-status-badge');
    const valVersion = this.container.querySelector('#inspect-val-version');
    const valVariant = this.container.querySelector('#inspect-val-variant');
    const valTimestamp = this.container.querySelector('#inspect-val-timestamp');

    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-([0-9a-f])[0-9a-f]{3}-([89ab][0-9a-f]{3})-[0-9a-f]{12}$/i;
    const match = clean.match(uuidRegex);

    if (clean === '00000000-0000-0000-0000-000000000000') {
      badge.className = 'badge badge-success text-white text-xs';
      badge.textContent = L('Hợp lệ (Nil UUID)', 'Valid (Nil UUID)');
      valVersion.textContent = L('Nil (rỗng)', 'Nil (Empty)');
      valVariant.textContent = 'Nil';
      valTimestamp.textContent = 'N/A';
      return;
    }

    if (!match) {
      badge.className = 'badge badge-error text-white text-xs';
      badge.textContent = L('Không hợp lệ', 'Invalid UUID');
      valVersion.textContent = '-';
      valVariant.textContent = '-';
      valTimestamp.textContent = '-';
      showToast(L('Chuỗi không phải là UUID chuẩn RFC 4122 / RFC 9562', 'Not a valid RFC 4122 / RFC 9562 UUID'), 'danger');
      return;
    }

    badge.className = 'badge badge-success text-white text-xs';
    badge.textContent = L('Hợp lệ (UUID chuẩn RFC)', 'Valid RFC UUID');

    const versionNibble = parseInt(match[1], 16);
    let versionDesc = `${L('Phiên bản', 'Version')} ${versionNibble}`;
    if (versionNibble === 4) versionDesc += L(' (ngẫu nhiên)', ' (random)');
    else if (versionNibble === 7) versionDesc += L(' (sắp xếp theo thời gian)', ' (time-ordered)');
    else if (versionNibble === 1) versionDesc += ' (Timestamp + Node MAC)';

    valVersion.textContent = versionDesc;
    valVariant.textContent = 'RFC 4122 / DCE 1.1';

    // Extract Timestamp for v7 and v1
    if (versionNibble === 7) {
      // First 48 bits (12 hex digits) are unix ms
      const hexMs = clean.replace(/-/g, '').slice(0, 12);
      const ms = parseInt(hexMs, 16);
      const date = new Date(ms);
      valTimestamp.textContent = `${date.toISOString()} (${L('Giờ địa phương', 'Local time')}: ${date.toLocaleString(locale())})`;
    } else if (versionNibble === 1) {
      const parts = clean.split('-');
      const timeLow = parts[0];
      const timeMid = parts[1];
      const timeHi = parts[2].slice(1); // strip version nibble
      const hex100ns = timeHi + timeMid + timeLow;
      const count100ns = BigInt('0x' + hex100ns);
      const unixMs = Number((count100ns - 122192928000000000n) / 10000n);
      const date = new Date(unixMs);
      valTimestamp.textContent = `${date.toISOString()} (${L('Giờ địa phương', 'Local time')}: ${date.toLocaleString(locale())})`;
    } else {
      valTimestamp.textContent = L('UUID v4 là số ngẫu nhiên thuần túy, không chứa timestamp.', 'UUID v4 is purely random and contains no timestamp.');
    }

    showToast(L('Đã phân tích UUID thành công!', 'UUID inspected successfully!'), 'success');
  }
};
