import QRCode from 'qrcode';
import { L } from '../core/i18n.js';
import { Icons } from '../core/icons.js';
import { showToast, escapeHtml } from '../core/toast.js';

// Escape special characters for the WIFI: payload format
const wifiEscape = s => String(s).replace(/([\\;,:"])/g, '\\$1');
// Escape values for vCard 3.0 text fields
const vcardEscape = s => String(s).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');

const TYPES = {
  text: {
    get label() { return L('Văn bản', 'Text'); },
    fields: [{ key: 'text', get label() { return L('Nội dung', 'Content'); }, type: 'textarea', get placeholder() { return L('Nhập văn bản bất kỳ...', 'Enter any text...'); } }],
    build: f => f.text || '',
  },
  url: {
    label: 'URL',
    fields: [{ key: 'url', get label() { return L('Đường dẫn', 'Link'); }, placeholder: 'https://example.com' }],
    build: f => {
      const u = (f.url || '').trim();
      if (!u) return '';
      return /^[a-z][a-z0-9+.-]*:/i.test(u) ? u : `https://${u}`;
    },
  },
  wifi: {
    label: 'Wi-Fi',
    fields: [
      { key: 'ssid', get label() { return L('Tên mạng (SSID)', 'Network name (SSID)'); }, placeholder: 'MyWiFi' },
      { key: 'password', get label() { return L('Mật khẩu', 'Password'); }, placeholder: '••••••••' },
      { key: 'enc', get label() { return L('Bảo mật', 'Security'); }, type: 'select', get options() { return [['WPA', 'WPA / WPA2 / WPA3'], ['WEP', 'WEP'], ['nopass', L('Không mật khẩu', 'No password')]]; } },
      { key: 'hidden', get label() { return L('Mạng ẩn (hidden SSID)', 'Hidden network (SSID)'); }, type: 'checkbox' },
    ],
    build: f => {
      if (!f.ssid) return '';
      const enc = f.enc || 'WPA';
      let s = `WIFI:T:${enc};S:${wifiEscape(f.ssid)};`;
      if (enc !== 'nopass' && f.password) s += `P:${wifiEscape(f.password)};`;
      if (f.hidden) s += 'H:true;';
      return s + ';';
    },
  },
  email: {
    label: 'Email',
    fields: [
      { key: 'to', get label() { return L('Người nhận', 'To'); }, placeholder: 'name@example.com' },
      { key: 'subject', get label() { return L('Tiêu đề', 'Subject'); }, get placeholder() { return L('Xin chào', 'Hello'); } },
      { key: 'body', get label() { return L('Nội dung', 'Body'); }, type: 'textarea', placeholder: '...' },
    ],
    build: f => {
      if (!f.to) return '';
      const q = [];
      if (f.subject) q.push(`subject=${encodeURIComponent(f.subject)}`);
      if (f.body) q.push(`body=${encodeURIComponent(f.body)}`);
      return `mailto:${f.to.trim()}${q.length ? '?' + q.join('&') : ''}`;
    },
  },
  phone: {
    get label() { return L('Điện thoại', 'Phone'); },
    fields: [{ key: 'phone', get label() { return L('Số điện thoại', 'Phone number'); }, placeholder: '+84901234567' }],
    build: f => (f.phone ? `tel:${f.phone.replace(/[^\d+*#]/g, '')}` : ''),
  },
  sms: {
    label: 'SMS',
    fields: [
      { key: 'phone', get label() { return L('Số điện thoại', 'Phone number'); }, placeholder: '+84901234567' },
      { key: 'message', get label() { return L('Tin nhắn', 'Message'); }, type: 'textarea', placeholder: '...' },
    ],
    build: f => (f.phone ? `SMSTO:${f.phone.replace(/[^\d+]/g, '')}:${f.message || ''}` : ''),
  },
  vcard: {
    get label() { return L('Danh thiếp (vCard)', 'Contact (vCard)'); },
    fields: [
      { key: 'first', get label() { return L('Tên', 'First name'); }, placeholder: 'An', half: true },
      { key: 'last', get label() { return L('Họ', 'Last name'); }, placeholder: 'Nguyễn', half: true },
      { key: 'org', get label() { return L('Công ty', 'Company'); }, placeholder: 'ACME Corp', half: true },
      { key: 'title', get label() { return L('Chức danh', 'Job title'); }, placeholder: 'Software Engineer', half: true },
      { key: 'phone', get label() { return L('Điện thoại', 'Phone'); }, placeholder: '+84901234567', half: true },
      { key: 'email', label: 'Email', placeholder: 'an@example.com', half: true },
      { key: 'url', label: 'Website', placeholder: 'https://example.com' },
    ],
    build: f => {
      if (!f.first && !f.last && !f.phone && !f.email) return '';
      const lines = ['BEGIN:VCARD', 'VERSION:3.0'];
      lines.push(`N:${vcardEscape(f.last || '')};${vcardEscape(f.first || '')};;;`);
      lines.push(`FN:${vcardEscape([f.first, f.last].filter(Boolean).join(' '))}`);
      if (f.org) lines.push(`ORG:${vcardEscape(f.org)}`);
      if (f.title) lines.push(`TITLE:${vcardEscape(f.title)}`);
      if (f.phone) lines.push(`TEL;TYPE=CELL:${f.phone}`);
      if (f.email) lines.push(`EMAIL:${f.email}`);
      if (f.url) lines.push(`URL:${f.url}`);
      lines.push('END:VCARD');
      return lines.join('\n');
    },
  },
};

function hexLuminance(hex) {
  const h = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map(i => {
    const c = parseInt(h.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export const QrCodeGeneratorTool = {
  id: 'qr-code-generator',
  get title() { return L('Tạo mã QR', 'QR Code Generator'); },
  get shortTitle() { return L('Mã QR', 'QR Code'); },
  get category() { return L('Trình tạo', 'Generators'); },
  icon: Icons.qrCode,
  get badge() { return L('Mới', 'New'); },
  get description() { return L('Tạo mã QR cho văn bản, URL, Wi-Fi, email, số điện thoại, SMS và vCard. Tùy chỉnh màu & mức sửa lỗi, xuất PNG / SVG.', 'Create QR codes for text, URLs, Wi-Fi, email, phone, SMS and vCards. Custom colors & error correction, export PNG / SVG.'); },
  tags: ['qr', 'qrcode', 'barcode', 'wifi', 'vcard', 'url', 'png', 'svg', 'mã qr'],

  state: {
    type: 'url',
    fields: {
      text: { text: 'Hello from DevPulse 👋' },
      url: { url: 'https://github.com' },
      wifi: { enc: 'WPA' },
      email: {},
      phone: {},
      sms: {},
      vcard: {},
    },
    ecc: 'M',
    size: 320,
    margin: 2,
    dark: '#000000',
    light: '#ffffff',
    transparent: false,
    payload: '',
  },

  init(container) {
    this.container = container;
    this.renderTimer = null;
    this.render();
    this.bindEvents();
    this.renderFields();
    this.scheduleRender(0);
  },

  destroy() {
    clearTimeout(this.renderTimer);
  },

  render() {
    const s = this.state;
    this.container.innerHTML = `
      <div class="flex flex-col h-full gap-3 overflow-hidden">
        <div class="bg-base-100 border border-base-content/10 rounded-xl px-3 py-2 flex flex-wrap items-center gap-2 shrink-0 shadow-sm">
          <div class="tabs tabs-boxed bg-base-300/60 p-0.5 gap-0.5 flex-wrap" id="qr-type-tabs">
            ${Object.entries(TYPES).map(([k, t]) => `<button class="tab tab-xs sm:tab-sm font-medium ${s.type === k ? 'tab-active' : ''}" data-type="${k}">${t.label}</button>`).join('')}
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1 min-h-0 overflow-y-auto lg:overflow-hidden">
          <!-- Left: content + options -->
          <div class="lg:col-span-5 card bg-base-100 border border-base-content/10 shadow-sm lg:overflow-y-auto p-4 flex flex-col gap-3.5">
            <div class="font-bold text-xs uppercase tracking-wider text-base-content/65 pb-1 border-b border-base-content/10">${L('Nội dung', 'Content')}</div>
            <div id="qr-fields" class="grid grid-cols-2 gap-2.5"></div>

            <div class="font-bold text-xs uppercase tracking-wider text-base-content/65 pb-1 border-b border-base-content/10 mt-1">${L('Tùy chọn', 'Options')}</div>

            <div>
              <label class="label p-0 pb-1.5 text-xs font-semibold">${L('Mức sửa lỗi', 'Error correction')}</label>
              <div class="join w-full" id="qr-ecc-group">
                ${[['L', '7%'], ['M', '15%'], ['Q', '25%'], ['H', '30%']].map(([v, p]) => `<button class="join-item btn btn-xs flex-1 ${s.ecc === v ? 'btn-active' : ''}" data-ecc="${v}">${v} <span class="opacity-50 font-normal">${p}</span></button>`).join('')}
              </div>
            </div>

            <div>
              <label class="label p-0 pb-1 flex justify-between text-xs font-semibold">
                <span>${L('Kích thước', 'Size')}</span><span id="qr-size-label" class="font-mono text-xs">${s.size}px</span>
              </label>
              <input type="range" id="qr-size" min="128" max="1024" step="32" value="${s.size}" class="range range-xs range-primary" />
            </div>

            <div>
              <label class="label p-0 pb-1 flex justify-between text-xs font-semibold">
                <span>${L('Lề (quiet zone)', 'Margin (quiet zone)')}</span><span id="qr-margin-label" class="font-mono text-xs">${s.margin} module</span>
              </label>
              <input type="range" id="qr-margin" min="0" max="8" value="${s.margin}" class="range range-xs range-primary" />
            </div>

            <div class="grid grid-cols-2 gap-2">
              <div>
                <label class="label p-0 pb-1 text-xs text-base-content/80">${L('Màu chấm', 'Foreground')}</label>
                <div class="flex gap-1.5 items-center">
                  <input type="color" id="qr-dark" value="${s.dark}" class="w-9 h-8 rounded-md cursor-pointer bg-transparent border border-base-content/20 p-0.5" />
                  <code id="qr-dark-label" class="text-xs font-mono">${s.dark}</code>
                </div>
              </div>
              <div>
                <label class="label p-0 pb-1 text-xs text-base-content/80">${L('Màu nền', 'Background')}</label>
                <div class="flex gap-1.5 items-center">
                  <input type="color" id="qr-light" value="${s.light}" class="w-9 h-8 rounded-md cursor-pointer bg-transparent border border-base-content/20 p-0.5" />
                  <code id="qr-light-label" class="text-xs font-mono">${s.light}</code>
                </div>
              </div>
            </div>
            <label class="label cursor-pointer p-0 flex justify-between">
              <span class="text-xs">${L('Nền trong suốt', 'Transparent background')}</span>
              <input type="checkbox" id="qr-transparent" class="checkbox checkbox-xs checkbox-primary" ${s.transparent ? 'checked' : ''} />
            </label>
            <div id="qr-color-warning" class="text-warning text-xs hidden">⚠ ${L('Màu chấm sáng hơn màu nền hoặc tương phản thấp — nhiều máy quét sẽ không đọc được.', 'Foreground is lighter than the background or contrast is low — many scanners will fail to read it.')}</div>
          </div>

          <!-- Right: preview -->
          <div class="lg:col-span-7 flex flex-col gap-3 min-h-0">
            <div class="card bg-base-100 border border-base-content/10 shadow-sm flex flex-col flex-1 min-h-[320px] overflow-hidden">
              <div class="px-3 py-2 bg-base-200/50 border-b border-base-content/10 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div id="qr-info" class="flex flex-wrap gap-1"></div>
                <div class="flex items-center gap-1">
                  <button class="btn btn-primary btn-xs gap-1" id="qr-dl-png">${Icons.download} PNG</button>
                  <button class="btn btn-ghost btn-xs gap-1" id="qr-dl-svg">${Icons.download} SVG</button>
                  <button class="btn btn-ghost btn-xs gap-1" id="qr-copy-png" title="${L('Copy ảnh PNG vào clipboard', 'Copy PNG image to the clipboard')}">${Icons.copy} ${L('Ảnh', 'Image')}</button>
                  <button class="btn btn-ghost btn-xs gap-1" id="qr-copy-svg" title="${L('Copy mã SVG', 'Copy SVG markup')}">${Icons.code} SVG</button>
                </div>
              </div>
              <div class="flex-1 flex items-center justify-center p-4 overflow-auto" style="background-image: conic-gradient(rgba(127,127,127,.12) 25%, transparent 0 50%, rgba(127,127,127,.12) 0 75%, transparent 0); background-size: 16px 16px;">
                <canvas id="qr-canvas" class="max-w-full h-auto shadow-lg rounded" style="image-rendering: pixelated; max-height: 100%;"></canvas>
                <div id="qr-empty" class="text-xs text-base-content/65 hidden text-center"></div>
              </div>
            </div>

            <div class="card bg-base-100 border border-base-content/10 shadow-sm shrink-0 overflow-hidden">
              <div class="px-3 py-1.5 bg-base-200/50 border-b border-base-content/10 flex items-center justify-between">
                <span class="font-semibold text-xs">${L('Nội dung được mã hóa', 'Encoded payload')}</span>
                <span id="qr-payload-len" class="text-xs text-base-content/65 font-mono"></span>
              </div>
              <pre id="qr-payload" class="p-3 text-xs font-code whitespace-pre-wrap break-all max-h-28 overflow-y-auto text-base-content/80"></pre>
            </div>
          </div>
        </div>
      </div>
    `;
  },

  renderFields() {
    const s = this.state;
    const t = TYPES[s.type];
    const values = s.fields[s.type];
    const el = this.container.querySelector('#qr-fields');

    el.innerHTML = t.fields.map(f => {
      const span = f.half ? 'col-span-2 sm:col-span-1' : 'col-span-2';
      const val = values[f.key] ?? '';
      if (f.type === 'textarea') {
        return `<div class="${span}"><label class="label p-0 pb-1 text-xs text-base-content/80">${f.label}</label>
          <textarea data-key="${f.key}" rows="4" class="textarea textarea-bordered textarea-sm w-full text-xs font-code" placeholder="${escapeHtml(f.placeholder || '')}">${escapeHtml(val)}</textarea></div>`;
      }
      if (f.type === 'select') {
        return `<div class="${span}"><label class="label p-0 pb-1 text-xs text-base-content/80">${f.label}</label>
          <select data-key="${f.key}" class="select select-bordered select-sm w-full text-xs">
            ${f.options.map(([v, l]) => `<option value="${v}" ${val === v ? 'selected' : ''}>${l}</option>`).join('')}
          </select></div>`;
      }
      if (f.type === 'checkbox') {
        return `<label class="${span} label cursor-pointer p-0 flex justify-between">
          <span class="text-xs">${f.label}</span>
          <input type="checkbox" data-key="${f.key}" class="checkbox checkbox-xs checkbox-primary" ${val ? 'checked' : ''} /></label>`;
      }
      return `<div class="${span}"><label class="label p-0 pb-1 text-xs text-base-content/80">${f.label}</label>
        <input type="text" data-key="${f.key}" value="${escapeHtml(val)}" class="input input-bordered input-sm w-full text-xs font-code" placeholder="${escapeHtml(f.placeholder || '')}" spellcheck="false" autocomplete="off" /></div>`;
    }).join('');

    el.querySelectorAll('[data-key]').forEach(input => {
      const evt = input.type === 'checkbox' || input.tagName === 'SELECT' ? 'change' : 'input';
      input.addEventListener(evt, () => {
        values[input.dataset.key] = input.type === 'checkbox' ? input.checked : input.value;
        this.scheduleRender();
      });
    });
  },

  bindEvents() {
    const $ = sel => this.container.querySelector(sel);
    const s = this.state;

    this.container.querySelectorAll('#qr-type-tabs [data-type]').forEach(btn => {
      btn.addEventListener('click', () => {
        s.type = btn.dataset.type;
        this.container.querySelectorAll('#qr-type-tabs [data-type]').forEach(b => b.classList.toggle('tab-active', b === btn));
        this.renderFields();
        this.scheduleRender(0);
      });
    });

    const eccBtns = this.container.querySelectorAll('#qr-ecc-group button');
    eccBtns.forEach(btn => btn.addEventListener('click', () => {
      eccBtns.forEach(b => b.classList.toggle('btn-active', b === btn));
      s.ecc = btn.dataset.ecc;
      this.scheduleRender(0);
    }));

    $('#qr-size').addEventListener('input', e => {
      s.size = parseInt(e.target.value, 10);
      $('#qr-size-label').textContent = `${s.size}px`;
      this.scheduleRender();
    });
    $('#qr-margin').addEventListener('input', e => {
      s.margin = parseInt(e.target.value, 10);
      $('#qr-margin-label').textContent = `${s.margin} module`;
      this.scheduleRender();
    });
    $('#qr-dark').addEventListener('input', e => {
      s.dark = e.target.value;
      $('#qr-dark-label').textContent = s.dark;
      this.scheduleRender();
    });
    $('#qr-light').addEventListener('input', e => {
      s.light = e.target.value;
      $('#qr-light-label').textContent = s.light;
      this.scheduleRender();
    });
    $('#qr-transparent').addEventListener('change', e => {
      s.transparent = e.target.checked;
      $('#qr-light').disabled = s.transparent;
      this.scheduleRender(0);
    });

    $('#qr-dl-png').addEventListener('click', () => this.downloadPng());
    $('#qr-dl-svg').addEventListener('click', () => this.downloadSvg());
    $('#qr-copy-png').addEventListener('click', () => this.copyPng());
    $('#qr-copy-svg').addEventListener('click', async () => {
      const svg = await this.buildSvg();
      if (!svg) return;
      navigator.clipboard.writeText(svg);
      showToast(L('Đã copy mã SVG', 'SVG copied'), 'success');
    });
  },

  qrOptions() {
    const s = this.state;
    return {
      errorCorrectionLevel: s.ecc,
      margin: s.margin,
      width: s.size,
      color: {
        dark: s.dark + 'ff',
        light: s.transparent ? '#00000000' : s.light + 'ff',
      },
    };
  },

  scheduleRender(delay = 120) {
    clearTimeout(this.renderTimer);
    this.renderTimer = setTimeout(() => this.renderQr(), delay);
  },

  async renderQr() {
    const s = this.state;
    const $ = sel => this.container.querySelector(sel);
    if (!$('#qr-canvas')) return; // tool was switched away

    s.payload = TYPES[s.type].build(s.fields[s.type]);
    $('#qr-payload').textContent = s.payload || '—';
    const bytes = new TextEncoder().encode(s.payload).length;
    $('#qr-payload-len').textContent = `${Array.from(s.payload).length} ${L('ký tự', 'chars')} · ${bytes} ${L('byte', 'bytes')}`;

    const lowContrast = !s.transparent && (hexLuminance(s.dark) + 0.05) * 3 > hexLuminance(s.light) + 0.05;
    $('#qr-color-warning').classList.toggle('hidden', !lowContrast);

    const canvas = $('#qr-canvas');
    const empty = $('#qr-empty');
    const info = $('#qr-info');

    if (!s.payload) {
      canvas.classList.add('hidden');
      empty.classList.remove('hidden');
      empty.textContent = L('Nhập nội dung để tạo mã QR', 'Enter content to create a QR code');
      info.innerHTML = '';
      this.ready = false;
      return;
    }

    try {
      const qr = QRCode.create(s.payload, { errorCorrectionLevel: s.ecc });
      await QRCode.toCanvas(canvas, s.payload, this.qrOptions());
      canvas.classList.remove('hidden');
      empty.classList.add('hidden');
      const n = qr.modules.size;
      info.innerHTML = [
        `Version ${qr.version}`,
        `${n}×${n} modules`,
        `ECC ${s.ecc}`,
        `Mask ${qr.maskPattern}`,
      ].map(t => `<span class="badge badge-sm badge-ghost font-mono text-[12px]">${t}</span>`).join('');
      this.ready = true;
    } catch (err) {
      canvas.classList.add('hidden');
      empty.classList.remove('hidden');
      empty.innerHTML = `<span class="text-error">${escapeHtml(err.message)}</span><br><span class="text-base-content/65">${L('Thử rút ngắn nội dung hoặc giảm mức sửa lỗi.', 'Try shortening the content or lowering error correction.')}</span>`;
      info.innerHTML = '';
      this.ready = false;
    }
  },

  fileBase() {
    return `qrcode-${this.state.type}-${Date.now()}`;
  },

  async buildSvg() {
    if (!this.ready) {
      showToast(L('Chưa có mã QR để xuất', 'No QR code to export'), 'warning');
      return null;
    }
    return QRCode.toString(this.state.payload, { ...this.qrOptions(), type: 'svg' });
  },

  triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },

  downloadPng() {
    if (!this.ready) {
      showToast(L('Chưa có mã QR để xuất', 'No QR code to export'), 'warning');
      return;
    }
    this.container.querySelector('#qr-canvas').toBlob(blob => {
      this.triggerDownload(blob, `${this.fileBase()}.png`);
      showToast(L('Đã tải PNG', 'PNG downloaded'), 'success');
    }, 'image/png');
  },

  async downloadSvg() {
    const svg = await this.buildSvg();
    if (!svg) return;
    this.triggerDownload(new Blob([svg], { type: 'image/svg+xml' }), `${this.fileBase()}.svg`);
    showToast(L('Đã tải SVG', 'SVG downloaded'), 'success');
  },

  copyPng() {
    if (!this.ready) {
      showToast(L('Chưa có mã QR để copy', 'No QR code to copy'), 'warning');
      return;
    }
    if (!window.ClipboardItem || !navigator.clipboard?.write) {
      showToast(L('Trình duyệt không hỗ trợ copy ảnh', 'This browser cannot copy images'), 'danger');
      return;
    }
    this.container.querySelector('#qr-canvas').toBlob(async blob => {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        showToast(L('Đã copy ảnh QR vào clipboard', 'QR image copied to the clipboard'), 'success');
      } catch (err) {
        showToast(`${L('Không copy được ảnh', 'Could not copy the image')}: ${err.message}`, 'danger');
      }
    }, 'image/png');
  },
};
