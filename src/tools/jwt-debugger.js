import { Icons } from '../core/icons.js';
import { L, locale } from '../core/i18n.js';
import { showToast, escapeHtml } from '../core/toast.js';
import { JWT_ALGS, isSymmetric, importVerifyKey, verifyJwt, signJwt } from '../core/jwt-crypto.js';
import { JwtKeyGenerator } from './jwt-key-generator.js';

export const JwtDebuggerTool = {
  id: 'jwt-debugger',
  get title() { return L('Giải mã & xác minh JWT', 'JWT Token Debugger & Verifier'); },
  get shortTitle() { return L('JWT Debugger', 'JWT Debugger'); },
  get category() { return L('Bảo mật & Xác thực', 'Security & Auth'); },
  icon: Icons.key,
  get badge() { return L('Phổ biến', 'Popular'); },
  get description() { return L('Giải mã, xem claims & thời hạn, xác minh chữ ký (HS/RS/PS/ES/EdDSA) và tạo khóa ký JWT (secret, PEM, JWK, JWKS).', 'Decode, inspect claims & expiration, verify signatures (HS/RS/PS/ES/EdDSA) and generate JWT signing keys (secret, PEM, JWK, JWKS).'); },
  tags: ['jwt', 'token', 'auth', 'bearer', 'decode', 'verify', 'json web token', 'security', 'hmac', 'rsa', 'ecdsa', 'jwk', 'jwks', 'pem', 'key generator', 'sinh key'],

  state: {
    token: '',
    secret: 'your-256-bit-secret',
    isSignatureValid: null,
    headerObj: null,
    payloadObj: null,
    signatureRaw: '',
  },

  init(container) {
    this.container = container;
    this.keygenMounted = false;
    this.render();
    this.bindEvents();
    this.loadSample();
  },

  destroy() {
    clearTimeout(this.verifyTimer);
  },

  switchView(view) {
    this.container.querySelectorAll('#jwt-tabs [data-view]').forEach(b => b.classList.toggle('tab-active', b.dataset.view === view));
    this.container.querySelector('#jwt-view-debugger').classList.toggle('hidden', view !== 'debugger');
    this.container.querySelector('#jwt-view-keygen').classList.toggle('hidden', view !== 'keygen');
    if (view === 'keygen' && !this.keygenMounted) {
      this.keygenMounted = true;
      JwtKeyGenerator.mount(this.container.querySelector('#jwt-view-keygen'), {
        onOpenInDebugger: (token, keyMaterial) => {
          this.container.querySelector('#jwt-secret-input').value = keyMaterial;
          this.container.querySelector('#jwt-encoded-input').value = token;
          this.switchView('debugger');
          this.decodeToken(token);
          showToast(L('Đã nạp token và key vào Debugger', 'Token and key loaded into the debugger'), 'success');
        },
      });
    }
  },

  render() {
    this.container.innerHTML = `
      <div class="flex flex-col h-full gap-3 overflow-hidden">
      <div class="bg-base-100 border border-base-content/10 rounded-xl px-3 py-2 flex flex-wrap items-center gap-2 shrink-0 shadow-sm">
        <div class="tabs tabs-boxed bg-base-300/60 p-0.5 gap-0.5" id="jwt-tabs">
          <button class="tab tab-xs sm:tab-sm tab-active font-medium gap-1.5" data-view="debugger">${Icons.search} ${L('Giải mã & Kiểm tra', 'Decode & Verify')}</button>
          <button class="tab tab-xs sm:tab-sm font-medium gap-1.5" data-view="keygen">${Icons.key} ${L('Sinh Key', 'Key Generator')}</button>
        </div>
        <span class="text-xs text-base-content/65 hidden md:inline ml-auto">${L('Mọi thao tác chạy cục bộ trong trình duyệt', 'Everything runs locally in your browser')}</span>
      </div>
      <div id="jwt-view-debugger" class="grid grid-cols-1 lg:grid-cols-12 gap-3 flex-1 min-h-0 overflow-hidden">
        
        <!-- Left Column: Encoded Token & Signature Verify -->
        <div class="lg:col-span-5 card bg-base-100 border border-base-content/10 shadow-sm flex flex-col h-full overflow-hidden">
          <div class="px-3 py-2 bg-base-200/50 border-b border-base-content/10 flex items-center justify-between shrink-0">
            <div class="flex items-center gap-1.5 font-semibold text-xs text-base-content">
              <span class="text-primary">${Icons.key}</span>
              <span>${L('JWT token (đã mã hóa)', 'Encoded JWT Token')}</span>
            </div>
            <div class="flex items-center gap-1">
              <button class="btn btn-ghost btn-xs gap-1" id="btn-jwt-sample" title="${L('Nạp token mẫu', 'Load sample token')}">
                ${Icons.sparkles} <span class="hidden sm:inline text-xs">${L('Mẫu', 'Sample')}</span>
              </button>
              <button class="btn btn-ghost btn-xs btn-square text-error" id="btn-jwt-clear" title="${L('Xóa', 'Clear')}">
                ${Icons.trash}
              </button>
            </div>
          </div>

          <!-- Color Legend Header -->
          <div class="px-3 py-1.5 bg-base-200/30 border-b border-base-content/5 flex items-center gap-3 text-xs shrink-0 font-mono">
            <span class="flex items-center gap-1 text-rose-400 font-semibold"><span class="w-2 h-2 rounded-full bg-rose-400"></span> Header</span>
            <span class="flex items-center gap-1 text-purple-400 font-semibold"><span class="w-2 h-2 rounded-full bg-purple-400"></span> Payload</span>
            <span class="flex items-center gap-1 text-sky-400 font-semibold"><span class="w-2 h-2 rounded-full bg-sky-400"></span> Signature</span>
          </div>

          <!-- Raw Token Textarea Area -->
          <div class="flex-1 p-3 bg-base-300/30 overflow-auto">
            <textarea id="jwt-encoded-input" class="w-full h-full p-2 bg-transparent outline-none resize-none font-code text-xs leading-5 break-all text-base-content placeholder:text-base-content/55" placeholder="${L('Dán JWT token vào đây (vd', 'Paste a JWT token here (e.g.')}: eyJhbGciOiJIUzI1NiIs...)..." spellcheck="false"></textarea>
          </div>

          <!-- Secret Key Verification Footer -->
          <div class="p-3 bg-base-200/50 border-t border-base-content/10 flex flex-col gap-2 shrink-0">
            <div class="flex items-center justify-between gap-2">
              <label id="jwt-key-label" class="text-xs font-semibold text-base-content/80">${L('Secret key (HMAC) để kiểm tra chữ ký', 'Secret key (HMAC) to verify the signature')}</label>
              <span id="jwt-verify-badge" class="badge badge-sm badge-ghost text-[12px] shrink-0">${L('Chưa kiểm tra', 'Not verified')}</span>
            </div>
            <textarea id="jwt-secret-input" rows="2" placeholder="${L('Nhập secret key...', 'Enter the secret key...')}" class="textarea textarea-bordered textarea-xs w-full font-code text-xs leading-4 bg-base-100 resize-y" spellcheck="false">your-256-bit-secret</textarea>
            <div class="flex items-center justify-between gap-2">
              <span id="jwt-verify-error" class="text-xs text-error truncate"></span>
              <button class="btn btn-primary btn-xs text-xs shrink-0" id="btn-verify-sig">${L('Kiểm tra chữ ký', 'Verify signature')}</button>
            </div>
          </div>
        </div>

        <!-- Right Column: Decoded Header, Payload & Claim Analysis -->
        <div class="lg:col-span-7 flex flex-col gap-3 h-full overflow-hidden">
          
          <!-- Expiration Status Card Banner -->
          <div id="jwt-status-banner" class="bg-base-100 border border-base-content/10 rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 shrink-0 shadow-sm">
            <div class="flex items-center gap-2.5 truncate">
              <span id="jwt-status-icon" class="text-emerald-500">${Icons.check}</span>
              <div class="truncate">
                <div id="jwt-status-title" class="font-bold text-xs text-base-content">${L('Token hợp lệ', 'Valid token')}</div>
                <div id="jwt-status-desc" class="text-xs text-base-content/75 truncate">${L('Đang phân tích hạn sử dụng...', 'Checking expiration...')}</div>
              </div>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button class="btn btn-ghost btn-xs gap-1" id="btn-copy-payload">
                ${Icons.copy} <span class="text-xs">${L('Copy Payload', 'Copy Payload')}</span>
              </button>
            </div>
          </div>

          <!-- Decoded Panels (Header + Payload) -->
          <div class="grid grid-cols-1 gap-3 flex-1 min-h-0 overflow-y-auto">
            
            <!-- Header Card -->
            <div class="card bg-base-100 border border-base-content/10 shadow-sm shrink-0">
              <div class="px-3 py-1.5 bg-rose-500/10 border-b border-rose-500/20 flex items-center justify-between shrink-0">
                <span class="font-bold text-xs text-rose-400">HEADER: ${L('Thuật toán & loại token', 'Algorithm & token type')}</span>
                <span id="jwt-alg-badge" class="badge badge-xs badge-ghost font-mono">HS256</span>
              </div>
              <div class="p-3 font-code text-xs bg-base-300/30 overflow-x-auto">
                <pre id="jwt-header-pre" class="text-rose-400 whitespace-pre-wrap leading-5"></pre>
              </div>
            </div>

            <!-- Payload Card -->
            <div class="card bg-base-100 border border-base-content/10 shadow-sm flex-1 min-h-[180px] flex flex-col">
              <div class="px-3 py-1.5 bg-purple-500/10 border-b border-purple-500/20 flex items-center justify-between shrink-0">
                <span class="font-bold text-xs text-purple-400">PAYLOAD: ${L('Dữ liệu & claims', 'Data & claims')}</span>
                <span id="jwt-claims-count" class="badge badge-xs badge-ghost font-mono">0 claims</span>
              </div>
              
              <!-- Human readable claims inspector -->
              <div id="jwt-claims-breakdown" class="p-3 bg-base-200/40 border-b border-base-content/5 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                <!-- Injected claims info -->
              </div>

              <!-- Raw Decoded JSON View -->
              <div class="flex-1 p-3 font-code text-xs bg-base-300/30 overflow-auto">
                <pre id="jwt-payload-pre" class="text-purple-400 whitespace-pre-wrap leading-5"></pre>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div id="jwt-view-keygen" class="hidden flex-1 min-h-0 overflow-hidden"></div>
      </div>
    `;
  },

  bindEvents() {
    const tokenInput = this.container.querySelector('#jwt-encoded-input');
    const secretInput = this.container.querySelector('#jwt-secret-input');

    tokenInput.addEventListener('input', () => {
      this.decodeToken(tokenInput.value.trim());
    });

    this.container.querySelector('#btn-jwt-sample').addEventListener('click', () => {
      this.loadSample();
    });

    this.container.querySelector('#btn-jwt-clear').addEventListener('click', () => {
      tokenInput.value = '';
      this.clearDecoded();
      showToast(L('Đã xóa token', 'Token cleared'), 'info');
    });

    this.container.querySelector('#btn-verify-sig').addEventListener('click', () => {
      this.verifySignature(tokenInput.value.trim(), secretInput.value);
    });

    secretInput.addEventListener('input', () => {
      clearTimeout(this.verifyTimer);
      this.verifyTimer = setTimeout(() => this.verifySignature(tokenInput.value.trim(), secretInput.value, false), 250);
    });

    this.container.querySelectorAll('#jwt-tabs [data-view]').forEach(btn => {
      btn.addEventListener('click', () => this.switchView(btn.dataset.view));
    });

    this.container.querySelector('#btn-copy-payload').addEventListener('click', () => {
      if (!this.state.payloadObj) return;
      navigator.clipboard.writeText(JSON.stringify(this.state.payloadObj, null, 2));
      showToast(L('Đã sao chép Payload JSON!', 'Payload JSON copied!'), 'success');
    });
  },

  async loadSample() {
    // Generate a valid JWT with exp set to 1 hour from now
    const header = { alg: "HS256", typ: "JWT" };
    const nowSec = Math.floor(Date.now() / 1000);
    const payload = {
      sub: "usr_94821a0f",
      name: "Nguyen Van Developer",
      email: "developer@devpulse.io",
      roles: ["admin", "editor"],
      iat: nowSec - 300, // issued 5 minutes ago
      exp: nowSec + 3600, // expires in 1 hour
      iss: "https://auth.devpulse.io",
      aud: "https://api.devpulse.io"
    };

    // Sign the sample for real so "Kiểm tra chữ ký" passes with the default secret
    const secret = 'your-256-bit-secret';
    const key = await crypto.subtle.importKey(
      'raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
    );
    const token = await signJwt(header, payload, key);
    this.container.querySelector('#jwt-secret-input').value = secret;
    const tokenInput = this.container.querySelector('#jwt-encoded-input');
    tokenInput.value = token;
    this.decodeToken(token);
    showToast(L('Đã nạp JWT token mẫu', 'Sample JWT loaded'), 'success');
  },

  decodeToken(tokenStr) {
    if (!tokenStr) {
      this.clearDecoded();
      return;
    }

    // Strip "Bearer " prefix if present
    const cleanToken = tokenStr.replace(/^Bearer\s+/i, '').trim();

    const parts = cleanToken.split('.');
    if (parts.length < 2) {
      this.showInvalid(L('Cấu trúc JWT không hợp lệ (cần ít nhất 2 phần phân tách bằng dấu chấm)', 'Invalid JWT structure (needs at least 2 dot-separated parts)'));
      return;
    }

    try {
      const headerJson = this.base64UrlDecode(parts[0]);
      const payloadJson = this.base64UrlDecode(parts[1]);

      const headerObj = JSON.parse(headerJson);
      const payloadObj = JSON.parse(payloadJson);

      this.state.headerObj = headerObj;
      this.state.payloadObj = payloadObj;
      this.state.signatureRaw = parts[2] || '';

      this.renderDecoded(headerObj, payloadObj, parts);
      this.verifySignature(cleanToken, this.container.querySelector('#jwt-secret-input').value, false);
    } catch (err) {
      this.showInvalid(`${L('Lỗi giải mã JSON Base64', 'Base64 JSON decode error')}: ${err.message}`);
    }
  },

  renderDecoded(headerObj, payloadObj, parts) {
    // Render Header
    const headerPre = this.container.querySelector('#jwt-header-pre');
    headerPre.textContent = JSON.stringify(headerObj, null, 2);
    this.container.querySelector('#jwt-alg-badge').textContent = headerObj.alg || 'none';

    // Render Payload
    const payloadPre = this.container.querySelector('#jwt-payload-pre');
    payloadPre.textContent = JSON.stringify(payloadObj, null, 2);
    this.container.querySelector('#jwt-claims-count').textContent = `${Object.keys(payloadObj).length} claims`;

    // Analyze Expiration & Common claims
    const breakdownEl = this.container.querySelector('#jwt-claims-breakdown');
    breakdownEl.innerHTML = '';

    const nowSec = Math.floor(Date.now() / 1000);
    let isExpired = false;
    let expDesc = L('Không có hạn sử dụng (chưa đặt exp)', 'No expiration (exp not set)');

    if (payloadObj.exp) {
      const expSec = payloadObj.exp;
      const expDate = new Date(expSec * 1000);
      const diffSec = expSec - nowSec;

      if (diffSec < 0) {
        isExpired = true;
        const absDiff = Math.abs(diffSec);
        const mins = Math.floor(absDiff / 60);
        const hours = Math.floor(mins / 60);
        expDesc = L(`Đã hết hạn ${hours > 0 ? `${hours} giờ ` : ''}${mins % 60} phút trước`, `Expired ${hours > 0 ? `${hours}h ` : ''}${mins % 60}m ago`) + ` (${expDate.toLocaleString(locale())})`;
      } else {
        const mins = Math.floor(diffSec / 60);
        const hours = Math.floor(mins / 60);
        expDesc = L(`Còn hạn trong ${hours > 0 ? `${hours} giờ ` : ''}${mins % 60} phút`, `Expires in ${hours > 0 ? `${hours}h ` : ''}${mins % 60}m`) + ` (${expDate.toLocaleString(locale())})`;
      }

      breakdownEl.innerHTML += `
        <div class="p-2 rounded-lg bg-base-100 border border-base-content/5 ${isExpired ? 'border-error/40 bg-error/5' : 'border-success/40 bg-success/5'}">
          <span class="text-base-content/65 block text-[12px] uppercase font-bold">${L('Hạn sử dụng', 'Expires')} (exp)</span>
          <span class="font-semibold ${isExpired ? 'text-error' : 'text-success'} font-mono text-xs">${escapeHtml(expDesc)}</span>
        </div>
      `;
    }

    if (payloadObj.iat) {
      const iatDate = new Date(payloadObj.iat * 1000);
      breakdownEl.innerHTML += `
        <div class="p-2 rounded-lg bg-base-100 border border-base-content/5">
          <span class="text-base-content/65 block text-[12px] uppercase font-bold">${L('Khởi tạo lúc', 'Issued at')} (iat)</span>
          <span class="font-semibold text-base-content font-mono text-xs">${iatDate.toLocaleString(locale())}</span>
        </div>
      `;
    }

    if (payloadObj.sub) {
      breakdownEl.innerHTML += `
        <div class="p-2 rounded-lg bg-base-100 border border-base-content/5">
          <span class="text-base-content/65 block text-[12px] uppercase font-bold">${L('Đối tượng', 'Subject')} (sub / User ID)</span>
          <span class="font-semibold text-base-content font-mono text-xs">${escapeHtml(String(payloadObj.sub))}</span>
        </div>
      `;
    }

    if (payloadObj.iss) {
      breakdownEl.innerHTML += `
        <div class="p-2 rounded-lg bg-base-100 border border-base-content/5">
          <span class="text-base-content/65 block text-[12px] uppercase font-bold">${L('Nhà phát hành', 'Issuer')} (iss)</span>
          <span class="font-semibold text-base-content font-mono text-xs">${escapeHtml(String(payloadObj.iss))}</span>
        </div>
      `;
    }

    // Update Status Banner
    const statusTitle = this.container.querySelector('#jwt-status-title');
    const statusDesc = this.container.querySelector('#jwt-status-desc');
    const statusIcon = this.container.querySelector('#jwt-status-icon');

    if (isExpired) {
      statusTitle.textContent = L('Token ĐÃ HẾT HẠN', 'Token EXPIRED');
      statusTitle.className = 'font-bold text-xs text-error';
      statusDesc.textContent = expDesc;
      statusIcon.innerHTML = Icons.alertCircle;
      statusIcon.className = 'text-error';
    } else {
      statusTitle.textContent = L('Token CÒN HẠN', 'Token ACTIVE');
      statusTitle.className = 'font-bold text-xs text-success';
      statusDesc.textContent = expDesc;
      statusIcon.innerHTML = Icons.check;
      statusIcon.className = 'text-success';
    }
  },

  updateKeyLabel(alg) {
    const label = this.container.querySelector('#jwt-key-label');
    const input = this.container.querySelector('#jwt-secret-input');
    if (!JWT_ALGS[alg] || isSymmetric(alg)) {
      label.textContent = `Secret key (HMAC${alg ? ' · ' + alg : ''}) ${L('để kiểm tra chữ ký', 'to verify the signature')}`;
      input.placeholder = L('Nhập secret key...', 'Enter the secret key...');
    } else {
      label.textContent = `Public key (${alg}) — PEM ${L('hoặc', 'or')} JWK / JWKS`;
      input.placeholder = `-----BEGIN PUBLIC KEY----- ...   ${L('hoặc', 'or')}   {"keys":[...]}`;
    }
  },

  setVerifyBadge(cls, text, error = '') {
    const badge = this.container.querySelector('#jwt-verify-badge');
    badge.className = `badge badge-sm ${cls} text-[12px] shrink-0`;
    badge.textContent = text;
    this.container.querySelector('#jwt-verify-error').textContent = error;
  },

  async verifySignature(tokenStr, keyMaterial, notify = true) {
    const token = tokenStr.replace(/^Bearer\s+/i, '').trim();
    const parts = token.split('.');
    const alg = this.state.headerObj?.alg;
    this.updateKeyLabel(alg);

    if (alg === 'none' || parts.length < 3 || !parts[2]) {
      this.setVerifyBadge('badge-ghost', L('Không có chữ ký', 'Unsigned'));
      return;
    }
    if (!JWT_ALGS[alg]) {
      this.setVerifyBadge('badge-warning text-white', `${L('Chưa hỗ trợ', 'Unsupported')} ${alg || '?'}`);
      return;
    }
    if (!String(keyMaterial || '').trim()) {
      this.setVerifyBadge('badge-warning text-white', isSymmetric(alg) ? L('Chưa nhập secret', 'No secret entered') : L('Chưa nhập public key', 'No public key entered'));
      return;
    }

    const runId = (this.verifyRun = (this.verifyRun || 0) + 1);
    try {
      const key = await importVerifyKey(alg, keyMaterial, this.state.headerObj?.kid);
      const ok = await verifyJwt(parts.join('.'), key, alg);
      if (runId !== this.verifyRun) return;
      if (ok) {
        this.setVerifyBadge('badge-success text-white', L('Chữ ký HỢP LỆ', 'Signature verified'));
        if (notify) showToast(L(`Chữ ký ${alg} hợp lệ!`, `${alg} signature is valid!`), 'success');
      } else {
        this.setVerifyBadge('badge-error text-white', L('Chữ ký KHÔNG KHỚP', 'Invalid signature'));
        if (notify) showToast(L('Chữ ký không khớp với key đã nhập!', 'The signature does not match this key!'), 'danger');
      }
    } catch (err) {
      if (runId !== this.verifyRun) return;
      this.setVerifyBadge('badge-error text-white', L('Lỗi key', 'Key error'), err.message);
      if (notify) showToast(err.message, 'danger');
    }
  },

  base64UrlDecode(str) {
    let base64 = str.replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4) {
      base64 += '=';
    }
    const decoded = atob(base64);
    return decodeURIComponent(escape(decoded));
  },

  base64UrlEncode(str) {
    const utf8 = unescape(encodeURIComponent(str));
    return btoa(utf8).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },

  bufferToBase64Url(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },

  clearDecoded() {
    this.state.headerObj = null;
    this.state.payloadObj = null;
    this.container.querySelector('#jwt-header-pre').textContent = '';
    this.container.querySelector('#jwt-payload-pre').textContent = '';
    this.container.querySelector('#jwt-claims-breakdown').innerHTML = '';
    this.container.querySelector('#jwt-alg-badge').textContent = '-';
    this.container.querySelector('#jwt-claims-count').textContent = '0 claims';
    this.container.querySelector('#jwt-verify-badge').textContent = L('Chưa kiểm tra', 'Not verified');
    this.container.querySelector('#jwt-verify-badge').className = 'badge badge-sm badge-ghost text-[12px] shrink-0';
    this.container.querySelector('#jwt-verify-error').textContent = '';
    this.container.querySelector('#jwt-status-title').textContent = L('Chưa có token', 'No token');
    this.container.querySelector('#jwt-status-desc').textContent = L('Dán token JWT để xem giải mã chi tiết', 'Paste a JWT to see it decoded');
  },

  showInvalid(msg) {
    this.state.headerObj = null;
    this.state.payloadObj = null;
    this.setVerifyBadge('badge-ghost', L('Chưa kiểm tra', 'Not verified'));
    this.container.querySelector('#jwt-status-title').textContent = L('Token không hợp lệ', 'Invalid token');
    this.container.querySelector('#jwt-status-title').className = 'font-bold text-xs text-error';
    this.container.querySelector('#jwt-status-desc').textContent = msg;
    this.container.querySelector('#jwt-status-icon').innerHTML = Icons.alertCircle;
    this.container.querySelector('#jwt-status-icon').className = 'text-error';
  }
};
