/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        bg: {
          primary: '#0a0a0f',
          secondary: '#12121a',
          tertiary: '#1a1a28',
          hover: '#222235',
          active: '#2a2a40',
          glass: 'rgba(18, 18, 26, 0.8)',
        },
        text: {
          primary: '#e8e8f0',
          secondary: '#8888aa',
          tertiary: '#555570',
        },
        accent: {
          cyan: '#00f0ff',
          magenta: '#ff00e5',
          green: '#00ff88',
          amber: '#ffaa00',
          red: '#ff3355',
          purple: '#aa55ff',
          blue: '#4488ff',
          yellow: '#f59e0b',
          orange: '#ff6b2b',
        },
        border: {
          DEFAULT: '#2a2a40',
          subtle: '#1a1a28',
        },
        status: {
          'needs-attention': '#ff3355',
          'in-progress': '#00f0ff',
          'on-track': '#00ff88',
          warning: '#ffaa00',
          blocked: '#ff3355',
          completed: 'rgba(0, 255, 136, 0.4)',
          paused: '#aa55ff',
          info: '#4488ff',
        },
        hierarchy: {
          ceo: '#ffaa00',
          cos: '#ffaa00',
          department: '#aa55ff',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
      },
      spacing: {
        'xs': '4px',
        'sm': '8px',
        'md': '16px',
        'lg': '24px',
        'xl': '32px',
        '2xl': '48px',
      },
      borderRadius: {
        'sm': '4px',
        'md': '8px',
        'lg': '12px',
      },
      backdropBlur: {
        'glass': '12px',
      },
      boxShadow: {
        'glow-cyan': '0 0 8px rgba(0, 240, 255, 0.3), 0 0 20px rgba(0, 240, 255, 0.1)',
        'glow-magenta': '0 0 8px rgba(255, 0, 229, 0.3), 0 0 20px rgba(255, 0, 229, 0.1)',
        'glow-green': '0 0 8px rgba(0, 255, 136, 0.3), 0 0 20px rgba(0, 255, 136, 0.1)',
        'glow-amber': '0 0 8px rgba(255, 170, 0, 0.3), 0 0 20px rgba(255, 170, 0, 0.1)',
        'glow-red': '0 0 8px rgba(255, 51, 85, 0.3), 0 0 20px rgba(255, 51, 85, 0.1)',
        'glow-purple': '0 0 8px rgba(170, 85, 255, 0.3), 0 0 20px rgba(170, 85, 255, 0.1)',
      },
      animation: {
        'shimmer': 'shimmer 2s infinite linear',
        'fade-in': 'fadeIn 0.15s ease-out',
        'slide-up': 'slideUp 0.15s ease-out',
        'glow-pulse': 'glowPulse 2s ease-in-out infinite',
      },
      keyframes: {
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        fadeIn: {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        slideUp: {
          '0%': { opacity: '0', transform: 'translateY(8px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        glowPulse: {
          '0%, 100%': { boxShadow: '0 0 8px rgba(0, 240, 255, 0.3)' },
          '50%': { boxShadow: '0 0 16px rgba(0, 240, 255, 0.5), 0 0 32px rgba(0, 240, 255, 0.2)' },
        },
      },
    },
  },
  plugins: [],
}
