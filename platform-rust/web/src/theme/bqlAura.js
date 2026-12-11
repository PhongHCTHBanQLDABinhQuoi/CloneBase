import { definePreset } from '@primeuix/themes';
import Aura from '@primeuix/themes/aura';

/**
 * Preset Aura 1.x (PrimeVue 4) tùy biến theo bản sắc Ban QLDA (Navy #0f172a + Teal #0369a1)
 * và tinh thần Linear / Vercel / Stripe: bo góc 8-12px, viền hairline, bóng tinh tế, tương phản cao Light+Dark.
 */
export const BqlAuraPreset = definePreset(Aura, {
  semantic: {
    primary: {
      50: '#f0f9ff',
      100: '#e0f2fe',
      200: '#bae6fd',
      300: '#7dd3fc',
      400: '#38bdf8',
      500: '#0369a1',
      600: '#075985',
      700: '#0c4a6e',
      800: '#082f49',
      900: '#0f172a',
      950: '#090d16'
    },
    focusRing: {
      width: '2px',
      style: 'solid',
      color: '{primary.500}',
      offset: '2px'
    },
    colorScheme: {
      light: {
        primary: {
          color: '#0369a1',
          inverseColor: '#ffffff',
          hoverColor: '#075985',
          activeColor: '#0c4a6e'
        },
        highlight: {
          background: '#e0f2fe',
          focusBackground: '#bae6fd',
          color: '#075985',
          focusColor: '#0c4a6e'
        },
        formField: {
          background: '#ffffff',
          disabledBackground: '#f1f5f9',
          filledBackground: '#f8fafc',
          filledHoverBackground: '#f1f5f9',
          filledFocusBackground: '#ffffff',
          borderColor: '#cbd5e1',
          hoverBorderColor: '#94a3b8',
          focusBorderColor: '#0369a1',
          color: '#0f172a',
          placeholderColor: '#64748b',
          borderRadius: '8px',
          paddingX: '12px',
          paddingY: '8px'
        },
        surface: {
          0: '#ffffff',
          50: '#f8fafc',
          100: '#f1f5f9',
          200: '#e2e8f0',
          300: '#cbd5e1',
          400: '#94a3b8',
          500: '#64748b',
          600: '#475569',
          700: '#334155',
          800: '#1e293b',
          900: '#0f172a',
          950: '#090d16'
        }
      },
      dark: {
        primary: {
          color: '#0284c7',
          inverseColor: '#ffffff',
          hoverColor: '#0369a1',
          activeColor: '#075985'
        },
        highlight: {
          background: 'rgba(56, 189, 248, 0.16)',
          focusBackground: 'rgba(56, 189, 248, 0.24)',
          color: '#bae6fd',
          focusColor: '#e0f2fe'
        },
        formField: {
          background: '#111c30',
          disabledBackground: '#0b1220',
          filledBackground: '#162238',
          filledHoverBackground: '#1e293b',
          filledFocusBackground: '#111c30',
          borderColor: '#334155',
          hoverBorderColor: '#475569',
          focusBorderColor: '#38bdf8',
          color: '#f8fafc',
          placeholderColor: '#94a3b8',
          borderRadius: '8px',
          paddingX: '12px',
          paddingY: '8px'
        },
        surface: {
          0: '#0f172a',
          50: '#090d16',
          100: '#111c30',
          200: '#1e293b',
          300: '#334155',
          400: '#475569',
          500: '#64748b',
          600: '#94a3b8',
          700: '#cbd5e1',
          800: '#e2e8f0',
          900: '#f1f5f9',
          950: '#f8fafc'
        }
      }
    }
  }
});
