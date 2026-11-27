import { Icons } from '../core/icons.js';
import { L } from '../core/i18n.js';
import { showToast, escapeHtml } from '../core/toast.js';

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';
const PREFIXES = { 2: /^0b/i, 8: /^0o/i, 16: /^0x/i };
const baseName = (b) => ({
  2: L('Nhị phân', 'Binary'), 8: L('Bát phân', 'Octal'), 10: L('Thập phân', 'Decimal'), 16: L('Thập lục phân', 'Hexadecimal'),
})[b];

// Parse an integer string in any base 2..36 into a BigInt. Throws on invalid input.
function parseBig(raw, base) {
  let str = String(raw).trim().replace(/[\s_,']/g, '');
  if (!str) return null;
  let neg = false;
  if (str[0] === '-' || str[0] === '+') {
    neg = str[0] === '-';
    str = str.slice(1);
  }
  if (PREFIXES[base]) str = str.replace(PREFIXES[base], '');
  if (!str) throw new Error(L('Thiếu chữ số', 'Missing digits'));
  const b = BigInt(base);
  let result = 0n;
  for (const ch of str.toLowerCase()) {
    const d = DIGITS.indexOf(ch);
    if (d < 0 || d >= base) throw new Error(L(`Ký tự "${ch}" không hợp lệ trong hệ ${baseName(base) ? baseName(base).toLowerCase() : base}`, `Character "${ch}" is not valid in ${baseName(base) ? baseName(base).toLowerCase() : 'base ' + base}`));
    result = result * b + BigInt(d);
  }
  return neg ? -result : result;
}

// Detect the base of a typed number: 0x/0b/0o prefixes, else hex if it has a-f, else decimal
function detectBase(raw) {
  const body = String(raw).trim().replace(/[\s_,']/g, '').replace(/^[-+]/, '');
  if (/^0x/i.test(body)) return 16;
  if (/^0b/i.test(body)) return 2;
  if (/^0o/i.test(body)) return 8;
  if (/[a-f]/i.test(body)) return 16;
  return 10;
}

function parseAuto(raw) {
  return parseBig(raw, detectBase(raw));
}

function groupDigits(str, size, sep) {
  const neg = str.startsWith('-');
  const body = neg ? str.slice(1) : str;
  const out = [];
  for (let i = body.length; i > 0; i -= size) {
    out.unshift(body.slice(Math.max(0, i - size), i));
  }
  return (neg ? '-' : '') + out.join(sep);
}

const bitLength = v => {
  const abs = v < 0n ? -v : v;
  return abs === 0n ? 1 : abs.toString(2).length;
};

const RESULTS = [
  { base: 10, get name() { return L('Thập phân', 'Decimal'); }, en: 'Decimal', group: 3, sep: ',' },
  { base: 16, get name() { return L('Thập lục phân', 'Hexadecimal'); }, en: 'Hex', group: 4, sep: ' ' },
  { base: 2, get name() { return L('Nhị phân', 'Binary'); }, en: 'Binary', group: 4, sep: ' ' },
  { base: 8, get name() { return L('Bát phân', 'Octal'); }, en: 'Octal', group: 3, sep: ' ' },
];

const WIDTHS = [
  [8, '8-bit', 'byte'],
  [16, '16-bit', 'short'],
  [32, '32-bit', 'int'],
  [64, '64-bit', 'long'],
];

const OPS = {
  and: { label: 'AND', sym: '&', get desc() { return L('Bit kết quả = 1 khi <b>cả A và B</b> đều là 1. Hay dùng để lọc lấy một số bit (mask).', 'Result bit = 1 when <b>both A and B</b> are 1. Commonly used to mask out bits.'); } },
  or: { label: 'OR', sym: '|', get desc() { return L('Bit kết quả = 1 khi <b>A hoặc B</b> là 1. Hay dùng để bật thêm bit / gộp flag.', 'Result bit = 1 when <b>A or B</b> is 1. Commonly used to set bits / combine flags.'); } },
  xor: { label: 'XOR', sym: '^', get desc() { return L('Bit kết quả = 1 khi A và B <b>khác nhau</b>. Hay dùng để đảo bit hoặc so sánh.', 'Result bit = 1 when A and B <b>differ</b>. Commonly used to toggle bits or compare.'); } },
  not: { label: 'NOT', sym: '~', get desc() { return L('Đảo tất cả bit của A (0 ↔ 1) trong độ rộng bit đang dùng. Không cần B.', 'Flips every bit of A (0 ↔ 1) within the current bit width. B is not used.'); } },
  shl: { get label() { return L('Dịch trái', 'Shift left'); }, sym: '<<', get desc() { return L('Dời các bit của A sang trái B vị trí — tương đương <b>A × 2^B</b>.', 'Shifts the bits of A left by B positions — same as <b>A × 2^B</b>.'); } },
  shr: { get label() { return L('Dịch phải', 'Shift right'); }, sym: '>>', get desc() { return L('Dời các bit của A sang phải B vị trí — tương đương <b>A ÷ 2^B</b> (bỏ phần dư).', 'Shifts the bits of A right by B positions — same as <b>A ÷ 2^B</b> (remainder dropped).'); } },
};

export const NumberBaseConverterTool = {
  id: 'number-base-converter',
  get title() { return L('Chuyển đổi hệ cơ số', 'Number Base Converter'); },
  get shortTitle() { return L('Hệ cơ số', 'Number Base'); },
  get category() { return L('Chuyển đổi', 'Converters'); },
  icon: Icons.binary,
  get badge() { return L('Mới', 'New'); },
  get description() { return L('Đổi số giữa thập phân, hex, nhị phân, bát phân và hệ bất kỳ; xem từng bit và thử các phép toán bit.', 'Convert numbers between decimal, hex, binary, octal and any base; inspect individual bits and try bitwise operations.'); },
  tags: ['binary', 'hex', 'octal', 'decimal', 'base', 'radix', 'bitwise', 'two\'s complement', 'bigint', 'converter', 'hệ cơ số', 'nhị phân', 'thập lục phân'],

  state: {
    tab: 'convert', // 'convert' | 'bits' | 'calc'
    input: '255',
    inputBase: 'auto', // 'auto' | 2 | 8 | 10 | 16
    value: 255n,
    customBase: 36,
    grouped: true,
    upper: true,
    width: 32,
    calcA: '12',
    calcB: '10',
    calcOp: 'and',
  },

  init(container) {
    this.container = container;
    this.render();
    this.bindEvents();
    this.parseInput();
    this.calculate();
  },

  destroy() {},

  render() {
    const s = this.state;
    const tabBtn = (id, label) => `<button class="tab tab-xs sm:tab-sm font-medium ${s.tab === id ? 'tab-active' : ''}" data-tab="${id}">${label}</button>`;
    this.container.innerHTML = `
      <div class="flex flex-col h-full gap-3 overflow-hidden">
        <div class="bg-base-100 border border-base-content/10 rounded-xl px-3 py-2 flex flex-wrap items-center gap-2 shrink-0 shadow-sm">
          <div class="tabs tabs-boxed bg-base-300/60 p-0.5 gap-0.5" id="nb-tabs">
            ${tabBtn('convert', L('Đổi hệ cơ số', 'Convert'))}
            ${tabBtn('bits', L('Xem từng bit', 'Bit view'))}
            ${tabBtn('calc', L('Phép toán bit', 'Bitwise ops'))}
          </div>
        </div>

        <div class="flex-1 min-h-0 overflow-y-auto">
          <!-- ======================= Convert ======================= -->
          <div id="nb-view-convert" class="flex flex-col gap-3 ${s.tab === 'convert' ? '' : 'hidden'}">
            <div class="card bg-base-100 border border-base-content/10 shadow-sm p-4 flex flex-col gap-3">
              <label class="text-xs font-semibold" for="nb-input">${L('Nhập số cần đổi', 'Number to convert')}</label>
              <div class="flex gap-2">
                <input type="text" id="nb-input" value="${escapeHtml(s.input)}" class="input input-bordered w-full font-code text-base" placeholder="${L('vd', 'e.g.')}: 255, 0xFF, 0b1111, -42..." spellcheck="false" autocomplete="off" />
                <button class="btn btn-ghost btn-square text-error" id="nb-clear" title="${L('Xóa', 'Clear')}">${Icons.trash}</button>
              </div>

              <div class="flex flex-wrap items-center gap-2">
                <span class="text-xs text-base-content/75">${L('Số này đang ở hệ', 'Input base')}:</span>
                <div class="join" id="nb-input-base">
                  ${[['auto', L('Tự nhận', 'Auto')], [10, L('Thập phân', 'Decimal')], [16, 'Hex'], [2, L('Nhị phân', 'Binary')], [8, L('Bát phân', 'Octal')]]
                    .map(([v, l]) => `<button class="join-item btn btn-xs ${String(s.inputBase) === String(v) ? 'btn-primary' : ''}" data-base="${v}">${l}</button>`).join('')}
                </div>
              </div>
              <div id="nb-detect" class="text-xs text-base-content/65"></div>
              <div id="nb-error" class="text-error text-xs hidden"></div>
            </div>

            <div class="flex flex-wrap items-center justify-between gap-2 px-1">
              <span class="text-xs font-semibold">${L('Kết quả', 'Results')}</span>
              <div class="flex items-center gap-4 text-xs">
                <label class="label cursor-pointer gap-1.5 p-0">
                  <input type="checkbox" id="nb-grouped" class="checkbox checkbox-xs checkbox-primary" ${s.grouped ? 'checked' : ''} />
                  <span>${L('Tách nhóm cho dễ đọc', 'Group digits')}</span>
                </label>
                <label class="label cursor-pointer gap-1.5 p-0">
                  <input type="checkbox" id="nb-upper" class="checkbox checkbox-xs checkbox-primary" ${s.upper ? 'checked' : ''} />
                  <span>${L('Hex viết hoa', 'Uppercase hex')}</span>
                </label>
              </div>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-3" id="nb-results">
              ${RESULTS.map(r => `
                <div class="card bg-base-100 border border-base-content/10 shadow-sm p-3 flex flex-col gap-1.5">
                  <div class="flex items-center justify-between gap-2">
                    <div>
                      <span class="font-semibold text-xs">${r.name}</span>
                      <span class="text-xs text-base-content/65">· ${L(`${r.en} · hệ ${r.base}`, `base ${r.base}`)}</span>
                    </div>
                    <button class="btn btn-ghost btn-xs gap-1" data-copy-base="${r.base}">${Icons.copy} Copy</button>
                  </div>
                  <code id="nb-out-${r.base}" class="font-code text-sm break-all min-h-[1.5rem]"></code>
                </div>`).join('')}
              <div class="card bg-base-100 border border-base-content/10 shadow-sm p-3 flex flex-col gap-1.5 md:col-span-2">
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2">
                    <span class="font-semibold text-xs">${L('Hệ khác', 'Other base')}</span>
                    <select id="nb-custom-base" class="select select-bordered select-xs text-xs">
                      ${Array.from({ length: 35 }, (_, i) => i + 2).filter(b => ![2, 8, 10, 16].includes(b))
                        .map(b => `<option value="${b}" ${s.customBase === b ? 'selected' : ''}>${L('Hệ', 'Base')} ${b}${b === 36 ? ' (0-9, a-z)' : ''}</option>`).join('')}
                    </select>
                  </div>
                  <button class="btn btn-ghost btn-xs gap-1" data-copy-base="custom">${Icons.copy} Copy</button>
                </div>
                <code id="nb-out-custom" class="font-code text-sm break-all min-h-[1.5rem]"></code>
              </div>
            </div>

            <div id="nb-info" class="text-xs text-base-content/75 px-1"></div>
          </div>

          <!-- ======================= Bits ======================= -->
          <div id="nb-view-bits" class="flex flex-col gap-3 ${s.tab === 'bits' ? '' : 'hidden'}">
            <div class="card bg-base-100 border border-base-content/10 shadow-sm p-4 flex flex-col gap-3">
              <div class="text-xs text-base-content/80">
                ${L('Xem số', 'See how')} <b id="nb-bits-value" class="font-code"></b> ${L('được lưu trong bộ nhớ thế nào với kiểu số nguyên.', 'is stored in memory as an integer type.')}
                <span class="text-base-content/65">${L('Bấm vào một ô để đổi bit 0 ↔ 1. Ô màu tím là <b>bit dấu</b> (quyết định âm/dương với kiểu có dấu).', 'Click a cell to flip the bit 0 ↔ 1. The purple cell is the <b>sign bit</b> (decides the sign for signed types).')}</span>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-xs text-base-content/75">${L('Kiểu dữ liệu', 'Data type')}:</span>
                <div class="join" id="nb-width-group">
                  ${WIDTHS.map(([w, l, t]) => `<button class="join-item btn btn-xs ${s.width === w ? 'btn-primary' : ''}" data-width="${w}">${l} <span class="opacity-60 font-normal">(${t})</span></button>`).join('')}
                </div>
              </div>
              <div id="nb-bits" class="overflow-x-auto py-1"></div>
              <div id="nb-width-info" class="grid grid-cols-1 sm:grid-cols-2 gap-2"></div>
              <div id="nb-overflow" class="text-warning text-xs hidden"></div>
            </div>
          </div>

          <!-- ======================= Calculator ======================= -->
          <div id="nb-view-calc" class="flex flex-col gap-3 ${s.tab === 'calc' ? '' : 'hidden'}">
            <div class="card bg-base-100 border border-base-content/10 shadow-sm p-4 flex flex-col gap-3">
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label class="label p-0 pb-1 text-xs font-semibold">${L('Số A', 'Number A')}</label>
                  <input type="text" id="nb-calc-a" value="${escapeHtml(s.calcA)}" class="input input-bordered input-sm w-full font-code" placeholder="${L('vd', 'e.g.')}: 12, 0xFF, 0b1010" spellcheck="false" />
                </div>
                <div id="nb-calc-b-wrap">
                  <label class="label p-0 pb-1 text-xs font-semibold">${L('Số B', 'Number B')}</label>
                  <input type="text" id="nb-calc-b" value="${escapeHtml(s.calcB)}" class="input input-bordered input-sm w-full font-code" placeholder="${L('vd', 'e.g.')}: 10, 0x0F" spellcheck="false" />
                </div>
              </div>
              <div>
                <label class="label p-0 pb-1 text-xs font-semibold">${L('Phép toán', 'Operation')}</label>
                <div class="flex flex-wrap gap-1.5" id="nb-op-group">
                  ${Object.entries(OPS).map(([k, o]) => `<button class="btn btn-sm ${s.calcOp === k ? 'btn-primary' : 'btn-outline border-base-content/20'}" data-op="${k}"><span class="font-mono">${o.sym}</span> ${o.label}</button>`).join('')}
                </div>
                <p id="nb-op-desc" class="text-xs text-base-content/75 mt-2"></p>
              </div>
            </div>

            <div class="card bg-base-100 border border-base-content/10 shadow-sm p-4">
              <div class="font-semibold text-xs mb-2">${L('Tính từng bit', 'Bit by bit')}</div>
              <div id="nb-calc-columns" class="overflow-x-auto"></div>
              <div id="nb-calc-result" class="mt-3 grid grid-cols-1 sm:grid-cols-3 gap-2"></div>
            </div>
          </div>
        </div>
      </div>
    `;
  },

  bindEvents() {
    const $ = sel => this.container.querySelector(sel);
    const s = this.state;

    this.container.querySelectorAll('#nb-tabs [data-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        s.tab = btn.dataset.tab;
        this.container.querySelectorAll('#nb-tabs [data-tab]').forEach(b => b.classList.toggle('tab-active', b === btn));
        ['convert', 'bits', 'calc'].forEach(t => $(`#nb-view-${t}`).classList.toggle('hidden', t !== s.tab));
        if (s.tab === 'bits') this.renderBits();
      });
    });

    $('#nb-input').addEventListener('input', e => {
      s.input = e.target.value;
      this.parseInput();
    });

    const baseBtns = this.container.querySelectorAll('#nb-input-base button');
    baseBtns.forEach(btn => btn.addEventListener('click', () => {
      baseBtns.forEach(b => b.classList.toggle('btn-primary', b === btn));
      s.inputBase = btn.dataset.base === 'auto' ? 'auto' : parseInt(btn.dataset.base, 10);
      this.parseInput();
    }));

    $('#nb-clear').addEventListener('click', () => {
      s.input = '';
      $('#nb-input').value = '';
      this.parseInput();
      $('#nb-input').focus();
    });

    $('#nb-grouped').addEventListener('change', e => { s.grouped = e.target.checked; this.renderResults(); });
    $('#nb-upper').addEventListener('change', e => { s.upper = e.target.checked; this.renderResults(); this.calculate(); });
    $('#nb-custom-base').addEventListener('change', e => { s.customBase = parseInt(e.target.value, 10); this.renderResults(); });

    this.container.querySelectorAll('[data-copy-base]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (s.value === null) return;
        const key = btn.dataset.copyBase;
        const text = key === 'custom' ? s.value.toString(s.customBase) : this.fmt(s.value, parseInt(key, 10), false);
        navigator.clipboard.writeText(text);
        showToast(`${L('Đã copy', 'Copied')}: ${text.length > 40 ? text.slice(0, 40) + '…' : text}`, 'success', 1400);
      });
    });

    const widthBtns = this.container.querySelectorAll('#nb-width-group button');
    widthBtns.forEach(btn => btn.addEventListener('click', () => {
      widthBtns.forEach(b => b.classList.toggle('btn-primary', b === btn));
      s.width = parseInt(btn.dataset.width, 10);
      this.renderBits();
    }));

    $('#nb-bits').addEventListener('click', e => {
      const bit = e.target.closest('[data-bit]');
      if (!bit) return;
      const W = BigInt(s.width);
      const mod = 1n << W;
      const current = s.value ?? 0n;
      const unsigned = ((current % mod) + mod) % mod;
      const toggled = unsigned ^ (1n << BigInt(bit.dataset.bit));
      // If the user is working with a negative number, keep reading it as signed
      s.value = current < 0n && (toggled & (1n << (W - 1n))) ? toggled - mod : toggled;
      this.syncInputFromValue();
      this.renderResults();
      this.renderBits();
    });

    $('#nb-calc-a').addEventListener('input', () => this.calculate());
    $('#nb-calc-b').addEventListener('input', () => this.calculate());
    const opBtns = this.container.querySelectorAll('#nb-op-group button');
    opBtns.forEach(btn => btn.addEventListener('click', () => {
      opBtns.forEach(b => {
        const on = b === btn;
        b.classList.toggle('btn-primary', on);
        b.classList.toggle('btn-outline', !on);
        b.classList.toggle('border-base-content/20', !on);
      });
      s.calcOp = btn.dataset.op;
      this.calculate();
    }));
  },

  // Write the current value back into the main input (decimal) after editing bits
  syncInputFromValue() {
    const s = this.state;
    s.input = s.value === null ? '' : s.value.toString(10);
    s.inputBase = 'auto';
    const input = this.container.querySelector('#nb-input');
    input.value = s.input;
    input.classList.remove('input-error');
    this.container.querySelectorAll('#nb-input-base button').forEach(b => b.classList.toggle('btn-primary', b.dataset.base === 'auto'));
    this.container.querySelector('#nb-detect').textContent = '';
  },

  parseInput() {
    const s = this.state;
    const $ = sel => this.container.querySelector(sel);
    const input = $('#nb-input');
    const err = $('#nb-error');
    const detect = $('#nb-detect');
    const base = s.inputBase === 'auto' ? detectBase(s.input) : s.inputBase;

    if (s.inputBase === 'auto' && s.input.trim()) {
      detect.innerHTML = L(`Đã nhận là <b>${baseName(base)}</b>. <span class="opacity-70">(0x… = hex, 0b… = nhị phân, 0o… = bát phân, có chữ a–f = hex, còn lại = thập phân)</span>`, `Detected as <b>${baseName(base)}</b>. <span class="opacity-70">(0x… = hex, 0b… = binary, 0o… = octal, letters a–f = hex, otherwise decimal)</span>`);
    } else {
      detect.textContent = '';
    }

    try {
      s.value = parseBig(s.input, base);
      input.classList.remove('input-error');
      err.classList.add('hidden');
    } catch (e) {
      input.classList.add('input-error');
      err.textContent = e.message;
      err.classList.remove('hidden');
      return;
    }
    this.renderResults();
    if (s.tab === 'bits') this.renderBits();
  },

  fmt(v, base, grouped = this.state.grouped) {
    let str = v.toString(base);
    if (base === 16 && this.state.upper) str = str.toUpperCase();
    if (!grouped) return str;
    const r = RESULTS.find(x => x.base === base);
    return r ? groupDigits(str, r.group, r.sep) : str;
  },

  renderResults() {
    const s = this.state;
    const $ = sel => this.container.querySelector(sel);
    for (const r of RESULTS) {
      $(`#nb-out-${r.base}`).textContent = s.value === null ? '—' : this.fmt(s.value, r.base);
    }
    $('#nb-out-custom').textContent = s.value === null ? '—' : s.value.toString(s.customBase);

    const info = $('#nb-info');
    if (s.value === null) {
      info.textContent = '';
      return;
    }
    const bits = bitLength(s.value);
    const fits = WIDTHS.find(([w]) => (s.value >= 0n ? s.value < (1n << BigInt(w)) : s.value >= -(1n << BigInt(w - 1))));
    info.innerHTML = L(`Cần <b>${bits} bit</b> (${Math.ceil(bits / 8)} byte) để biểu diễn số này${fits ? ` · vừa với kiểu <b>${fits[1]}</b> (${fits[2]})` : ' · lớn hơn cả 64-bit'}.`, `Needs <b>${bits} bits</b> (${Math.ceil(bits / 8)} bytes)${fits ? ` · fits in <b>${fits[1]}</b> (${fits[2]})` : ' · larger than 64-bit'}.`);
  },

  renderBits() {
    const s = this.state;
    const $ = sel => this.container.querySelector(sel);
    const W = s.width;
    const Wn = BigInt(W);
    const mod = 1n << Wn;
    const v = s.value ?? 0n;
    const unsigned = ((v % mod) + mod) % mod;
    const bin = unsigned.toString(2).padStart(W, '0');

    $('#nb-bits-value').textContent = s.value === null ? '0' : s.value.toString(10);

    let html = '<div class="flex flex-wrap gap-x-3 gap-y-3 font-mono">';
    for (let byte = 0; byte < W / 8; byte++) {
      html += '<div class="flex flex-col items-start gap-0.5"><div class="flex gap-0.5">';
      for (let j = 0; j < 8; j++) {
        const pos = byte * 8 + j;
        const bitIndex = W - 1 - pos;
        const on = bin[pos] === '1';
        const isSign = bitIndex === W - 1;
        const cls = on
          ? (isSign ? 'bg-secondary text-secondary-content' : 'bg-primary text-primary-content')
          : (isSign ? 'bg-secondary/15 text-base-content/65 ring-1 ring-secondary/40' : 'bg-base-300 text-base-content/55 hover:bg-base-content/20');
        html += `<button data-bit="${bitIndex}" title="${L('Bit số', 'Bit')} ${bitIndex}${isSign ? L(' (bit dấu)', ' (sign bit)') : ''} = ${2n ** BigInt(bitIndex)}" class="w-7 h-8 rounded text-xs font-semibold transition-colors ${cls}">${on ? 1 : 0}</button>`;
      }
      html += `</div><span class="text-[12px] text-base-content/55 pl-0.5">bit ${W - 1 - byte * 8} → ${W - 8 - byte * 8}</span></div>`;
    }
    html += '</div>';
    $('#nb-bits').innerHTML = html;

    const signed = unsigned >= (1n << (Wn - 1n)) ? unsigned - mod : unsigned;
    const hexPad = unsigned.toString(16).padStart(W / 4, '0');
    const type = WIDTHS.find(([w]) => w === W)[2];
    const card = (title, value, hint) => `
      <div class="bg-base-200/50 rounded-lg px-3 py-2 border border-base-content/5">
        <div class="text-xs text-base-content/75">${title}</div>
        <div class="font-code text-sm break-all">${escapeHtml(value)}</div>
        ${hint ? `<div class="text-[12px] text-base-content/55">${hint}</div>` : ''}
      </div>`;
    $('#nb-width-info').innerHTML =
      card(L(`Đọc như số <b>không dấu</b> (unsigned ${type})`, `As <b>unsigned</b> ${type}`), unsigned.toString(10), `${L('Phạm vi', 'Range')} 0 … ${mod - 1n}`) +
      card(L(`Đọc như số <b>có dấu</b> (signed ${type})`, `As <b>signed</b> ${type}`), signed.toString(10), `${L('Phạm vi', 'Range')} ${-(1n << (Wn - 1n))} … ${(1n << (Wn - 1n)) - 1n}`) +
      card(L('Hex đầy đủ', 'Full hex'), '0x' + (s.upper ? hexPad.toUpperCase() : hexPad), `${W / 8} byte`) +
      card(L('Nhị phân đầy đủ', 'Full binary'), groupDigits(bin, 4, ' '), '');

    const overflow = s.value !== null && (v >= mod || v < -(1n << (Wn - 1n)));
    const of = $('#nb-overflow');
    of.classList.toggle('hidden', !overflow);
    of.textContent = overflow ? L(`⚠ Số ${v} không vừa ${W}-bit — các bit cao hơn đã bị cắt bỏ (giống hiện tượng tràn số trong code).`, `⚠ ${v} does not fit in ${W} bits — the higher bits were truncated (like integer overflow in code).`) : '';
  },

  calculate() {
    const s = this.state;
    const $ = sel => this.container.querySelector(sel);
    s.calcA = $('#nb-calc-a').value;
    s.calcB = $('#nb-calc-b').value;
    const op = OPS[s.calcOp];
    const unary = s.calcOp === 'not';
    $('#nb-calc-b-wrap').classList.toggle('opacity-40', unary);
    $('#nb-calc-b').disabled = unary;
    $('#nb-op-desc').innerHTML = op.desc;

    const cols = $('#nb-calc-columns');
    const out = $('#nb-calc-result');
    let a, b, r;
    try {
      a = parseAuto(s.calcA);
      b = unary ? 0n : parseAuto(s.calcB);
      if (a === null || b === null) {
        cols.innerHTML = `<span class="text-xs text-base-content/55">${L('Nhập A và B để xem kết quả.', 'Enter A and B to see the result.')}</span>`;
        out.innerHTML = '';
        return;
      }
      if ((s.calcOp === 'shl' || s.calcOp === 'shr') && (b < 0n || b > 1024n)) {
        throw new Error(L('Số vị trí dịch (B) phải trong khoảng 0 … 1024', 'Shift amount (B) must be between 0 … 1024'));
      }
    } catch (err) {
      cols.innerHTML = `<span class="text-xs text-error">${escapeHtml(err.message)}</span>`;
      out.innerHTML = '';
      return;
    }

    // Pick the smallest common integer width that fits the operands
    const need = Math.max(bitLength(a) + (a < 0n ? 1 : 0), bitLength(b) + (b < 0n ? 1 : 0));
    const preW = [8, 16, 32, 64].find(w => w >= need) || Math.ceil(need / 8) * 8;
    const mask = (1n << BigInt(preW)) - 1n;

    switch (s.calcOp) {
      case 'and': r = a & b; break;
      case 'or': r = a | b; break;
      case 'xor': r = a ^ b; break;
      case 'not': r = ~a & mask; break;
      case 'shl': r = a << b; break;
      case 'shr': r = a >> b; break;
      default: r = 0n;
    }

    const needR = bitLength(r) + (r < 0n ? 1 : 0);
    const W = Math.max(preW, [8, 16, 32, 64].find(w => w >= needR) || Math.ceil(needR / 8) * 8);
    const modW = 1n << BigInt(W);
    const toBin = v => groupDigits((((v % modW) + modW) % modW).toString(2).padStart(W, '0'), 4, ' ');

    const rows = [['A', '', a]];
    if (!unary) rows.push(['B', op.sym, b]);
    const line = (name, sym, v, strong) => `
      <tr class="${strong ? 'font-bold text-primary' : ''}">
        <td class="pr-3 text-base-content/65 font-sans text-xs">${name}</td>
        <td class="pr-2 text-right w-6">${escapeHtml(sym)}</td>
        <td class="pr-4 tracking-wider">${toBin(v)}</td>
        <td class="text-base-content/65 text-xs">= ${v.toString(10)}</td>
      </tr>`;
    cols.innerHTML = `
      <table class="font-code text-sm whitespace-nowrap">
        <tbody>
          ${unary ? line('A', '~', a) : rows.map(([n, sym, v]) => line(n, sym, v)).join('')}
          <tr><td></td><td></td><td colspan="2"><div class="border-t border-base-content/30 my-1"></div></td></tr>
          ${line(L('Kết quả', 'Result'), '=', r, true)}
        </tbody>
      </table>
      <div class="text-[12px] text-base-content/55 mt-1">${L(`Hiển thị trên ${W} bit`, `Shown with ${W} bits`)}${(a < 0n || b < 0n || r < 0n) ? L(' (số âm ở dạng bù 2)', " (negatives in two's complement)") : ''}.</div>`;

    const hex = (r < 0n ? '-0x' : '0x') + this.fmt(r < 0n ? -r : r, 16, false);
    const results = [[L('Thập phân', 'Decimal'), r.toString(10)], ['Hex', hex], [L('Nhị phân', 'Binary'), (r < 0n ? '-' : '') + (r < 0n ? -r : r).toString(2)]];
    out.innerHTML = results.map(([k, v]) => `
      <div class="bg-base-200/50 rounded-lg px-3 py-2 border border-base-content/5 flex items-center gap-2 min-w-0">
        <div class="min-w-0 flex-1">
          <div class="text-xs text-base-content/75">${k}</div>
          <code class="font-code text-sm break-all">${escapeHtml(v)}</code>
        </div>
        <button class="btn btn-ghost btn-xs btn-square shrink-0" data-calc-copy="${escapeHtml(v)}" title="Copy">${Icons.copy}</button>
      </div>`).join('');
    out.querySelectorAll('[data-calc-copy]').forEach(btn => btn.addEventListener('click', () => {
      navigator.clipboard.writeText(btn.dataset.calcCopy);
      showToast(L('Đã sao chép!', 'Copied!'), 'success', 1200);
    }));
  },
};
