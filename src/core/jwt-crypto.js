// Shared JWT / JWS crypto helpers built on WebCrypto (crypto.subtle).
import { L } from './i18n.js';

const HMAC_DESC = () => L('1 secret dùng chung để ký và kiểm tra', 'one shared secret signs and verifies');

export const JWT_ALGS = {
  HS256: { family: 'HMAC', hash: 'SHA-256', get desc() { return `HMAC + SHA-256 · ${HMAC_DESC()}`; } },
  HS384: { family: 'HMAC', hash: 'SHA-384', get desc() { return `HMAC + SHA-384 · ${HMAC_DESC()}`; } },
  HS512: { family: 'HMAC', hash: 'SHA-512', get desc() { return `HMAC + SHA-512 · ${HMAC_DESC()}`; } },
  RS256: { family: 'RSA', hash: 'SHA-256', get desc() { return `RSA PKCS#1 v1.5 + SHA-256 · ${L('phổ biến nhất cho OAuth / OIDC', 'most common for OAuth / OIDC')}`; } },
  RS384: { family: 'RSA', hash: 'SHA-384', desc: 'RSA PKCS#1 v1.5 + SHA-384' },
  RS512: { family: 'RSA', hash: 'SHA-512', desc: 'RSA PKCS#1 v1.5 + SHA-512' },
  PS256: { family: 'RSA-PSS', hash: 'SHA-256', get desc() { return `RSA-PSS + SHA-256 · ${L('RSA hiện đại hơn RS256', 'a more modern RSA than RS256')}`; } },
  PS384: { family: 'RSA-PSS', hash: 'SHA-384', desc: 'RSA-PSS + SHA-384' },
  PS512: { family: 'RSA-PSS', hash: 'SHA-512', desc: 'RSA-PSS + SHA-512' },
  ES256: { family: 'EC', hash: 'SHA-256', curve: 'P-256', get desc() { return `ECDSA P-256 · ${L('key ngắn, chữ ký nhỏ, nhanh', 'short keys, small signatures, fast')}`; } },
  ES384: { family: 'EC', hash: 'SHA-384', curve: 'P-384', desc: 'ECDSA P-384' },
  ES512: { family: 'EC', hash: 'SHA-512', curve: 'P-521', desc: 'ECDSA P-521' },
  EdDSA: { family: 'OKP', curve: 'Ed25519', get desc() { return `Ed25519 · ${L('nhanh và an toàn, cần trình duyệt mới', 'fast and secure, needs a modern browser')}`; } },
};

const HASH_LEN = { 'SHA-256': 32, 'SHA-384': 48, 'SHA-512': 64 };

export function algInfo(alg) {
  const info = JWT_ALGS[alg];
  if (!info) throw new Error(L(`Chưa hỗ trợ thuật toán "${alg}"`, `Unsupported algorithm "${alg}"`));
  return info;
}

export const isSymmetric = alg => JWT_ALGS[alg]?.family === 'HMAC';

function keyParams(alg) {
  const { family, hash, curve } = algInfo(alg);
  switch (family) {
    case 'HMAC': return { name: 'HMAC', hash };
    case 'RSA': return { name: 'RSASSA-PKCS1-v1_5', hash };
    case 'RSA-PSS': return { name: 'RSA-PSS', hash };
    case 'EC': return { name: 'ECDSA', namedCurve: curve };
    case 'OKP': return { name: 'Ed25519' };
    default: throw new Error(L('Thuật toán không hợp lệ', 'Invalid algorithm'));
  }
}

function signParams(alg) {
  const { family, hash } = algInfo(alg);
  switch (family) {
    case 'HMAC': return { name: 'HMAC' };
    case 'RSA': return { name: 'RSASSA-PKCS1-v1_5' };
    case 'RSA-PSS': return { name: 'RSA-PSS', saltLength: HASH_LEN[hash] };
    case 'EC': return { name: 'ECDSA', hash };
    case 'OKP': return { name: 'Ed25519' };
    default: throw new Error(L('Thuật toán không hợp lệ', 'Invalid algorithm'));
  }
}

/* ---------------------------- encoding ----------------------------------- */

