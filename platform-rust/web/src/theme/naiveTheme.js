import { darkTheme } from 'naive-ui';

const FONT_SANS = '"Be Vietnam Pro", "Segoe UI", system-ui, Roboto, sans-serif';
const FONT_MONO = 'ui-monospace, "Cascadia Code", Consolas, monospace';

const SHARED_COMMON = {
  fontFamily: FONT_SANS,
  fontFamilyMono: FONT_MONO,
  fontSize: '14px',
  fontSizeSmall: '13px',
  fontSizeMedium: '14px',
  fontSizeLarge: '15px',
  borderRadius: '8px',
  borderRadiusSmall: '6px',
  heightSmall: '32px',
  heightMedium: '36px',
  heightLarge: '42px'
};

export const lightThemeOverrides = {
  common: {
    ...SHARED_COMMON,
    primaryColor: '#0369a1',
    primaryColorHover: '#075985',
    primaryColorPressed: '#0c4a6e',
    primaryColorSuppl: '#0284c7',
    infoColor: '#1d4ed8',
    infoColorHover: '#1e40af',
    infoColorPressed: '#1e3a8a',
    successColor: '#047857',
    successColorHover: '#065f46',
    successColorPressed: '#064e3b',
    warningColor: '#b45309',
    warningColorHover: '#92400e',
    warningColorPressed: '#78350f',
    errorColor: '#be123c',
    errorColorHover: '#9f1239',
    errorColorPressed: '#881337',
    bodyColor: '#f4f6fa',
    cardColor: '#ffffff',
    modalColor: '#ffffff',
    popoverColor: '#ffffff',
    tableColor: '#ffffff',
    tableColorHover: '#f8fafc',
    tableColorStriped: '#f8fafc',
    tableHeaderColor: '#f8fafc',
    inputColor: '#ffffff',
    inputColorDisabled: '#f1f5f9',
    borderColor: '#e2e8f0',
    dividerColor: '#e2e8f0',
    textColorBase: '#0f172a',
    textColor1: '#0f172a',
    textColor2: '#334155',
    textColor3: '#64748b',
    placeholderColor: '#64748b',
    boxShadow1: '0 1px 2px rgba(15, 23, 42, 0.05)',
    boxShadow2: '0 8px 24px rgba(15, 23, 42, 0.10)',
    boxShadow3: '0 20px 48px rgba(15, 23, 42, 0.18)'
  },
  Button: {
    fontWeight: '600',
    borderRadiusMedium: '8px',
    borderRadiusSmall: '7px',
    borderRadiusLarge: '9px'
  },
  Card: {
    borderRadius: '12px',
    borderColor: '#e2e8f0',
    paddingMedium: '20px 22px'
  },
  DataTable: {
    borderRadius: '12px',
    thColor: '#f8fafc',
    thTextColor: '#475569',
    thFontWeight: '700',
    tdColor: '#ffffff',
    tdColorHover: '#f8fafc',
    borderColor: '#e2e8f0',
    thPaddingMedium: '11px 14px',
    tdPaddingMedium: '12px 14px'
  },
  Drawer: {
    bodyPadding: '18px 20px',
    headerPadding: '16px 20px',
    footerPadding: '14px 20px'
  },
  Modal: {
    borderRadius: '14px',
    boxShadow: '0 20px 48px rgba(15, 23, 42, 0.18)'
  },
  Input: {
    color: '#ffffff',
    colorFocus: '#ffffff',
    borderRadius: '8px',
    border: '1px solid #cbd5e1',
    borderHover: '1px solid #94a3b8',
    borderFocus: '1px solid #0369a1',
    boxShadowFocus: '0 0 0 3px rgba(3, 105, 161, 0.18)'
  },
  Select: {
    peers: {
      InternalSelection: {
        borderRadius: '8px',
        border: '1px solid #cbd5e1',
        borderHover: '1px solid #94a3b8',
        borderActive: '1px solid #0369a1',
        borderFocus: '1px solid #0369a1',
        boxShadowFocus: '0 0 0 3px rgba(3, 105, 161, 0.18)',
        boxShadowActive: '0 0 0 3px rgba(3, 105, 161, 0.18)'
      }
    }
  }
};

