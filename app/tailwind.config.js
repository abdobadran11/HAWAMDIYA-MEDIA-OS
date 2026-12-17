/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: ['class', '[data-theme="dark"]'],
  theme: {
    extend: {
      colors: {
        navy: { 950: '#04061C', 900: '#070B2E', 800: '#0B1240', 700: '#111B5A', 600: '#1A2A7A' },
        gold: { DEFAULT: '#D4AF37', 300: '#E6CB6E', 400: '#DDBB4E', 500: '#D4AF37', 600: '#B8962C', 700: '#8F7322' },
        brandred: { DEFAULT: '#C8102E', 600: '#A60D26' },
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
