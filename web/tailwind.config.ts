import type { Config } from "tailwindcss";

/**
 * Questbee's look: "Field notes".
 * The logo's amber is the brand; deep moss with faint map contour lines is the
 * stage (sidebar, sign-in); calm sage-tinted paper for the work itself.
 * `gray` is remapped to sage neutrals so every existing class picks this up.
 */
const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        gray: {
          50: "#f6f7f3",
          100: "#eef0ea",
          200: "#e1e5dc",
          300: "#cad1c4",
          400: "#9ca695",
          500: "#717c6d",
          600: "#545e51",
          700: "#3e473c",
          800: "#2a3128",
          900: "#1b211a",
          950: "#101510",
        },
        brand: {
          50: "#fff9eb",
          100: "#fef0c7",
          200: "#fde08a",
          300: "#fcca4d",
          400: "#fbb424",
          500: "#f59e0b",
          600: "#dd8207",
          700: "#b75f09",
          800: "#93490e",
          900: "#783c0f",
        },
        moss: {
          50: "#eef6f1",
          100: "#d5eadd",
          200: "#acd4bc",
          300: "#79b893",
          400: "#4c9a6f",
          500: "#2f7d55",
          600: "#236445",
          700: "#1c4f38",
          800: "#163c2c",
          900: "#10291f",
          950: "#0a1a14",
        },
      },
      fontFamily: {
        sans: ["'Inter Variable'", "system-ui", "sans-serif"],
        display: ["Sora", "'Inter Variable'", "system-ui", "sans-serif"],
        mono: ["'JetBrains Mono'", "ui-monospace", "monospace"],
      },
      boxShadow: {
        soft: "0 1px 2px rgba(16,41,31,.05), 0 6px 18px -10px rgba(16,41,31,.18)",
        lift: "0 2px 4px rgba(16,41,31,.05), 0 18px 40px -18px rgba(16,41,31,.35)",
        glow: "0 10px 30px -8px rgba(245,158,11,.55)",
      },
    },
  },
  plugins: [],
};

export default config;
