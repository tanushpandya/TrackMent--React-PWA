/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['IBM Plex Sans', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        brand: {
          navy: '#0F2236',
          primary: '#1453A6',
          royal: '#1B61BF',
          blue: '#1453A6',
          blueHover: '#10448A',
          tint: '#EFF4FA',
          canvas: '#F7F9FB',
          border: 'rgba(15, 23, 42, 0.08)',
          teal: '#1F7A68',
          gold: '#9E6E1F',
          amber: '#9A6B1D',
          danger: '#B64652',
        },
        emeraldBadge: {
          bg: '#ECF6F3',
          border: 'rgba(31, 122, 104, 0.25)',
          text: '#1D6456',
          teal: '#1F7A68',
        },
        amberBadge: {
          bg: '#FBF5EA',
          border: 'rgba(158, 110, 31, 0.25)',
          text: '#8F6118',
        },
        roseBadge: {
          bg: '#FDF0F1',
          border: 'rgba(182, 70, 82, 0.25)',
          text: '#A63D49',
        },
      },
      borderRadius: {
        tag: '6px',
        control: '8px',
        card: '14px',
      },
      boxShadow: {
        card: '0 1px 2px rgba(15, 23, 42, 0.04)',
        surface: '0 4px 12px rgba(15, 23, 42, 0.06)',
        modal: '0 20px 44px -12px rgba(15, 23, 42, 0.20)',
      },
    },
  },
  plugins: [],
};
