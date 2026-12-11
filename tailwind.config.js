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
        sans: ['Inter', '-apple-system', 'BlinkMacSystemFont', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        brand: {
          navy: '#102F48',
          primary: '#0B4D88',
          royal: '#1665A8',
          blue: '#0B4D88',
          blueHover: '#083B68',
          tint: '#E4F0F6',
          canvas: '#EAF4F7',
          border: '#C8DCE8',
          teal: '#328F81',
          gold: '#A67827',
          amber: '#997027',
          purple: '#6D65A5',
          danger: '#B34F5C',
        },
        emeraldBadge: {
          bg: '#E3F3F0',
          border: '#A9DAD2',
          text: '#1D6B5E',
          teal: '#328F81',
        },
        amberBadge: {
          bg: '#F7EFE1',
          border: '#E5CE9F',
          text: '#A67827',
        },
        roseBadge: {
          bg: '#FBECEB',
          border: '#EABEC3',
          text: '#B34F5C',
        }
      },
      borderRadius: {
        card: '16px',
        pill: '999px',
        control: '12px',
      },
      boxShadow: {
        card: '0 2px 10px rgba(16, 47, 72, 0.05)',
        surface: '0 4px 16px rgba(16, 47, 72, 0.07)',
        modal: '0 24px 48px -12px rgba(16, 47, 72, 0.25)',
      }
    }
  },
  plugins: [],
};
