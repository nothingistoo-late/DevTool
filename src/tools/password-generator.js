import { Icons } from '../core/icons.js';
import { L, locale } from '../core/i18n.js';
import { showToast, escapeHtml } from '../core/toast.js';

const CHARSETS = {
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  lower: 'abcdefghijklmnopqrstuvwxyz',
  digits: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{};:,.<>/?~',
};
const AMBIGUOUS = new Set('Il1O0o|`\'"');

// Unbiased random integer in [0, max) using rejection sampling
function randomInt(max) {
  if (max <= 0) return 0;
  const limit = Math.floor(0x100000000 / max) * max;
  const buf = new Uint32Array(1);
  let x;
  do {
    crypto.getRandomValues(buf);
    x = buf[0];
  } while (x >= limit);
  return x % max;
}

function secureShuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function bytesToHex(bytes) {
  return Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}

function bytesToBase64(bytes, urlSafe = false) {
  let bin = '';
  bytes.forEach(b => { bin += String.fromCharCode(b); });
  const b64 = btoa(bin);
  return urlSafe ? b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : b64;
}

function strengthOf(bits) {
  if (bits < 40) return { label: L('Rất yếu', 'Very weak'), cls: 'progress-error', badge: 'badge-error', pct: Math.max(5, bits / 128 * 100) };
  if (bits < 60) return { label: L('Yếu', 'Weak'), cls: 'progress-warning', badge: 'badge-warning', pct: bits / 128 * 100 };
  if (bits < 80) return { label: L('Khá', 'Fair'), cls: 'progress-info', badge: 'badge-info', pct: bits / 128 * 100 };
  if (bits < 128) return { label: L('Mạnh', 'Strong'), cls: 'progress-success', badge: 'badge-success', pct: bits / 128 * 100 };
  return { label: L('Rất mạnh', 'Very strong'), cls: 'progress-success', badge: 'badge-success', pct: 100 };
}

// Offline brute-force estimate at 1e10 guesses/second (average case: half the keyspace)
function crackTime(bits) {
  const seconds = Math.pow(2, bits - 1) / 1e10;
  if (!isFinite(seconds) || seconds > 1e18 * 3.15e7) return L('hơn tuổi vũ trụ', 'longer than the age of the universe');
  if (seconds < 1) return L('tức thì', 'instant');
  const units = [
    [L('năm', 'years'), 31557600], [L('ngày', 'days'), 86400], [L('giờ', 'hours'), 3600], [L('phút', 'minutes'), 60], [L('giây', 'seconds'), 1],
  ];
  for (const [name, secs] of units) {
    if (seconds >= secs) {
      const v = seconds / secs;
      if (secs === 31557600 && v >= 1e6) {
        return `~${v.toExponential(1).replace('e+', ' × 10^')} ${name}`;
      }
      return `~${v < 10 ? v.toFixed(1) : Math.round(v).toLocaleString(locale())} ${name}`;
    }
  }
  return L('tức thì', 'instant');
}