export function bytesToB64Url(buf) {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64UrlToBytes(str) {
  let b64 = str.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const bin = atob(b64);
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}

const utf8 = s => new TextEncoder().encode(s);
const b64UrlJson = obj => bytesToB64Url(utf8(JSON.stringify(obj)));

export function bytesToHex(buf) {
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('');
}

export function toPem(buf, label) {
  const b64 = btoa(String.fromCharCode(...new Uint8Array(buf)));
  const lines = b64.match(/.{1,64}/g).join('\n');
  return `-----BEGIN ${label}-----\n${lines}\n-----END ${label}-----`;
}

function pemToDer(pem) {
  const b64 = pem.replace(/-----(BEGIN|END)[^-]+-----/g, '').replace(/\s+/g, '');
  return Uint8Array.from(atob(b64), c => c.charCodeAt(0));
}

/* ---------------------------- JWK helpers -------------------------------- */

// RFC 7638 JWK thumbprint (SHA-256, base64url) — a standard way to derive a `kid`
export async function jwkThumbprint(jwk) {
  const required = { RSA: ['e', 'kty', 'n'], EC: ['crv', 'kty', 'x', 'y'], OKP: ['crv', 'kty', 'x'], oct: ['k', 'kty'] }[jwk.kty];
  if (!required) throw new Error(`${L('kty không hợp lệ', 'Invalid kty')}: ${jwk.kty}`);
  const canonical = '{' + required.map(k => `${JSON.stringify(k)}:${JSON.stringify(jwk[k])}`).join(',') + '}';
  return bytesToB64Url(await crypto.subtle.digest('SHA-256', utf8(canonical)));
}

const PRIVATE_MEMBERS = ['d', 'p', 'q', 'dp', 'dq', 'qi', 'oth', 'k'];

function cleanJwk(jwk, extra) {
  const { ext, key_ops, ...rest } = jwk; // eslint-disable-line no-unused-vars
  return { ...rest, ...extra };
}

/* ---------------------------- key generation ----------------------------- */

/**
 * Generate a key for a JWT algorithm.
 * Returns { alg, symmetric, kid, signKey, verifyKey, ...material }
 *   HMAC:   secret (base64url string), secretHex, jwk
 *   others: privatePem, publicPem, privateJwk, publicJwk, jwks
 */
export async function generateJwtKey(alg, { modulusLength = 2048, kid = '' } = {}) {
  const info = algInfo(alg);

  if (info.family === 'HMAC') {
    const bytes = crypto.getRandomValues(new Uint8Array(HASH_LEN[info.hash]));
    const secret = bytesToB64Url(bytes);
    // Most JWT libraries (jsonwebtoken, jose with TextEncoder, PyJWT...) use the secret string's
    // UTF-8 bytes as the HMAC key, so sign with the string itself to match.
    const signKey = await crypto.subtle.importKey('raw', utf8(secret), keyParams(alg), true, ['sign', 'verify']);
    const jwkBase = { kty: 'oct', k: bytesToB64Url(utf8(secret)) };
    const finalKid = kid || await jwkThumbprint(jwkBase);
    return {
      alg,
      symmetric: true,
      kid: finalKid,
      secret,
      secretHex: bytesToHex(bytes),
      jwk: { ...jwkBase, alg, use: 'sig', kid: finalKid },
      signKey,
      verifyKey: signKey,
    };
  }

  const params = keyParams(alg);
  if (info.family === 'RSA' || info.family === 'RSA-PSS') {
    params.modulusLength = modulusLength;
    params.publicExponent = new Uint8Array([1, 0, 1]);
  }

  let pair;
  try {
    pair = await crypto.subtle.generateKey(params, true, ['sign', 'verify']);
  } catch (err) {
    if (info.family === 'OKP') throw new Error(L('Trình duyệt này chưa hỗ trợ Ed25519 trong WebCrypto (cần Chrome 137+, Firefox 129+, Safari 17+).', 'This browser does not support Ed25519 in WebCrypto (needs Chrome 137+, Firefox 129+, Safari 17+).'));
    throw err;
  }

  const [pkcs8, spki, privJwkRaw, pubJwkRaw] = await Promise.all([
    crypto.subtle.exportKey('pkcs8', pair.privateKey),
    crypto.subtle.exportKey('spki', pair.publicKey),
    crypto.subtle.exportKey('jwk', pair.privateKey),
    crypto.subtle.exportKey('jwk', pair.publicKey),
  ]);

  const finalKid = kid || await jwkThumbprint(pubJwkRaw);
  const meta = { alg, use: 'sig', kid: finalKid };
  const publicJwk = cleanJwk(pubJwkRaw, meta);

  return {
    alg,
    symmetric: false,
    kid: finalKid,
    privatePem: toPem(pkcs8, 'PRIVATE KEY'),
    publicPem: toPem(spki, 'PUBLIC KEY'),
    privateJwk: cleanJwk(privJwkRaw, meta),
    publicJwk,
    jwks: { keys: [publicJwk] },
    signKey: pair.privateKey,
    verifyKey: pair.publicKey,
  };
}

/* ---------------------------- sign / verify ------------------------------ */

export async function signJwt(header, payload, key) {
  const input = `${b64UrlJson(header)}.${b64UrlJson(payload)}`;
  const sig = await crypto.subtle.sign(signParams(header.alg), key, utf8(input));
  return `${input}.${bytesToB64Url(sig)}`;
}

/**
 * Turn user-supplied key material into a verification CryptoKey.
 *   HMAC: the secret string (UTF-8)
 *   others: PEM public key (SPKI), a JWK, or a JWKS (picks by kid, else first key)
 */
export async function importVerifyKey(alg, material, kid) {
  const info = algInfo(alg);
  const params = keyParams(alg);
  const text = String(material || '').trim();
  if (!text) throw new Error(info.family === 'HMAC' ? L('Chưa nhập secret', 'No secret entered') : L('Chưa nhập public key', 'No public key entered'));

  if (info.family === 'HMAC') {
    // Keep inner/leading spaces (they are part of the secret) but drop a trailing newline from pasting
    return crypto.subtle.importKey('raw', utf8(String(material).replace(/\r?\n$/, '')), params, false, ['verify']);
  }

  if (text.startsWith('{')) {
    let jwk;
    try {
      jwk = JSON.parse(text);
    } catch {
      throw new Error(L('JWK không phải JSON hợp lệ', 'JWK is not valid JSON'));
    }
    if (Array.isArray(jwk.keys)) {
      jwk = jwk.keys.find(k => kid && k.kid === kid) || jwk.keys[0];
      if (!jwk) throw new Error(L('JWKS không có key nào', 'JWKS contains no keys'));
    }
    const pub = cleanJwk(jwk, {});
    PRIVATE_MEMBERS.forEach(m => delete pub[m]);
    return crypto.subtle.importKey('jwk', pub, params, false, ['verify']);
  }

  if (/BEGIN (RSA |EC |ENCRYPTED )?PRIVATE KEY/.test(text)) {
    throw new Error(L('Đây là private key — hãy dán PUBLIC key để kiểm tra chữ ký', 'This is a private key — paste the PUBLIC key to verify'));
  }
  if (/BEGIN RSA PUBLIC KEY/.test(text)) {
    throw new Error(L('Định dạng PKCS#1 (BEGIN RSA PUBLIC KEY) chưa hỗ trợ — hãy dùng "BEGIN PUBLIC KEY" (SPKI)', 'PKCS#1 (BEGIN RSA PUBLIC KEY) is not supported — use "BEGIN PUBLIC KEY" (SPKI)'));
  }
  if (/BEGIN PUBLIC KEY/.test(text)) {
    return crypto.subtle.importKey('spki', pemToDer(text), params, false, ['verify']);
  }
  throw new Error(L('Không nhận diện được key — dùng PEM "BEGIN PUBLIC KEY" hoặc JWK / JWKS', 'Unrecognized key — use a PEM "BEGIN PUBLIC KEY" or JWK / JWKS'));
}

export async function verifyJwt(token, key, alg) {
  const [h, p, s] = token.split('.');
  return crypto.subtle.verify(signParams(alg), key, b64UrlToBytes(s), utf8(`${h}.${p}`));
}
