import { Icons } from '../core/icons.js';
import { L } from '../core/i18n.js';
import { showToast, escapeHtml } from '../core/toast.js';

/* ---------------------------------------------------------------------------
 * Color math. Internal representation: { r, g, b } in 0..255 (float), a in 0..1
 * ------------------------------------------------------------------------- */

const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
const num = (x, d = 2) => String(+(+x).toFixed(d));

const toLinear = c => {
  c /= 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
};
const fromLinear = c => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

function rgbToOklab({ r, g, b }) {
  const lr = toLinear(r), lg = toLinear(g), lb = toLinear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return {
    L: 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s,
    a: 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
    b: 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s,
  };
}

function oklabToRgb(L, a, b) {
  const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
  const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
  const s = Math.pow(L - 0.0894841775 * a - 1.2914855480 * b, 3);
  return {
    r: fromLinear(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: fromLinear(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: fromLinear(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s),
  };
}

function rgbToOklch(rgb) {
  const { L, a, b } = rgbToOklab(rgb);
  const C = Math.sqrt(a * a + b * b);
  let H = Math.atan2(b, a) * 180 / Math.PI;
  if (H < 0) H += 360;
  return { L, C, H: C < 1e-4 ? 0 : H };
}

const inGamut = ({ r, g, b }) => [r, g, b].every(c => c >= -0.5 && c <= 255.5);

// OKLCH -> sRGB, reducing chroma until the color fits in the sRGB gamut
function oklchToRgbMapped(L, C, H) {
  const hr = H * Math.PI / 180;
  const conv = c => oklabToRgb(L, c * Math.cos(hr), c * Math.sin(hr));
  let rgb = conv(C);
  if (inGamut(rgb)) return clampRgb(rgb);
  let lo = 0, hi = C;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (inGamut(conv(mid))) lo = mid; else hi = mid;
  }
  return clampRgb(conv(lo));
}

const clampRgb = ({ r, g, b }) => ({ r: clamp(r, 0, 255), g: clamp(g, 0, 255), b: clamp(b, 0, 255) });

function rgbToHsl({ r, g, b }) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0, s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return { h, s: s * 100, l: l * 100 };
}

function hslToRgb(h, s, l) {
  s /= 100; l /= 100;
  h = ((h % 360) + 360) % 360;
  const k = n => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return { r: f(0) * 255, g: f(8) * 255, b: f(4) * 255 };
}

function rgbToHwb(rgb) {
  const { h } = rgbToHsl(rgb);
  const w = Math.min(rgb.r, rgb.g, rgb.b) / 255;
  const bl = 1 - Math.max(rgb.r, rgb.g, rgb.b) / 255;
  return { h, w: w * 100, b: bl * 100 };
}

function hwbToRgb(h, w, b) {
  w /= 100; b /= 100;
  if (w + b >= 1) {
    const gray = (w / (w + b)) * 255;
    return { r: gray, g: gray, b: gray };
  }
  const base = hslToRgb(h, 100, 50);
  const f = c => (c / 255) * (1 - w - b) * 255 + w * 255;
  return { r: f(base.r), g: f(base.g), b: f(base.b) };
}

function rgbToCmyk({ r, g, b }) {
  r /= 255; g /= 255; b /= 255;
  const k = 1 - Math.max(r, g, b);
  if (k >= 1) return { c: 0, m: 0, y: 0, k: 100 };
  return {
    c: (1 - r - k) / (1 - k) * 100,
    m: (1 - g - k) / (1 - k) * 100,
    y: (1 - b - k) / (1 - k) * 100,
    k: k * 100,
  };
}

