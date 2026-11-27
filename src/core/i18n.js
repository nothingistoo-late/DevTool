// Minimal i18n: strings are written bilingually in place – L('Tiếng Việt', 'English').
// Changing the language re-renders the layout and re-mounts the active tool (see main.js).

const STORAGE_KEY = 'devpulse_lang';
export const LANGS = ['vi', 'en'];

let current = (() => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (LANGS.includes(saved)) return saved;
  } catch { /* storage unavailable */ }
  return 'vi';
})();

if (typeof document !== 'undefined') document.documentElement.lang = current;

export const getLang = () => current;

/** Pick the string for the active language. */
export const L = (vi, en) => (current === 'en' ? en : vi);

export function setLang(lang) {
  if (!LANGS.includes(lang) || lang === current) return;
  current = lang;
  try { localStorage.setItem(STORAGE_KEY, lang); } catch { /* ignore */ }
  document.documentElement.lang = lang;
  window.dispatchEvent(new CustomEvent('devpulse:langchange', { detail: lang }));
}

/** Locale for number/date formatting. */
export const locale = () => (current === 'en' ? 'en-US' : 'vi-VN');
