/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      // theme colors: the values switch between light and dark in src/index.css
      colors: Object.fromEntries(
        ['bg', 'surface', 'surface2', 'line', 'ink', 'ink2', 'sub', 'faint', 'accent', 'onaccent', 'bad', 'warn', 'ok']
          .map(name => [name, `rgb(var(--c-${name}) / <alpha-value>)`])
      ),
      fontFamily: {
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
      }
    },
  },
  plugins: [],
}
