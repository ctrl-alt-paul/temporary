export const tokens = {
  colors: {
    bg: {
      primary: '#0D0D0F',
      secondary: '#121214',
      tertiary: '#1A1A1D',
      glass: 'rgba(18, 18, 20, 0.8)',
    },
    text: {
      primary: '#FAFAFA',
      secondary: '#A1A1AA',
      tertiary: '#71717A',
    },
    accent: {
      cyan: '#00D9FF',
      purple: '#A855F7',
      green: '#10B981',
      red: '#EF4444',
      yellow: '#F59E0B',
    },
    border: {
      DEFAULT: '#27272A',
      subtle: 'rgba(255, 255, 255, 0.05)',
    },
  },
  spacing: {
    xs: '4px',
    sm: '8px',
    md: '16px',
    lg: '24px',
    xl: '32px',
    '2xl': '48px',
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
} as const

export type Tokens = typeof tokens
