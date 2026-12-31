import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Brand palette sampled from the Optima Energy logo
        brand: {
          50: "#FFF7E8",
          100: "#FFECC6",
          200: "#FFD88C",
          300: "#FFC253",
          400: "#FFB02E",
          DEFAULT: "#FF9C08",
          500: "#F59000",
          600: "#D97E00",
          700: "#B06400",
          800: "#8A4F00",
          900: "#6E3F00",
        },
        ink: {
          DEFAULT: "#000000",
          900: "#0A0A0A",
          800: "#141414",
          700: "#1E1E1E",
          600: "#2A2A2A",
          500: "#3D3D3D",
          400: "#6B6B6B",
          300: "#9A9A9A",
          200: "#C9C9C9",
          100: "#E8E8E8",
          50: "#F5F5F5",
        },
      },
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "-apple-system", "Segoe UI", "sans-serif"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(0,0,0,0.06), 0 8px 24px rgba(0,0,0,0.05)",
        pop: "0 12px 40px rgba(0,0,0,0.16)",
        brand: "0 8px 24px rgba(255,156,8,0.35)",
      },
      keyframes: {
        "fade-in": { from: { opacity: "0", transform: "translateY(6px)" }, to: { opacity: "1", transform: "none" } },
        "slide-up": { from: { opacity: "0", transform: "translateY(16px)" }, to: { opacity: "1", transform: "none" } },
        shimmer: { "100%": { transform: "translateX(100%)" } },
        // Travelling highlight used by the dashboard bar fills.
        shine: {
          "0%": { transform: "translateX(-130%)" },
          "100%": { transform: "translateX(330%)" },
        },
      },
      animation: {
        "fade-in": "fade-in .35s ease both",
        "slide-up": "slide-up .4s cubic-bezier(.16,1,.3,1) both",
        shimmer: "shimmer 1.6s infinite",
        shine: "shine 2.2s linear infinite",
      },
    },
  },
  plugins: [],
};

export default config;
