/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#080a14", deep: "#0e1124", periwinkle: "#8b9cff", gold: "#f2c46d", rose: "#ff8fa3",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "var(--font-deva)", "var(--font-guru)", "system-ui", "sans-serif"],
        serif: ["var(--font-serif)", "var(--font-deva)", "var(--font-guru)", "Georgia", "serif"],
      },
    },
  },
  plugins: [],
};
