export const tokens = {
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
      // Bright terminal variants
      redBright: '#ff5577',
      greenBright: '#33ffaa',
      amberBright: '#ffcc33',
      blueBright: '#66aaff',
      magentaBright: '#ff33ee',
      cyanBright: '#33f5ff',
      whiteBright: '#ffffff',
    },
    border: {
      DEFAULT: '#2a2a40',
      subtle: '#1a1a28',
    },
    /** Status-specific colours for border accents */
    status: {
      needsAttention: '#ff3355',
      inProgress: '#00f0ff',
      onTrack: '#00ff88',
      warning: '#ffaa00',
      blocked: '#ff3355',
      completed: '#00ff8866',
      paused: '#aa55ff',
      info: '#4488ff',
    },
    /** Hierarchy-specific accent colours (for org chart, cards) */
    hierarchy: {
      ceo: '#ffaa00',
      cos: '#ffaa00',
      department: '#aa55ff',
    },
    /** Calendar overlay tints — applied as cell background for cost-intensity heatmap (07d) */
    calendar: {
      costNone: 'transparent',
      costLow:  'rgba(0, 255, 136, 0.06)',   // neon green, very faint (low spend)
      costMid:  'rgba(255, 170, 0, 0.10)',   // amber (around daily average)
      costHigh: 'rgba(255, 51, 85, 0.10)',   // red (over budget)
      costPeak: 'rgba(255, 51, 85, 0.18)',   // red, deeper (well over)
    },
  },
  spacing: {
    xs: '4px',
    sm: '8px',
    md: '16px',
    lg: '24px',
    xl: '32px',
    '2xl': '48px',
    /** Minimum height for a calendar month-view day cell (per spec 03 §4.4) */
    calendarMonthCellMin: '140px',
    /** Small status indicator dot diameter (failure heatmap, per spec 07d §2) */
    indicatorSm: '6px',
  },
  radius: {
    sm: '4px',
    md: '8px',
    lg: '12px',
    full: '9999px',
  },
  motion: {
    fast: '150ms',
    normal: '200ms',
    slow: '300ms',
  },
  zIndex: {
    base: '0',
    dropdown: '100',
    sticky: '200',
    modal: '300',
    toast: '400',
    tooltip: '500',
  },
  /** Box-shadow presets for cards and elevated elements */
  shadow: {
    card: '0 4px 24px rgba(0, 0, 0, 0.2)',
    cardHover: '0 8px 32px rgba(0, 0, 0, 0.3)',
    elevated: '0 8px 40px rgba(0, 0, 0, 0.3)',
  },
  /** Font-size presets (numeric, for non-Tailwind contexts like xterm) */
  fontSize: {
    mono: 14,
  },
  /** Glow box-shadow presets */
  glow: {
    cyan: '0 0 8px rgba(0, 240, 255, 0.3), 0 0 20px rgba(0, 240, 255, 0.1)',
    magenta: '0 0 8px rgba(255, 0, 229, 0.3), 0 0 20px rgba(255, 0, 229, 0.1)',
    green: '0 0 8px rgba(0, 255, 136, 0.3), 0 0 20px rgba(0, 255, 136, 0.1)',
    amber: '0 0 8px rgba(255, 170, 0, 0.3), 0 0 20px rgba(255, 170, 0, 0.1)',
    red: '0 0 8px rgba(255, 51, 85, 0.3), 0 0 20px rgba(255, 51, 85, 0.1)',
    purple: '0 0 8px rgba(170, 85, 255, 0.3), 0 0 20px rgba(170, 85, 255, 0.1)',
    // Text-shadow presets
    textCyan: '0 0 12px rgba(0, 240, 255, 0.4)',
    textGreen: '0 0 10px rgba(0, 255, 136, 0.6)',
  },
} as const

export type Tokens = typeof tokens
