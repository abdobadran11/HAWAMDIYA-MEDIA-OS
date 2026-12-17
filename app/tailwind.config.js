/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        navy: { 950: '#04061C', 900: '#070B2E', 800: '#0B1240', 700: '#111B5A', 600: '#1A2A7A' },
        // brand colours read the design-system variables; the fallbacks are the original values, so the default look is unchanged
        gold: {
          DEFAULT: 'rgb(var(--hm-g500, 212 175 55) / <alpha-value>)', 300: 'rgb(var(--hm-g300, 230 203 110) / <alpha-value>)', 400: 'rgb(var(--hm-g400, 221 187 78) / <alpha-value>)',
          500: 'rgb(var(--hm-g500, 212 175 55) / <alpha-value>)', 600: 'rgb(var(--hm-g600, 184 150 44) / <alpha-value>)', 700: 'rgb(var(--hm-g700, 143 115 34) / <alpha-value>)',
        },
        brandred: { DEFAULT: 'rgb(var(--hm-red, 200 16 46) / <alpha-value>)', 600: 'rgb(var(--hm-red-lo, 166 13 38) / <alpha-value>)' },
        ink: 'rgb(var(--c-ink) / <alpha-value>)',
        paper: 'rgb(var(--c-paper) / <alpha-value>)',
        surface: 'rgb(var(--c-surface) / <alpha-value>)',
        line: 'rgb(var(--c-line) / <alpha-value>)',
        muted: 'rgb(var(--c-muted) / <alpha-value>)',
        accent: 'rgb(var(--c-accent) / <alpha-value>)',
      },
      fontFamily: { cairo: ['Cairo', 'system-ui', 'sans-serif'] },
      boxShadow: {
        glow: '0 0 0 1px rgb(212 175 55 / .25), 0 12px 40px -12px rgb(212 175 55 / .35)',
        deep: '0 20px 50px -20px rgb(0 0 0 / .6)',
      },
    },
  },
  plugins: [],
};
