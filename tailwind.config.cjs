/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,ts,jsx,tsx,html}'],
  theme: {
    extend: {
      colors: {
        'chat-bg': '#1a1a2e',
        'chat-surface': '#16213e',
        'chat-primary': '#0f3460',
        'chat-accent': '#e94560',
        'chat-user': '#0f3460',
        'chat-ai': '#16213e',
      },
    },
  },
  plugins: [
    require('@tailwindcss/typography'),
  ],
};