function luminance({ r, g, b }) {
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(c1, c2) {
  const l1 = luminance(c1), l2 = luminance(c2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

const hex2 = n => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, '0');

function toHex(c, withAlpha = c.a < 1) {
  return '#' + hex2(c.r) + hex2(c.g) + hex2(c.b) + (withAlpha ? hex2(c.a * 255) : '');
}

/* --------------------------- Parsing ------------------------------------- */

function parseNumber(tok, pctScale = 1) {
  if (tok === 'none') return 0;
  const v = parseFloat(tok);
  if (Number.isNaN(v)) throw new Error(`${L('Giá trị không hợp lệ', 'Invalid value')}: ${tok}`);
  return tok.endsWith('%') ? v * pctScale / 100 : v;
}

function parseHue(tok) {
  if (tok === 'none') return 0;
  const v = parseFloat(tok);
  if (Number.isNaN(v)) throw new Error(`${L('Hue không hợp lệ', 'Invalid hue')}: ${tok}`);
  if (tok.endsWith('turn')) return v * 360;
  if (tok.endsWith('grad')) return v * 0.9;
  if (tok.endsWith('rad')) return v * 180 / Math.PI;
  return v;
}

function parseAlpha(tok) {
  if (tok === undefined) return 1;
  return clamp(parseNumber(tok, 1), 0, 1);
}

let probeCtx = null;
function normalizeViaCanvas(input) {
  if (!probeCtx) probeCtx = document.createElement('canvas').getContext('2d');
  const sentinel = '#010203';
  probeCtx.fillStyle = sentinel;
  probeCtx.fillStyle = input;
  const out = probeCtx.fillStyle;
  if (out === sentinel && input.toLowerCase() !== sentinel) return null;
  return out;
}

function parseColor(input, allowCanvas = true) {
  const str = String(input).trim().toLowerCase();
  if (!str) throw new Error(L('Chưa nhập màu', 'No color entered'));

  const hexMatch = str.match(/^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/);
  if (hexMatch) {
    let h = hexMatch[1];
    if (h.length <= 4) h = h.split('').map(c => c + c).join('');
    return {
      r: parseInt(h.slice(0, 2), 16),
      g: parseInt(h.slice(2, 4), 16),
      b: parseInt(h.slice(4, 6), 16),
      a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1,
    };
  }

  const fn = str.match(/^([a-z]+)\((.*)\)$/);
  if (fn) {
    const name = fn[1];
    const [mainPart, alphaPart] = fn[2].split('/');
    const args = mainPart.trim().split(/[\s,]+/).filter(Boolean);
    let alphaTok = alphaPart?.trim();
    const expect = name === 'cmyk' ? 4 : 3;
    if (args.length === expect + 1 && alphaTok === undefined) alphaTok = args.pop();
    if (args.length !== expect) throw new Error(L(`${name}() cần ${expect} tham số`, `${name}() needs ${expect} arguments`));
    const a = parseAlpha(alphaTok);

    switch (name) {
      case 'rgb':
      case 'rgba': {
        const [r, g, b] = args.map(t => parseNumber(t, 255));
        return { ...clampRgb({ r, g, b }), a };
      }
      case 'hsl':
      case 'hsla':
        return { ...hslToRgb(parseHue(args[0]), parseNumber(args[1], 100), parseNumber(args[2], 100)), a };
      case 'hwb':
        return { ...hwbToRgb(parseHue(args[0]), parseNumber(args[1], 100), parseNumber(args[2], 100)), a };
      case 'oklch': {
        const L = args[0].endsWith('%') ? parseFloat(args[0]) / 100 : parseNumber(args[0]);
        const C = parseNumber(args[1], 0.4);
        return { ...oklchToRgbMapped(L, C, parseHue(args[2])), a };
      }
      case 'oklab': {
        const L = args[0].endsWith('%') ? parseFloat(args[0]) / 100 : parseNumber(args[0]);
        return { ...clampRgb(oklabToRgb(L, parseNumber(args[1], 0.4), parseNumber(args[2], 0.4))), a };
      }
      case 'cmyk': {
        const [c, m, y, k] = args.map(t => {
          const v = parseFloat(t);
          return t.endsWith('%') || v > 1 ? v / 100 : v;
        });
        return { r: 255 * (1 - c) * (1 - k), g: 255 * (1 - m) * (1 - k), b: 255 * (1 - y) * (1 - k), a };
      }
      default:
        break;
    }
  }

  // Android / Flutter style 0xAARRGGBB
  const argb = str.match(/^0x([0-9a-f]{8})$/);
  if (argb) {
    const h = argb[1];
    return { r: parseInt(h.slice(2, 4), 16), g: parseInt(h.slice(4, 6), 16), b: parseInt(h.slice(6, 8), 16), a: parseInt(h.slice(0, 2), 16) / 255 };
  }

  // Named colors & anything else the browser understands
  if (allowCanvas && /^[a-z]+$/.test(str)) {
    const normalized = normalizeViaCanvas(str);
    if (normalized) return parseColor(normalized, false);
  }
  throw new Error(L('Không nhận diện được định dạng màu', 'Unrecognized color format'));
}

/* --------------------------- Tool ---------------------------------------- */

const CHECKER = 'background-image: conic-gradient(#d4d4d4 25%, #fff 0 50%, #d4d4d4 0 75%, #fff 0); background-size: 14px 14px;';
const SHADE_STEPS = [
  [50, 0.975], [100, 0.94], [200, 0.88], [300, 0.8], [400, 0.71], [500, 0.62],
  [600, 0.53], [700, 0.45], [800, 0.38], [900, 0.31], [950, 0.23],
];
const WHITE = { r: 255, g: 255, b: 255, a: 1 };
const BLACK = { r: 0, g: 0, b: 0, a: 1 };

export const ColorConverterTool = {
  id: 'color-converter',
  get title() { return L('Chuyển đổi màu', 'Color Converter'); },
  get shortTitle() { return L('Chuyển đổi màu', 'Color Converter'); },
  get category() { return L('Chuyển đổi', 'Converters'); },
  icon: Icons.palette,
  get badge() { return L('Mới', 'New'); },
  get description() { return L('Đổi mã màu giữa HEX, RGB, HSL, OKLCH…; tạo bảng sắc độ kiểu Tailwind và kiểm tra độ tương phản chữ/nền (WCAG).', 'Convert colors between HEX, RGB, HSL, OKLCH…; build Tailwind-style shade scales and check text/background contrast (WCAG).'); },
  tags: ['color', 'colour', 'hex', 'rgb', 'hsl', 'oklch', 'oklab', 'cmyk', 'palette', 'contrast', 'wcag', 'tailwind', 'màu', 'bảng màu'],

  state: {
    tab: 'convert', // 'convert' | 'palette' | 'contrast'
    color: { r: 59, g: 130, b: 246, a: 1 },
    bg: { r: 255, g: 255, b: 255, a: 1 },
  },

  init(container) {
    this.container = container;
    this.render();
    this.bindEvents();
    this.update(null);
  },

  destroy() {},

  render() {
    const s = this.state;
    const tabBtn = (id, label) => `<button class="tab tab-xs sm:tab-sm font-medium ${s.tab === id ? 'tab-active' : ''}" data-tab="${id}">${label}</button>`;
    this.container.innerHTML = `
      <div class="flex flex-col h-full gap-3 overflow-hidden">
        <div class="bg-base-100 border border-base-content/10 rounded-xl px-3 py-2 flex flex-wrap items-center gap-2 shrink-0 shadow-sm">
          <div class="tabs tabs-boxed bg-base-300/60 p-0.5 gap-0.5" id="cc-tabs">
            ${tabBtn('convert', L('Đổi mã màu', 'Convert'))}
            ${tabBtn('palette', L('Bảng màu', 'Palette'))}
            ${tabBtn('contrast', L('Độ tương phản', 'Contrast'))}
          </div>
        </div>

        <!-- Shared color input -->
        <div class="card bg-base-100 border border-base-content/10 shadow-sm p-3 shrink-0">
          <div class="flex flex-wrap items-center gap-3">
            <label class="relative w-11 h-11 rounded-xl overflow-hidden border border-base-content/20 cursor-pointer shrink-0" style="${CHECKER}" title="${L('Bấm để chọn màu', 'Click to pick a color')}">
              <span id="cc-swatch" class="absolute inset-0"></span>
              <input type="color" id="cc-picker" class="absolute inset-0 opacity-0 cursor-pointer" />
            </label>
            <div class="flex-1 min-w-[200px]">
              <input type="text" id="cc-input" class="input input-bordered input-sm w-full font-code" spellcheck="false" autocomplete="off"
                placeholder="${L('Dán mã màu bất kỳ', 'Paste any color')}: #3b82f6, rgb(59 130 246), hsl(…), oklch(…), red…" />
              <div id="cc-error" class="text-error text-xs mt-1 hidden"></div>
            </div>
            <div class="flex items-center gap-2 w-full sm:w-auto">
              <span class="text-xs text-base-content/75 whitespace-nowrap">${L('Độ trong suốt', 'Opacity')}</span>
              <input type="range" id="cc-alpha" min="0" max="100" value="100" class="range range-xs range-primary w-full sm:w-28" />
              <span id="cc-alpha-label" class="font-mono text-xs w-9 text-right">100%</span>
            </div>
            <button class="btn btn-sm btn-ghost gap-1 shrink-0" id="cc-random" title="${L('Màu ngẫu nhiên', 'Random color')}">${Icons.refresh} <span class="text-xs">${L('Ngẫu nhiên', 'Random')}</span></button>
          </div>
        </div>

        <div class="flex-1 min-h-0 overflow-y-auto">
          <!-- ===================== Convert ===================== -->
          <div id="cc-view-convert" class="grid grid-cols-1 lg:grid-cols-12 gap-3 ${s.tab === 'convert' ? '' : 'hidden'}">
            <div class="lg:col-span-4 card bg-base-100 border border-base-content/10 shadow-sm overflow-hidden">
              <div class="h-40 lg:h-full min-h-[160px] relative" style="${CHECKER}">
                <div id="cc-preview" class="absolute inset-0 flex flex-col justify-end p-4 gap-0.5">
                  <span id="cc-preview-label" class="font-code text-lg font-bold"></span>
                  <span id="cc-preview-hint" class="text-xs font-medium opacity-80"></span>
                </div>
              </div>
            </div>
            <div class="lg:col-span-8 flex flex-col gap-3">
              <div class="card bg-base-100 border border-base-content/10 shadow-sm overflow-hidden">
                <div class="px-3 py-2 bg-base-200/50 border-b border-base-content/10 flex items-center justify-between">
                  <span class="font-semibold text-xs">${L('Dùng trong CSS', 'For CSS')}</span>
                  <span class="text-xs text-base-content/65">${L('Bấm vào dòng để copy', 'Click a row to copy')}</span>
                </div>
                <div id="cc-formats-css" class="p-1.5 flex flex-col"></div>
              </div>
              <div class="card bg-base-100 border border-base-content/10 shadow-sm overflow-hidden">
                <div class="px-3 py-2 bg-base-200/50 border-b border-base-content/10">
                  <span class="font-semibold text-xs">${L('Dùng ở nơi khác', 'Other platforms')}</span>
                </div>
                <div id="cc-formats-other" class="p-1.5 flex flex-col"></div>
              </div>
            </div>
          </div>

          <!-- ===================== Palette ===================== -->
          <div id="cc-view-palette" class="flex flex-col gap-3 ${s.tab === 'palette' ? '' : 'hidden'}">
            <div class="card bg-base-100 border border-base-content/10 shadow-sm p-4">
              <div class="flex flex-wrap items-start justify-between gap-2 mb-3">
                <div>
                  <div class="font-semibold text-xs">${L('Các sắc độ từ sáng đến tối', 'Shades from light to dark')}</div>
                  <div class="text-xs text-base-content/65">${L('Đánh số 50 → 950 giống Tailwind. Thường dùng 500 làm màu chính, 50–100 làm nền nhạt, 700–900 cho chữ / hover.', 'Numbered 50 → 950 like Tailwind. Typically 500 is the main color, 50–100 for light backgrounds, 700–900 for text / hover.')}</div>
                </div>
                <button class="btn btn-ghost btn-xs gap-1" id="cc-copy-palette">${Icons.copy} ${L('Copy dạng CSS variables', 'Copy as CSS variables')}</button>
              </div>
              <div id="cc-shades" class="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-11 gap-1.5"></div>
              <div class="text-xs text-base-content/55 mt-2">${L('Bấm vào một ô để chọn màu đó.', 'Click a swatch to select that color.')}</div>
            </div>

            <div class="card bg-base-100 border border-base-content/10 shadow-sm p-4">
              <div class="font-semibold text-xs">${L('Màu đi kèm hợp với màu này', 'Colors that go well with this one')}</div>
              <div class="text-xs text-base-content/65 mb-3">${L('Gợi ý phối màu dựa trên vòng màu, giữ nguyên độ sáng.', 'Color harmonies based on the color wheel, keeping the same lightness.')}</div>
              <div id="cc-harmonies" class="grid grid-cols-1 sm:grid-cols-2 gap-3"></div>
            </div>
          </div>

          <!-- ===================== Contrast ===================== -->
          <div id="cc-view-contrast" class="flex flex-col gap-3 ${s.tab === 'contrast' ? '' : 'hidden'}">
            <div class="card bg-base-100 border border-base-content/10 shadow-sm p-4">
              <div class="text-xs text-base-content/75 mb-3">
                ${L('Kiểm tra chữ có đủ dễ đọc trên nền không, theo chuẩn WCAG. <b>Màu chữ</b> là màu bạn đang chọn ở trên.', 'Check whether text is readable on a background, per WCAG. The <b>text color</b> is the color selected above.')}
              </div>
              <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div class="flex flex-col gap-3">
                  <div>
                    <label class="text-xs font-semibold">${L('Màu nền', 'Background')}</label>
                    <div class="flex gap-2 mt-1">
                      <label class="relative w-9 h-9 rounded-lg overflow-hidden border border-base-content/20 cursor-pointer shrink-0">
                        <span id="cc-bg-swatch" class="absolute inset-0"></span>
                        <input type="color" id="cc-bg-picker" class="absolute inset-0 opacity-0 cursor-pointer" />
                      </label>
                      <input type="text" id="cc-bg-input" class="input input-bordered input-sm w-full font-code text-xs" value="#ffffff" spellcheck="false" />
                      <button class="btn btn-sm btn-ghost gap-1 shrink-0" id="cc-swap" title="${L('Đổi màu chữ và màu nền cho nhau', 'Swap text and background colors')}">${Icons.swap} ${L('Đảo', 'Swap')}</button>
                    </div>
                  </div>

                  <div class="flex items-center gap-3">
                    <div>
                      <div class="text-xs text-base-content/75">${L('Tỉ lệ tương phản', 'Contrast ratio')}</div>
                      <div><span id="cc-ratio" class="text-3xl font-bold font-mono">–</span><span class="text-sm text-base-content/65"> : 1</span></div>
                    </div>
                    <div id="cc-verdict" class="text-xs"></div>
                  </div>

                  <div id="cc-badges" class="flex flex-col gap-1.5 text-xs"></div>
                </div>
                <div id="cc-contrast-preview" class="rounded-xl border border-base-content/10 p-5 flex flex-col justify-center gap-2 min-h-[180px]">
                  <div class="text-2xl font-bold">${L('Tiêu đề lớn', 'Large heading')}</div>
                  <div class="text-sm">${L('Đoạn văn bản thường cỡ 14px. Đọc thử xem có thoải mái không', 'Regular 14px body text. Check whether it is comfortable to read')} — The quick brown fox jumps over the lazy dog.</div>
                  <div class="text-xs">${L('Chữ nhỏ', 'Small text')} 12px · 0123456789</div>
                  <div><span class="inline-block border rounded-md px-3 py-1 text-sm font-semibold" style="border-color: currentColor">${L('Nút bấm', 'Button')}</span></div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  },

  bindEvents() {
    const $ = sel => this.container.querySelector(sel);
    const s = this.state;

    this.container.querySelectorAll('#cc-tabs [data-tab]').forEach(btn => {
      btn.addEventListener('click', () => {
        s.tab = btn.dataset.tab;
        this.container.querySelectorAll('#cc-tabs [data-tab]').forEach(b => b.classList.toggle('tab-active', b === btn));
        ['convert', 'palette', 'contrast'].forEach(t => $(`#cc-view-${t}`).classList.toggle('hidden', t !== s.tab));
      });
    });

    $('#cc-input').addEventListener('input', e => {
      try {
        s.color = parseColor(e.target.value);
        this.setError('');
        this.update('input');
      } catch (err) {
        this.setError(err.message);
      }
    });

    $('#cc-picker').addEventListener('input', e => {
      s.color = { ...parseColor(e.target.value), a: s.color.a };
      this.setError('');
      this.update('picker');
    });

    $('#cc-alpha').addEventListener('input', e => {
      s.color = { ...s.color, a: parseInt(e.target.value, 10) / 100 };
      this.update('alpha');
    });

    $('#cc-random').addEventListener('click', () => {
      s.color = { ...oklchToRgbMapped(0.55 + Math.random() * 0.25, 0.08 + Math.random() * 0.14, Math.random() * 360), a: 1 };
      this.setError('');
      this.update(null);
    });

    const copyRow = e => {
      const row = e.target.closest('[data-copy]');
      if (!row) return;
      navigator.clipboard.writeText(row.dataset.copy);
      showToast(`${L('Đã copy', 'Copied')}: ${row.dataset.copy}`, 'success', 1400);
    };
    $('#cc-formats-css').addEventListener('click', copyRow);
    $('#cc-formats-other').addEventListener('click', copyRow);

    const pickSwatch = e => {
      const sw = e.target.closest('[data-hex]');
      if (!sw) return;
      s.color = { ...parseColor(sw.dataset.hex), a: s.color.a };
      this.setError('');
      this.update(null);
      showToast(`${L('Đã chọn', 'Selected')} ${sw.dataset.hex}`, 'info', 1000);
    };
    $('#cc-shades').addEventListener('click', pickSwatch);
    $('#cc-harmonies').addEventListener('click', pickSwatch);

    $('#cc-copy-palette').addEventListener('click', () => {
      const css = this.shades().map(([step, c]) => `  --color-primary-${step}: ${toHex(c, false)};`).join('\n');
      navigator.clipboard.writeText(`:root {\n${css}\n}`);
      showToast(L('Đã copy bảng màu dạng CSS variables', 'Palette copied as CSS variables'), 'success');
    });

    $('#cc-bg-input').addEventListener('input', e => {
      try {
        s.bg = parseColor(e.target.value);
        e.target.classList.remove('input-error');
        this.renderContrast();
      } catch {
        e.target.classList.add('input-error');
      }
    });
    $('#cc-bg-picker').addEventListener('input', e => {
      s.bg = parseColor(e.target.value);
      $('#cc-bg-input').value = e.target.value;
      $('#cc-bg-input').classList.remove('input-error');
      this.renderContrast();
    });
    $('#cc-swap').addEventListener('click', () => {
      const fg = s.color;
      s.color = { ...s.bg };
      s.bg = { ...fg, a: 1 };
      $('#cc-bg-input').value = toHex(s.bg, false);
      this.update(null);
    });
  },

  setError(msg) {
    const el = this.container.querySelector('#cc-error');
    el.textContent = msg;
    el.classList.toggle('hidden', !msg);
    this.container.querySelector('#cc-input').classList.toggle('input-error', !!msg);
  },

  // Returns [label, value, hint, group]
  formats(c) {
    const r = Math.round(c.r), g = Math.round(c.g), b = Math.round(c.b);
    const hasA = c.a < 1;
    const aStr = num(c.a, 3);
    const alphaSuffix = hasA ? ` / ${aStr}` : '';
    const hsl = rgbToHsl(c);
    const hwb = rgbToHwb(c);
    const lab = rgbToOklab(c);
    const lch = rgbToOklch(c);
    const cmyk = rgbToCmyk(c);
    const hex = toHex(c);
    const argb = '0x' + `${hex2(c.a * 255)}${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}`.toUpperCase();
    return [
      ['HEX', hex, L('Phổ biến nhất', 'Most common'), 'css'],
      ['RGB', hasA ? `rgba(${r}, ${g}, ${b}, ${aStr})` : `rgb(${r}, ${g}, ${b})`, L('Đỏ, xanh lá, xanh dương (0–255)', 'Red, green, blue (0–255)'), 'css'],
      ['HSL', hasA ? `hsla(${num(hsl.h, 1)}, ${num(hsl.s, 1)}%, ${num(hsl.l, 1)}%, ${aStr})` : `hsl(${num(hsl.h, 1)}, ${num(hsl.s, 1)}%, ${num(hsl.l, 1)}%)`, L('Sắc độ, độ bão hòa, độ sáng — dễ chỉnh tay', 'Hue, saturation, lightness — easy to tweak by hand'), 'css'],
      ['OKLCH', `oklch(${num(lch.L * 100, 2)}% ${num(lch.C, 4)} ${num(lch.H, 2)}${alphaSuffix})`, L('CSS hiện đại, chỉnh sáng/tối đều mắt hơn HSL', 'Modern CSS, more perceptually even than HSL'), 'css'],
      ['Tailwind', `bg-[${hex}]`, L('Class màu tùy ý (đổi bg- thành text-, border-…)', 'Arbitrary color class (swap bg- for text-, border-…)'), 'other'],
      ['Android / Flutter', argb, L('Color(0xAARRGGBB) — alpha đứng đầu', 'Color(0xAARRGGBB) — alpha first'), 'other'],
      [L('Số thực 0–1', 'Floats 0–1'), `${num(c.r / 255, 4)}, ${num(c.g / 255, 4)}, ${num(c.b / 255, 4)}, ${num(c.a, 4)}`, 'Swift UIColor, Unity, shader (r, g, b, a)', 'other'],
      ['CMYK', `cmyk(${num(cmyk.c, 1)}%, ${num(cmyk.m, 1)}%, ${num(cmyk.y, 1)}%, ${num(cmyk.k, 1)}%)`, L('Dùng cho in ấn (gần đúng)', 'For print (approximate)'), 'other'],
      ['HWB', `hwb(${num(hsl.h, 1)} ${num(hwb.w, 1)}% ${num(hwb.b, 1)}%${alphaSuffix})`, L('Sắc độ + pha trắng + pha đen', 'Hue + whiteness + blackness'), 'other'],
      ['OKLAB', `oklab(${num(lab.L * 100, 2)}% ${num(lab.a, 4)} ${num(lab.b, 4)}${alphaSuffix})`, L('Không gian màu đồng đều theo cảm nhận', 'Perceptually uniform color space'), 'other'],
    ];
  },

  shades() {
    const { C, H } = rgbToOklch(this.state.color);
    return SHADE_STEPS.map(([step, L]) => {
      // Taper chroma toward the very light / very dark ends
      const taper = 1 - Math.pow(Math.abs(L - 0.6) / 0.4, 2) * 0.55;
      return [step, { ...oklchToRgbMapped(L, C * Math.max(taper, 0.2), H), a: 1 }];
    });
  },

  harmonies() {
    const { L: lightness, C, H } = rgbToOklch(this.state.color);
    const at = dh => ({ ...oklchToRgbMapped(lightness, C, (H + dh + 360) % 360), a: 1 });
    const base = { ...this.state.color, a: 1 };
    return [
      [L('Màu đối lập', 'Complementary'), L('Nằm đối diện trên vòng màu — tương phản mạnh, hợp làm nút CTA', 'Opposite on the color wheel — strong contrast, great for CTA buttons'), [base, at(180)]],
      [L('Màu cạnh nhau', 'Analogous'), L('Các màu gần nhau — hài hòa, êm mắt', 'Neighboring colors — harmonious and calm'), [at(-30), base, at(30)]],
      [L('Bộ ba', 'Triadic'), L('Ba màu cách đều nhau — sinh động, cân bằng', 'Three evenly spaced colors — vivid and balanced'), [base, at(120), at(240)]],
      [L('Đối lập lệch', 'Split complementary'), L('Giống màu đối lập nhưng dịu hơn', 'Like complementary, but softer'), [base, at(150), at(210)]],
    ];
  },

  textOn(c) {
    return contrastRatio(c, BLACK) >= contrastRatio(c, WHITE) ? BLACK : WHITE;
  },

  update(source) {
    const $ = sel => this.container.querySelector(sel);
    const c = this.state.color;
    const hex = toHex(c);
    const rgba = `rgba(${c.r}, ${c.g}, ${c.b}, ${c.a})`;

    if (source !== 'input') $('#cc-input').value = hex;
    if (source !== 'picker') $('#cc-picker').value = toHex(c, false);
    if (source !== 'alpha') $('#cc-alpha').value = Math.round(c.a * 100);
    $('#cc-alpha-label').textContent = `${Math.round(c.a * 100)}%`;
    $('#cc-swatch').style.background = rgba;

    const preview = $('#cc-preview');
    preview.style.backgroundColor = rgba;
    const txt = this.textOn(c);
    preview.style.color = c.a < 0.5 ? '#000' : toHex(txt, false);
    $('#cc-preview-label').textContent = hex.toUpperCase();
    $('#cc-preview-hint').textContent = (txt === BLACK ? L('Chữ đen sẽ dễ đọc trên màu này', 'Black text reads well on this color') : L('Chữ trắng sẽ dễ đọc trên màu này', 'White text reads well on this color'));

    const row = ([label, val, hint]) => `
      <button class="flex items-center gap-3 px-2.5 py-2 rounded-lg hover:bg-base-200 text-left transition-colors group" data-copy="${escapeHtml(val)}">
        <div class="w-32 sm:w-40 shrink-0">
          <div class="text-xs font-semibold">${label}</div>
          <div class="text-[12px] text-base-content/65 leading-tight">${hint}</div>
        </div>
        <code class="flex-1 font-code text-xs break-all">${escapeHtml(val)}</code>
        <span class="opacity-30 group-hover:opacity-80 shrink-0">${Icons.copy}</span>
      </button>`;
    const all = this.formats(c);
    $('#cc-formats-css').innerHTML = all.filter(f => f[3] === 'css').map(row).join('');
    $('#cc-formats-other').innerHTML = all.filter(f => f[3] === 'other').map(row).join('');

    $('#cc-shades').innerHTML = this.shades().map(([step, sc]) => {
      const h = toHex(sc, false);
      return `
        <button data-hex="${h}" class="rounded-lg h-16 flex flex-col items-center justify-end pb-1.5 border border-base-content/10 hover:scale-105 transition-transform" style="background:${h};color:${toHex(this.textOn(sc), false)}" title="${step}: ${h}">
          <span class="text-xs font-bold">${step}</span>
          <span class="text-[11px] font-mono opacity-80">${h}</span>
        </button>`;
    }).join('');

    $('#cc-harmonies').innerHTML = this.harmonies().map(([name, hint, colors]) => `
      <div class="bg-base-200/50 rounded-lg p-3 border border-base-content/5">
        <div class="text-xs font-semibold">${name}</div>
        <div class="text-xs text-base-content/65 mb-2">${hint}</div>
        <div class="flex gap-1.5">
          ${colors.map(hc => {
            const h = toHex(hc, false);
            return `<button data-hex="${h}" class="flex-1 h-12 rounded-md border border-base-content/10 hover:scale-105 transition-transform flex items-end justify-center pb-1" style="background:${h};color:${toHex(this.textOn(hc), false)}" title="${h}"><span class="text-[11px] font-mono opacity-80">${h}</span></button>`;
          }).join('')}
        </div>
      </div>`).join('');

    this.renderContrast();
  },

  renderContrast() {
    const $ = sel => this.container.querySelector(sel);
    const { color, bg } = this.state;
    const ratio = contrastRatio(color, bg);
    $('#cc-ratio').textContent = num(ratio, 2);
    $('#cc-bg-swatch').style.background = toHex(bg, false);
    $('#cc-bg-picker').value = toHex(bg, false);

    let verdict;
    if (ratio >= 7) verdict = ['badge-success', L('Rất dễ đọc', 'Excellent')];
    else if (ratio >= 4.5) verdict = ['badge-success', L('Đạt chuẩn', 'Good')];
    else if (ratio >= 3) verdict = ['badge-warning', L('Chỉ ổn với chữ to', 'Large text only')];
    else verdict = ['badge-error', L('Khó đọc', 'Poor')];
    $('#cc-verdict').innerHTML = `<span class="badge ${verdict[0]} badge-md font-semibold">${verdict[1]}</span>`;

    const checks = [
      [L('Chữ thường', 'Normal text'), L('mức tối thiểu (AA)', 'minimum (AA)'), 4.5],
      [L('Chữ to ≥ 24px hoặc đậm ≥ 18.66px', 'Large text ≥ 24px or bold ≥ 18.66px'), L('mức tối thiểu (AA)', 'minimum (AA)'), 3],
      [L('Chữ thường', 'Normal text'), L('mức cao (AAA)', 'enhanced (AAA)'), 7],
      [L('Chữ to', 'Large text'), L('mức cao (AAA)', 'enhanced (AAA)'), 4.5],
    ];
    $('#cc-badges').innerHTML = checks.map(([what, level, min]) => {
      const pass = ratio >= min;
      return `<div class="flex items-center justify-between gap-2 rounded-lg px-3 py-1.5 ${pass ? 'bg-success/10' : 'bg-error/10'}">
        <span>${what} <span class="text-base-content/65">— ${level}, ${L('cần', 'needs')} ≥ ${min}</span></span>
        <span class="font-bold ${pass ? 'text-success' : 'text-error'}">${pass ? L('✓ Đạt', '✓ Pass') : L('✗ Chưa đạt', '✗ Fail')}</span>
      </div>`;
    }).join('');

    const prev = $('#cc-contrast-preview');
    prev.style.background = toHex(bg, false);
    prev.style.color = toHex(color, false);
  },
};
