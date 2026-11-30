import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './app/**/*.{js,ts,jsx,tsx,mdx}',
    './pages/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        background: 'rgb(var(--color-background) / <alpha-value>)',
        surface: {
          DEFAULT: 'rgb(var(--color-surface) / <alpha-value>)',
          muted: 'rgb(var(--color-surface-muted) / <alpha-value>)',
          subtle: 'rgb(var(--color-surface-subtle) / <alpha-value>)',
        },
        foreground: {
          DEFAULT: 'rgb(var(--color-foreground) / <alpha-value>)',
          muted: 'rgb(var(--color-foreground-muted) / <alpha-value>)',
          subtle: 'rgb(var(--color-foreground-subtle) / <alpha-value>)',
        },
        primary: {
          DEFAULT: 'rgb(var(--color-primary) / <alpha-value>)',
          hover: 'rgb(var(--color-primary-hover) / <alpha-value>)',
          foreground: 'rgb(var(--color-primary-foreground) / <alpha-value>)',
        },
        secondary: {
          DEFAULT: 'rgb(var(--color-secondary) / <alpha-value>)',
          hover: 'rgb(var(--color-secondary-hover) / <alpha-value>)',
          foreground: 'rgb(var(--color-secondary-foreground) / <alpha-value>)',
        },
        accent: {
          DEFAULT: 'rgb(var(--color-accent) / <alpha-value>)',
          foreground: 'rgb(var(--color-accent-foreground) / <alpha-value>)',
          subtle: 'rgb(var(--color-accent-subtle) / <alpha-value>)',
        },
        border: {
          DEFAULT: 'rgb(var(--color-border) / <alpha-value>)',
          strong: 'rgb(var(--color-border-strong) / <alpha-value>)',
        },
        ring: 'rgb(var(--color-ring) / <alpha-value>)',
        success: {
          bg: 'rgb(var(--color-success-bg) / <alpha-value>)',
          border: 'rgb(var(--color-success-border) / <alpha-value>)',
          fg: 'rgb(var(--color-success-fg) / <alpha-value>)',
        },
        warning: {
          bg: 'rgb(var(--color-warning-bg) / <alpha-value>)',
          border: 'rgb(var(--color-warning-border) / <alpha-value>)',
          fg: 'rgb(var(--color-warning-fg) / <alpha-value>)',
        },
        danger: {
          bg: 'rgb(var(--color-danger-bg) / <alpha-value>)',
          border: 'rgb(var(--color-danger-border) / <alpha-value>)',
          fg: 'rgb(var(--color-danger-fg) / <alpha-value>)',
          solid: 'rgb(var(--color-danger-solid) / <alpha-value>)',
          'solid-hover': 'rgb(var(--color-danger-solid-hover) / <alpha-value>)',
        },
        info: {
          bg: 'rgb(var(--color-info-bg) / <alpha-value>)',
          border: 'rgb(var(--color-info-border) / <alpha-value>)',
          fg: 'rgb(var(--color-info-fg) / <alpha-value>)',
        },
        provenance: {
          'user-bg': 'rgb(var(--color-provenance-user-bg) / <alpha-value>)',
          'user-border': 'rgb(var(--color-provenance-user-border) / <alpha-value>)',
          'user-fg': 'rgb(var(--color-provenance-user-fg) / <alpha-value>)',
          'official-bg': 'rgb(var(--color-provenance-official-bg) / <alpha-value>)',
          'official-border': 'rgb(var(--color-provenance-official-border) / <alpha-value>)',
          'official-fg': 'rgb(var(--color-provenance-official-fg) / <alpha-value>)',
          'estimate-bg': 'rgb(var(--color-provenance-estimate-bg) / <alpha-value>)',
          'estimate-border': 'rgb(var(--color-provenance-estimate-border) / <alpha-value>)',
          'estimate-fg': 'rgb(var(--color-provenance-estimate-fg) / <alpha-value>)',
          'assumption-bg': 'rgb(var(--color-provenance-assumption-bg) / <alpha-value>)',
          'assumption-border': 'rgb(var(--color-provenance-assumption-border) / <alpha-value>)',
          'assumption-fg': 'rgb(var(--color-provenance-assumption-fg) / <alpha-value>)',
        },
        brand: {
          50: '#f0f9ff',
          100: '#e0f2fe',
          500: '#0ea5e9',
          600: '#0284c7',
          700: '#0369a1',
          900: '#0c4a6e',
        },
      },
      borderRadius: {
        sm: 'var(--radius-sm)',
        md: 'var(--radius-md)',
        lg: 'var(--radius-lg)',
      },
      boxShadow: {
        sm: 'var(--shadow-sm)',
        md: 'var(--shadow-md)',
        lg: 'var(--shadow-lg)',
      },
    },
  },
  plugins: [],
};

export default config;