export const darkThemeOverrides = {
  common: {
    ...SHARED_COMMON,
    primaryColor: '#0284c7',
    primaryColorHover: '#38bdf8',
    primaryColorPressed: '#0369a1',
    primaryColorSuppl: '#0ea5e9',
    infoColor: '#60a5fa',
    successColor: '#34d399',
    warningColor: '#fbbf24',
    errorColor: '#fb7185',
    bodyColor: '#090d16',
    cardColor: '#0f172a',
    modalColor: '#0f172a',
    popoverColor: '#111c30',
    tableColor: '#0f172a',
    tableColorHover: '#162238',
    tableColorStriped: '#111c30',
    tableHeaderColor: '#111c30',
    inputColor: '#111c30',
    inputColorDisabled: '#0b1220',
    borderColor: '#1e293b',
    dividerColor: '#1e293b',
    textColorBase: '#f8fafc',
    textColor1: '#f8fafc',
    textColor2: '#cbd5e1',
    textColor3: '#94a3b8',
    placeholderColor: '#94a3b8',
    boxShadow1: '0 1px 2px rgba(0, 0, 0, 0.35)',
    boxShadow2: '0 10px 28px rgba(0, 0, 0, 0.45)',
    boxShadow3: '0 24px 56px rgba(0, 0, 0, 0.65)'
  },
  Button: {
    fontWeight: '600',
    borderRadiusMedium: '8px',
    borderRadiusSmall: '7px',
    borderRadiusLarge: '9px'
  },
  Card: {
    borderRadius: '12px',
    borderColor: '#1e293b',
    paddingMedium: '20px 22px'
  },
  DataTable: {
    borderRadius: '12px',
    thColor: '#111c30',
    thTextColor: '#cbd5e1',
    thFontWeight: '700',
    tdColor: '#0f172a',
    tdColorHover: '#162238',
    borderColor: '#1e293b',
    thPaddingMedium: '11px 14px',
    tdPaddingMedium: '12px 14px'
  },
  Drawer: {
    color: '#0f172a',
    bodyPadding: '18px 20px',
    headerPadding: '16px 20px',
    footerPadding: '14px 20px'
  },
  Modal: {
    color: '#0f172a',
    borderRadius: '14px',
    boxShadow: '0 24px 56px rgba(0, 0, 0, 0.65)'
  },
  Input: {
    color: '#111c30',
    colorFocus: '#111c30',
    textColor: '#f8fafc',
    placeholderColor: '#94a3b8',
    borderRadius: '8px',
    border: '1px solid #334155',
    borderHover: '1px solid #475569',
    borderFocus: '1px solid #38bdf8',
    boxShadowFocus: '0 0 0 3px rgba(56, 189, 248, 0.25)'
  },
  Select: {
    peers: {
      InternalSelection: {
        color: '#111c30',
        colorActive: '#111c30',
        textColor: '#f8fafc',
        placeholderColor: '#94a3b8',
        borderRadius: '8px',
        border: '1px solid #334155',
        borderHover: '1px solid #475569',
        borderActive: '1px solid #38bdf8',
        borderFocus: '1px solid #38bdf8',
        boxShadowFocus: '0 0 0 3px rgba(56, 189, 248, 0.25)',
        boxShadowActive: '0 0 0 3px rgba(56, 189, 248, 0.25)'
      },
      InternalSelectMenu: {
        color: '#111c30',
        optionTextColor: '#f8fafc',
        optionTextColorActive: '#7dd3fc',
        optionColorPending: '#1e293b',
        optionColorActive: 'rgba(56, 189, 248, 0.16)'
      }
    }
  }
};

export function getNaiveTheme(isDark) {
  return isDark ? darkTheme : null;
}

export function getThemeOverrides(isDark) {
  return isDark ? darkThemeOverrides : lightThemeOverrides;
}
