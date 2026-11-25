import { Icons } from '../core/icons.js';
import { showToast, escapeHtml } from '../core/toast.js';
import { JWT_ALGS, generateJwtKey, signJwt } from '../core/jwt-crypto.js';

const GROUPS = [
  ['HMAC — 1 secret dùng chung', ['HS256', 'HS384', 'HS512']],
  ['RSA — cặp private / public key', ['RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512']],
  ['Elliptic Curve — key ngắn hơn RSA', ['ES256', 'ES384', 'ES512']],
  ['EdDSA', ['EdDSA']],
];

/**
 * "Sinh Key" panel embedded inside the JWT Debugger tool.
 * mount(container, { onOpenInDebugger(token, keyMaterial) })
 */
export const JwtKeyGenerator = {
  state: {
    alg: 'RS256',
    modulusLength: 2048,
    kid: '',
    view: 'pem', // 'pem' | 'jwk'
    result: null,
    sampleToken: '',
  },

  mount(container, { onOpenInDebugger } = {}) {
    this.container = container;
    this.onOpenInDebugger = onOpenInDebugger;
    this.render();
    this.bindEvents();
    this.generate();
  },

  render() {
    const s = this.state;
    this.container.innerHTML = `
      <div class="grid grid-cols-1 lg:grid-cols-12 gap-3 h-full overflow-y-auto lg:overflow-hidden">
        <!-- Config -->
        <div class="lg:col-span-4 card bg-base-100 border border-base-content/10 shadow-sm lg:overflow-y-auto p-4 flex flex-col gap-3.5">
          <div class="font-bold text-xs uppercase tracking-wider text-base-content/50 pb-1 border-b border-base-content/10">Cấu hình key</div>

          <div>
            <label class="label p-0 pb-1.5 text-xs font-semibold">Thuật toán ký (alg)</label>
            <select id="kg-alg" class="select select-bordered select-sm w-full text-xs font-mono">
              ${GROUPS.map(([label, algs]) => `
                <optgroup label="${label}">
                  ${algs.map(a => `<option value="${a}" ${s.alg === a ? 'selected' : ''}>${a}</option>`).join('')}
                </optgroup>`).join('')}
            </select>
            <p id="kg-alg-desc" class="text-[11px] text-base-content/60 mt-1.5"></p>
          </div>

          <div id="kg-rsa-size-wrap">
            <label class="label p-0 pb-1.5 text-xs font-semibold">Độ dài RSA key</label>
            <div class="join w-full" id="kg-rsa-size">
              ${[2048, 3072, 4096].map(n => `<button class="join-item btn btn-xs flex-1 ${s.modulusLength === n ? 'btn-active' : ''}" data-size="${n}">${n} bit</button>`).join('')}
            </div>
            <p class="text-[11px] text-base-content/50 mt-1">2048 là đủ dùng; 4096 sinh chậm hơn vài giây.</p>
          </div>

          <div>
            <label class="label p-0 pb-1 text-xs font-semibold">Key ID (kid)</label>
            <input type="text" id="kg-kid" value="${escapeHtml(s.kid)}" class="input input-bordered input-sm w-full text-xs font-code" placeholder="Để trống = tự tính (JWK thumbprint)" spellcheck="false" />
          </div>

          <button class="btn btn-primary btn-sm gap-1.5" id="kg-generate">${Icons.refresh} Sinh key mới</button>

          <div class="bg-base-200/50 rounded-lg p-3 border border-base-content/5 text-[11px] text-base-content/70 space-y-1.5">
            <div class="font-semibold text-base-content">Nên chọn gì?</div>
            <div><b>HS256</b>: 1 service vừa tạo vừa kiểm tra token. Đơn giản nhất.</div>
            <div><b>RS256 / ES256</b>: auth server giữ private key để ký, các service khác chỉ cần public key (JWKS) để kiểm tra.</div>
            <div class="text-base-content/50">Key được sinh ngay trong trình duyệt bằng WebCrypto, không gửi đi đâu.</div>
          </div>
        </div>

        <!-- Output -->
        <div class="lg:col-span-8 flex flex-col gap-3 min-h-0 lg:overflow-y-auto">
          <div id="kg-output" class="flex flex-col gap-3"></div>
        </div>
      </div>
    `;
  },

  bindEvents() {
    const $ = sel => this.container.querySelector(sel);
    const s = this.state;

    $('#kg-alg').addEventListener('change', e => {
      s.alg = e.target.value;
      this.generate();
    });

    const sizeBtns = this.container.querySelectorAll('#kg-rsa-size button');
    sizeBtns.forEach(btn => btn.addEventListener('click', () => {
      sizeBtns.forEach(b => b.classList.toggle('btn-active', b === btn));
      s.modulusLength = parseInt(btn.dataset.size, 10);
      this.generate();
    }));

    $('#kg-kid').addEventListener('change', e => {
      s.kid = e.target.value.trim();
      this.generate();
    });

    $('#kg-generate').addEventListener('click', () => this.generate());

    // Delegated handlers for the output area (re-rendered on each generate)
    $('#kg-output').addEventListener('click', e => {
      const copyBtn = e.target.closest('[data-copy]');
      if (copyBtn) {
        navigator.clipboard.writeText(this.outputs[copyBtn.dataset.copy].value);
        showToast('Đã sao chép!', 'success', 1200);
        return;
      }
      const dlBtn = e.target.closest('[data-download]');
      if (dlBtn) {
        const out = this.outputs[dlBtn.dataset.download];
        const blob = new Blob([out.value + '\n'], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = out.filename;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return;
      }
      const viewBtn = e.target.closest('[data-view]');
      if (viewBtn) {
        s.view = viewBtn.dataset.view;
        this.renderOutput();
        return;
      }
      if (e.target.closest('#kg-open-debugger') && this.onOpenInDebugger && s.result) {
        const material = s.result.symmetric ? s.result.secret : s.result.publicPem;
        this.onOpenInDebugger(s.sampleToken, material);
      }
    });
  },

  async generate() {
    const s = this.state;
    const $ = sel => this.container.querySelector(sel);
    const info = JWT_ALGS[s.alg];
    $('#kg-alg-desc').textContent = info.desc;
    $('#kg-rsa-size-wrap').classList.toggle('hidden', !(info.family === 'RSA' || info.family === 'RSA-PSS'));

    const btn = $('#kg-generate');
    btn.disabled = true;
    btn.innerHTML = '<span class="loading loading-spinner loading-xs"></span> Đang sinh...';
    const runId = (this.runId = (this.runId || 0) + 1);

    try {
      const result = await generateJwtKey(s.alg, { modulusLength: s.modulusLength, kid: s.kid });
      if (runId !== this.runId) return; // a newer request superseded this one

      const now = Math.floor(Date.now() / 1000);
      const header = { alg: s.alg, typ: 'JWT', kid: result.kid };
      const payload = { sub: '1234567890', name: 'Test User', iat: now, exp: now + 3600 };
      s.result = result;
      s.sampleToken = await signJwt(header, payload, result.signKey);
      this.renderOutput();
    } catch (err) {
      if (runId !== this.runId) return;
      s.result = null;
      $('#kg-output').innerHTML = `<div class="alert alert-error text-sm">${Icons.alertCircle}<span>${escapeHtml(err.message)}</span></div>`;
    } finally {
      if (runId === this.runId) {
        btn.disabled = false;
        btn.innerHTML = `${Icons.refresh} Sinh key mới`;
      }
    }
  },

  block(id, title, hint, value, filename, tone = '') {
    this.outputs[id] = { value, filename };
    return `
      <div class="card bg-base-100 border ${tone === 'danger' ? 'border-error/30' : 'border-base-content/10'} shadow-sm overflow-hidden shrink-0">
        <div class="px-3 py-2 ${tone === 'danger' ? 'bg-error/10' : 'bg-base-200/50'} border-b border-base-content/10 flex flex-wrap items-center justify-between gap-2">
          <div class="min-w-0">
            <div class="font-semibold text-xs ${tone === 'danger' ? 'text-error' : ''}">${title}</div>
            ${hint ? `<div class="text-[11px] text-base-content/50">${hint}</div>` : ''}
          </div>
          <div class="flex items-center gap-1 shrink-0">
            <button class="btn btn-ghost btn-xs gap-1" data-copy="${id}">${Icons.copy} Copy</button>
            ${filename ? `<button class="btn btn-ghost btn-xs gap-1" data-download="${id}">${Icons.download} ${escapeHtml(filename)}</button>` : ''}
          </div>
        </div>
        <pre class="p-3 text-[11px] leading-4 font-code whitespace-pre-wrap break-all bg-base-300/30 max-h-56 overflow-y-auto select-all">${escapeHtml(value)}</pre>
      </div>
    `;
  },

  renderOutput() {
    const s = this.state;
    const r = s.result;
    const out = this.container.querySelector('#kg-output');
    if (!r) return;
    this.outputs = {};
    const json = o => JSON.stringify(o, null, 2);
    const slug = r.alg.toLowerCase();

    let html = '';
    if (r.symmetric) {
      html += this.block('secret', 'Secret key', 'Đặt vào biến môi trường, vd: <code>JWT_SECRET=…</code>. Dùng chung cho cả ký và kiểm tra.', r.secret, '', 'danger');
      html += this.block('hex', 'Secret dạng hex', 'Cùng độ ngẫu nhiên, chỉ khác cách biểu diễn', r.secretHex, '');
      html += this.block('jwk', 'JWK (kty: oct)', 'Dùng khi thư viện yêu cầu key ở dạng JWK', json(r.jwk), `${slug}-secret.jwk.json`, 'danger');
    } else {
      html += `
        <div class="flex items-center justify-between gap-2 shrink-0">
          <div class="join" id="kg-view">
            <button class="join-item btn btn-xs ${s.view === 'pem' ? 'btn-active' : ''}" data-view="pem">PEM</button>
            <button class="join-item btn btn-xs ${s.view === 'jwk' ? 'btn-active' : ''}" data-view="jwk">JWK / JWKS</button>
          </div>
          <span class="badge badge-sm badge-ghost font-mono text-[10px] truncate">kid: ${escapeHtml(r.kid)}</span>
        </div>`;
      if (s.view === 'pem') {
        html += this.block('priv', 'Private key (PKCS#8 PEM)', '🔒 Chỉ server ký token mới được giữ key này', r.privatePem, `${slug}-private.pem`, 'danger');
        html += this.block('pub', 'Public key (SPKI PEM)', 'Đưa cho các service cần kiểm tra token', r.publicPem, `${slug}-public.pem`);
      } else {
        html += this.block('jwks', 'JWKS (public)', 'Nội dung cho endpoint <code>/.well-known/jwks.json</code>', json(r.jwks), 'jwks.json');
        html += this.block('privjwk', 'Private JWK', '🔒 Giữ bí mật', json(r.privateJwk), `${slug}-private.jwk.json`, 'danger');
      }
    }

    this.outputs.token = { value: s.sampleToken, filename: '' };
    html += `
      <div class="card bg-base-100 border border-primary/30 shadow-sm overflow-hidden shrink-0">
        <div class="px-3 py-2 bg-primary/10 border-b border-base-content/10 flex flex-wrap items-center justify-between gap-2">
          <div>
            <div class="font-semibold text-xs">Token mẫu đã ký bằng key này</div>
            <div class="text-[11px] text-base-content/50">Hết hạn sau 1 giờ — dùng để test API hoặc thử kiểm tra chữ ký</div>
          </div>
          <div class="flex items-center gap-1">
            <button class="btn btn-ghost btn-xs gap-1" data-copy="token">${Icons.copy} Copy</button>
            <button class="btn btn-primary btn-xs gap-1" id="kg-open-debugger">Mở trong Debugger →</button>
          </div>
        </div>
        <pre class="p-3 text-[11px] leading-4 font-code whitespace-pre-wrap break-all bg-base-300/30 max-h-32 overflow-y-auto select-all">${escapeHtml(s.sampleToken)}</pre>
      </div>`;

    out.innerHTML = html;
  },
};
