import daisyui from 'daisyui';
import themes from 'daisyui/src/theming/themes.js';

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'sans-serif'],
        mono: ['Fira Code', 'JetBrains Mono', 'monospace'],
      },
      fontSize: {
        // Slightly larger "xs" for readability (default is 12px)
        xs: ['0.8125rem', { lineHeight: '1.25rem' }],
      },
    },
  },
  plugins: [
    daisyui
  ],
  daisyui: {
    themes: [
      {
        // Brighter text than daisyUI's default dark (#A6ADBB) for better contrast
        dark: {
          ...themes.dark,
          'base-content': '#dbe1ea',
          'neutral-content': '#dbe1ea',
        },
      },
      'light',
      {
        dim: {
          ...themes.dim,
          'base-content': '#d4e2e8',
          'neutral-content': '#d4e2e8',
        },
      },
      'dracula',
    ],
    darkTheme: "dark",
    base: true,
    styled: true,
    utils: true,
  }
};
