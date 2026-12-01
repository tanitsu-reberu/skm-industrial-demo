import type { Config } from "tailwindcss";
import tailwindcssAnimate from "tailwindcss-animate";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        background: "#0A0A0A",
        surface: "#121212",
        card: "#18181B",
        border: "#27272A",
        primary: "#E30613",
        foreground: "#FFFFFF",
        muted: "#A1A1AA",
      },
      borderRadius: {
        sm: "4px",
        md: "6px",
        lg: "8px",
      },
      fontFamily: {
        sans: ["var(--font-skm)", "Arial", "sans-serif"],
        display: ["var(--font-skm)", "Arial", "sans-serif"],
      },
      boxShadow: {
        red: "0 0 40px rgba(227, 6, 19, 0.18)",
      },
      transitionTimingFunction: {
        premium: "cubic-bezier(0.22, 0.9, 0.32, 1)",
        glide: "cubic-bezier(0.32, 0.72, 0, 1)",
      },
      transitionDuration: {
        250: "250ms",
        350: "350ms",
        380: "380ms",
      },
    },
  },
  plugins: [tailwindcssAnimate],
};

export default config;