export const PasswordGeneratorTool = {
  id: 'password-generator',
  get title() { return L('Tạo mật khẩu & Secret Key', 'Password & Secret Key Generator'); },
  get shortTitle() { return L('Tạo mật khẩu', 'Password Generator'); },
  get category() { return L('Trình tạo', 'Generators'); },
  icon: Icons.lock,
  get badge() { return L('Mới', 'New'); },
  get description() { return L('Tạo mật khẩu, API key và secret (hex / base64) an toàn mật mã, kèm phân tích entropy & độ mạnh.', 'Generate cryptographically secure passwords, API keys and secrets (hex / base64) with entropy & strength analysis.'); },
  tags: ['password', 'secret', 'key', 'api key', 'token', 'random', 'entropy', 'strength', 'mật khẩu', 'generator'],

  state: {
    mode: 'password', // 'password' | 'secret'
    length: 20,
    upper: true,
    lower: true,
    digits: true,
    symbols: true,
    excludeAmbiguous: false,
    requireEach: true,
    customSymbols: CHARSETS.symbols,
    quantity: 5,
    secretBytes: 32,
    secretFormat: 'hex', // 'hex' | 'base64' | 'base64url'
    secretPrefix: '',
    results: [],
  },

  init(container) {
    this.container = container;
    this.render();
    this.bindEvents();
    this.generate();
  },

  destroy() {},

  render() {
    const s = this.state;
    this.container.innerHTML = `
      <div class="flex flex-col h-full gap-3 overflow-hidden">
        <div class="bg-base-100 border border-base-content/10 rounded-xl px-3 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0 shadow-sm">
          <div class="tabs tabs-boxed bg-base-300/60 p-0.5 gap-0.5" id="pw-tabs">
            <button class="tab tab-xs sm:tab-sm font-medium ${s.mode === 'password' ? 'tab-active' : ''}" data-mode="password">${Icons.lock} ${L('Mật khẩu', 'Password')}</button>
            <button class="tab tab-xs sm:tab-sm font-medium ${s.mode === 'secret' ? 'tab-active' : ''}" data-mode="secret">${Icons.key} Secret / API Key</button>
          </div>
          <div class="flex items-center gap-1.5 ml-auto">
            <button class="btn btn-primary btn-xs sm:btn-sm gap-1.5 font-medium shadow-sm" id="pw-generate">
              ${Icons.refresh} <span>${L('Tạo mới', 'Generate')}</span>
            </button>
            <button class="btn btn-ghost btn-xs sm:btn-sm gap-1" id="pw-copy-all">
              ${Icons.copy} <span class="hidden sm:inline text-xs">${L('Copy tất cả', 'Copy all')}</span>
            </button>
          </div>
        </div>

        <div class="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1 min-h-0 overflow-y-auto lg:overflow-hidden">
          <!-- Config -->
          <div class="lg:col-span-4 card bg-base-100 border border-base-content/10 shadow-sm lg:overflow-y-auto p-4 flex flex-col gap-3.5">
            <div class="font-bold text-xs uppercase tracking-wider text-base-content/65 pb-1 border-b border-base-content/10">${L('Cấu hình', 'Settings')}</div>

            <div id="pw-config-password" class="flex flex-col gap-3.5 ${s.mode === 'password' ? '' : 'hidden'}">
              <div>
                <label class="label p-0 pb-1.5 flex justify-between text-xs font-semibold">
                  <span>${L('Độ dài', 'Length')}</span>
                  <input type="number" id="pw-length-num" min="4" max="256" value="${s.length}" class="input input-bordered input-xs w-16 font-mono text-right" />
                </label>
                <input type="range" id="pw-length" min="4" max="128" value="${Math.min(s.length, 128)}" class="range range-xs range-primary" />
              </div>

              <div class="space-y-1.5 bg-base-200/50 p-2.5 rounded-lg border border-base-content/5">
                ${[
                  ['upper', L('Chữ hoa (A-Z)', 'Uppercase (A-Z)')],
                  ['lower', L('Chữ thường (a-z)', 'Lowercase (a-z)')],
                  ['digits', L('Chữ số (0-9)', 'Digits (0-9)')],
                  ['symbols', L('Ký tự đặc biệt', 'Symbols')],
                ].map(([k, label]) => `
                  <label class="label cursor-pointer p-0 flex justify-between">
                    <span class="text-xs">${label}</span>
                    <input type="checkbox" data-opt="${k}" class="checkbox checkbox-xs checkbox-primary" ${s[k] ? 'checked' : ''} />
                  </label>`).join('')}
              </div>

              <div>
                <label class="label p-0 pb-1 text-xs text-base-content/80">${L('Tập ký tự đặc biệt', 'Symbol set')}</label>
                <input type="text" id="pw-custom-symbols" value="${escapeHtml(s.customSymbols)}" class="input input-bordered input-xs w-full font-code" spellcheck="false" />
              </div>

              <div class="space-y-1.5 bg-base-200/50 p-2.5 rounded-lg border border-base-content/5">
                <label class="label cursor-pointer p-0 flex justify-between">
                  <span class="text-xs">${L('Loại ký tự dễ nhầm', 'Exclude look-alikes')} (I l 1 O 0 o)</span>
                  <input type="checkbox" data-opt="excludeAmbiguous" class="checkbox checkbox-xs checkbox-primary" ${s.excludeAmbiguous ? 'checked' : ''} />
                </label>
                <label class="label cursor-pointer p-0 flex justify-between">
                  <span class="text-xs">${L('Bắt buộc có mỗi loại ≥ 1 ký tự', 'At least one of each selected type')}</span>
                  <input type="checkbox" data-opt="requireEach" class="checkbox checkbox-xs checkbox-primary" ${s.requireEach ? 'checked' : ''} />
                </label>
              </div>
            </div>

            <div id="pw-config-secret" class="flex flex-col gap-3.5 ${s.mode === 'secret' ? '' : 'hidden'}">
              <div>
                <label class="label p-0 pb-1.5 text-xs font-semibold">${L('Số byte ngẫu nhiên', 'Random bytes')}</label>
                <div class="join w-full" id="pw-bytes-group">
                  ${[16, 24, 32, 48, 64].map(n => `<button class="join-item btn btn-xs flex-1 ${s.secretBytes === n ? 'btn-active' : ''}" data-bytes="${n}">${n}</button>`).join('')}
                </div>
                <p class="text-xs text-base-content/65 mt-1">${L('32 byte = 256 bit — đủ cho HMAC-SHA256 / JWT HS256.', '32 bytes = 256 bits — enough for HMAC-SHA256 / JWT HS256.')}</p>
              </div>
              <div>
                <label class="label p-0 pb-1.5 text-xs font-semibold">${L('Định dạng', 'Format')}</label>
                <div class="join w-full" id="pw-format-group">
                  ${[['hex', 'Hex'], ['base64', 'Base64'], ['base64url', 'Base64URL']].map(([v, l]) => `<button class="join-item btn btn-xs flex-1 ${s.secretFormat === v ? 'btn-active' : ''}" data-format="${v}">${l}</button>`).join('')}
                </div>
              </div>
              <div>
                <label class="label p-0 pb-1 text-xs text-base-content/80">${L('Tiền tố (tùy chọn, vd: sk_live_)', 'Prefix (optional, e.g. sk_live_)')}</label>
                <input type="text" id="pw-prefix" value="${escapeHtml(s.secretPrefix)}" class="input input-bordered input-xs w-full font-code" spellcheck="false" placeholder="sk_" />
              </div>
            </div>

            <div>
              <label class="label p-0 pb-1.5 text-xs font-semibold">${L('Số lượng', 'Quantity')}</label>
              <div class="join w-full" id="pw-qty-group">
                ${[1, 5, 10, 25, 50].map(n => `<button class="join-item btn btn-xs flex-1 ${s.quantity === n ? 'btn-active' : ''}" data-qty="${n}">${n}</button>`).join('')}
              </div>
            </div>

            <div class="bg-base-200/50 p-3 rounded-lg border border-base-content/5 space-y-1.5">
              <div class="flex justify-between items-center text-xs">
                <span class="font-semibold">Entropy</span>
                <span id="pw-entropy" class="font-mono">–</span>
              </div>
              <progress id="pw-strength-bar" class="progress w-full h-1.5" value="0" max="100"></progress>
              <div class="flex justify-between items-center text-xs text-base-content/75">
                <span id="pw-strength-label">–</span>
                <span id="pw-crack">–</span>
              </div>
              <p class="text-[12px] text-base-content/55">${L('Ước tính brute-force offline ở 10 tỷ lần thử/giây.', 'Offline brute-force estimate at 10 billion guesses/second.')}</p>
            </div>
          </div>

          <!-- Results + checker -->
          <div class="lg:col-span-8 flex flex-col gap-3 min-h-0">
            <div class="card bg-base-100 border border-base-content/10 shadow-sm flex flex-col flex-1 min-h-[240px] overflow-hidden">
              <div class="px-3 py-2 bg-base-200/50 border-b border-base-content/10 flex items-center justify-between shrink-0">
                <span class="font-semibold text-xs">${L('Kết quả', 'Results')}</span>
                <span class="text-xs text-base-content/65">${L('Sinh bằng', 'Generated with')} <code class="font-mono">crypto.getRandomValues</code> — ${L('không rời khỏi trình duyệt', 'never leaves your browser')}</span>
              </div>
              <div id="pw-results" class="flex-1 overflow-y-auto p-2 space-y-1"></div>
            </div>

            <div class="card bg-base-100 border border-base-content/10 shadow-sm p-3 shrink-0">
              <div class="flex items-center gap-2 mb-2">
                <span class="font-semibold text-xs">${L('Kiểm tra độ mạnh mật khẩu có sẵn', 'Check an existing password')}</span>
              </div>
              <div class="join w-full">
                <input type="password" id="pw-check-input" class="input input-bordered input-sm join-item w-full font-code text-xs" placeholder="${L('Nhập mật khẩu để đánh giá...', 'Enter a password to rate...')}" autocomplete="off" spellcheck="false" />
                <button class="btn btn-sm join-item" id="pw-check-toggle" title="${L('Hiện / ẩn', 'Show / hide')}">${Icons.eye}</button>
              </div>
              <div id="pw-check-result" class="text-xs text-base-content/75 mt-2">${L('Đánh giá dựa trên độ dài và các nhóm ký tự xuất hiện; chỉ chạy cục bộ.', 'Rated by length and character groups used; runs locally only.')}</div>
            </div>
          </div>
        </div>
      </div>
    `;
  },

  bindEvents() {
    const $ = sel => this.container.querySelector(sel);
    const s = this.state;

    this.container.querySelectorAll('#pw-tabs [data-mode]').forEach(btn => {
      btn.addEventListener('click', () => {
        s.mode = btn.dataset.mode;
        this.container.querySelectorAll('#pw-tabs [data-mode]').forEach(b => b.classList.toggle('tab-active', b === btn));
        $('#pw-config-password').classList.toggle('hidden', s.mode !== 'password');
        $('#pw-config-secret').classList.toggle('hidden', s.mode !== 'secret');
        this.generate();
      });
    });

    const setLength = (v, fromSlider) => {
      const n = Math.max(4, Math.min(256, parseInt(v, 10) || 4));
      s.length = n;
      if (fromSlider) $('#pw-length-num').value = n;
      else $('#pw-length').value = Math.min(n, 128);
      this.generate();
    };
    $('#pw-length').addEventListener('input', e => setLength(e.target.value, true));
    $('#pw-length-num').addEventListener('change', e => {
      setLength(e.target.value, false);
      e.target.value = s.length;
    });

    this.container.querySelectorAll('[data-opt]').forEach(cb => {
      cb.addEventListener('change', () => {
        s[cb.dataset.opt] = cb.checked;
        this.generate();
      });
    });

    $('#pw-custom-symbols').addEventListener('input', e => {
      s.customSymbols = e.target.value;
      this.generate();
    });

    const bindGroup = (groupSel, attr, apply) => {
      const btns = this.container.querySelectorAll(`${groupSel} button`);
      btns.forEach(btn => btn.addEventListener('click', () => {
        btns.forEach(b => b.classList.toggle('btn-active', b === btn));
        apply(btn.dataset[attr]);
        this.generate();
      }));
    };
    bindGroup('#pw-qty-group', 'qty', v => { s.quantity = parseInt(v, 10); });
    bindGroup('#pw-bytes-group', 'bytes', v => { s.secretBytes = parseInt(v, 10); });
    bindGroup('#pw-format-group', 'format', v => { s.secretFormat = v; });

    $('#pw-prefix').addEventListener('input', e => {
      s.secretPrefix = e.target.value;
      this.generate();
    });

    $('#pw-generate').addEventListener('click', () => this.generate());

    $('#pw-copy-all').addEventListener('click', () => {
      if (!s.results.length) return;
      navigator.clipboard.writeText(s.results.join('\n'));
      showToast(L(`Đã sao chép ${s.results.length} kết quả`, `Copied ${s.results.length} results`), 'success');
    });

    $('#pw-results').addEventListener('click', e => {
      const btn = e.target.closest('[data-copy-idx]');
      if (!btn) return;
      const val = s.results[parseInt(btn.dataset.copyIdx, 10)];
      navigator.clipboard.writeText(val);
      showToast(L('Đã sao chép!', 'Copied!'), 'success', 1200);
    });

    const checkInput = $('#pw-check-input');
    checkInput.addEventListener('input', () => this.checkStrength(checkInput.value));
    $('#pw-check-toggle').addEventListener('click', () => {
      checkInput.type = checkInput.type === 'password' ? 'text' : 'password';
    });
  },

  buildPools() {
    const s = this.state;
    const filter = str => {
      let chars = Array.from(new Set(Array.from(str)));
      if (s.excludeAmbiguous) chars = chars.filter(c => !AMBIGUOUS.has(c));
      return chars;
    };
    const pools = [];
    if (s.upper) pools.push(filter(CHARSETS.upper));
    if (s.lower) pools.push(filter(CHARSETS.lower));
    if (s.digits) pools.push(filter(CHARSETS.digits));
    if (s.symbols) pools.push(filter(s.customSymbols));
    return pools.filter(p => p.length > 0);
  },

  generatePassword(pools) {
    const s = this.state;
    const all = Array.from(new Set(pools.flat()));
    const chars = [];
    if (s.requireEach && pools.length <= s.length) {
      pools.forEach(p => chars.push(p[randomInt(p.length)]));
    }
    while (chars.length < s.length) {
      chars.push(all[randomInt(all.length)]);
    }
    return secureShuffle(chars).join('');
  },

  generateSecret() {
    const s = this.state;
    const bytes = new Uint8Array(s.secretBytes);
    crypto.getRandomValues(bytes);
    let out;
    if (s.secretFormat === 'hex') out = bytesToHex(bytes);
    else out = bytesToBase64(bytes, s.secretFormat === 'base64url');
    return s.secretPrefix + out;
  },

  generate() {
    const s = this.state;
    let bits = 0;
    s.results = [];

    if (s.mode === 'password') {
      const pools = this.buildPools();
      if (!pools.length) {
        this.renderResults(L('Hãy chọn ít nhất một nhóm ký tự.', 'Select at least one character group.'));
        this.updateStrength(0);
        return;
      }
      const poolSize = new Set(pools.flat()).size;
      bits = s.length * Math.log2(poolSize);
      for (let i = 0; i < s.quantity; i++) s.results.push(this.generatePassword(pools));
    } else {
      bits = s.secretBytes * 8;
      for (let i = 0; i < s.quantity; i++) s.results.push(this.generateSecret());
    }

    this.updateStrength(bits);
    this.renderResults();
  },

  updateStrength(bits) {
    const $ = sel => this.container.querySelector(sel);
    const st = strengthOf(bits);
    $('#pw-entropy').textContent = bits ? `${bits.toFixed(1)} bit` : '–';
    const bar = $('#pw-strength-bar');
    bar.value = bits ? st.pct : 0;
    bar.className = `progress w-full h-1.5 ${st.cls}`;
    $('#pw-strength-label').innerHTML = bits ? `<span class="badge badge-xs ${st.badge}">${st.label}</span>` : '–';
    $('#pw-crack').textContent = bits ? `${L('Thời gian bẻ', 'Time to crack')}: ${crackTime(bits)}` : '–';
  },

  renderResults(emptyMsg) {
    const el = this.container.querySelector('#pw-results');
    if (emptyMsg || !this.state.results.length) {
      el.innerHTML = `<div class="p-6 text-center text-xs text-base-content/65">${escapeHtml(emptyMsg || L('Chưa có kết quả', 'No results yet'))}</div>`;
      return;
    }
    el.innerHTML = this.state.results.map((r, i) => `
      <div class="group flex items-center gap-2 px-2.5 py-1.5 rounded-lg hover:bg-base-200 transition-colors">
        <span class="text-[12px] text-base-content/45 font-mono w-5 text-right shrink-0">${i + 1}</span>
        <code class="flex-1 font-code text-xs break-all select-all">${escapeHtml(r)}</code>
        <button class="btn btn-ghost btn-xs btn-square opacity-60 group-hover:opacity-100" data-copy-idx="${i}" title="Copy">${Icons.copy}</button>
      </div>
    `).join('');
  },

  checkStrength(pw) {
    const el = this.container.querySelector('#pw-check-result');
    if (!pw) {
      el.innerHTML = L('Đánh giá dựa trên độ dài và các nhóm ký tự xuất hiện; chỉ chạy cục bộ.', 'Rated by length and character groups used; runs locally only.');
      return;
    }
    let pool = 0;
    const groups = [];
    if (/[a-z]/.test(pw)) { pool += 26; groups.push('a-z'); }
    if (/[A-Z]/.test(pw)) { pool += 26; groups.push('A-Z'); }
    if (/[0-9]/.test(pw)) { pool += 10; groups.push('0-9'); }
    if (/[^a-zA-Z0-9]/.test(pw)) { pool += 33; groups.push(L('ký tự đặc biệt', 'symbols')); }
    const len = Array.from(pw).length;
    let bits = len * Math.log2(Math.max(pool, 1));

    const warnings = [];
    if (/(.)\1{2,}/.test(pw)) { warnings.push(L('có ký tự lặp liên tiếp', 'repeated characters')); bits *= 0.8; }
    if (/(0123|1234|2345|3456|4567|5678|6789|abcd|bcde|qwer|asdf|zxcv)/i.test(pw)) { warnings.push(L('có chuỗi tuần tự / bàn phím', 'sequential / keyboard pattern')); bits *= 0.75; }
    if (/^(password|matkhau|admin|123456|qwerty|iloveyou|letmein)/i.test(pw)) { warnings.push(L('bắt đầu bằng mật khẩu phổ biến', 'starts with a common password')); bits *= 0.4; }
    if (len < 8) warnings.push(L('ngắn hơn 8 ký tự', 'shorter than 8 characters'));

    const st = strengthOf(bits);
    el.innerHTML = `
      <div class="flex flex-wrap items-center gap-2">
        <span class="badge badge-sm ${st.badge}">${st.label}</span>
        <span class="font-mono">~${bits.toFixed(0)} bit</span>
        <span>· ${len} ${L('ký tự', 'chars')} · ${escapeHtml(groups.join(', '))}</span>
        <span>· ${L('bẻ', 'crack')}: ${crackTime(bits)}</span>
      </div>
      ${warnings.length ? `<div class="text-warning mt-1">⚠ ${escapeHtml(warnings.join('; '))}</div>` : ''}
    `;
  },
};
