import type { AppTheme } from '../types/vpn';

export interface ThemePalette {
  theme: AppTheme;
  // Screen / Backdrop & Header
  backdropBg: string;
  headerGradient: string;
  headerSubtleText: string;
  footerBg: string;
  footerStrokeHex: string;
  footerDivider: string;
  footerSubtext: string;
  // Page / Modal Surface
  pageBgGradient: string;
  modalSurface: string;
  modalHeaderGradient: string;
  modalDivider: string;
  modalSubBg: string;
  // Cards & Text
  cardBg: string;
  cardBorder: string;
  cardHoverBorder: string;
  cardSelectedBg: string;
  cardTitle: string;
  cardBody: string;
  cardMuted: string;
  // Icon & Accent Treatments
  iconTileBg: string;
  iconAccentText: string;
  accentText: string;
  accentHex: string;
  accentStrongHex: string;
  accentDarkHex: string;
  accentLightHex: string;
  // Controls & Buttons
  primaryButtonGradient: string;
  primaryButtonSolid: string;
  primaryBadgeBg: string;
  checkboxAccent: string;
  inputFocusRing: string;
  progressGradient: string;
  // Decorative Waves (Update screen)
  wavePrimaryHex: string;
  waveSecondaryHex: string;
  pillDivider: string;
  // Info Box / Log Terminal
  infoBoxBg: string;
  infoBoxText: string;
  logBoxBg: string;
  // Welcome Popup Specifics
  welcomeCardBorder: string;
  welcomeHeroGradient: string;
  welcomeBadgeBg: string;
  welcomeBadgeBorder: string;
  welcomeBannerGradient: string;
  welcomeAccentSpan: string;
  welcomeSubtext: string;
  welcomeStripGradient: string;
  welcomeTextDark: string;
  welcomeFooterBg: string;
  welcomeOkGradient: string;
  // Banner on Home
  homeBannerBorder: string;
  homeBannerText: string;
  homeBannerIconBg: string;
  // Dark mode flag for high-contrast adjustments
  isDark: boolean;
}

const PALETTES: Record<AppTheme, ThemePalette> = {
  magenta: {
    theme: 'magenta',
    backdropBg: 'bg-[#7d106c]',
    headerGradient: 'bg-gradient-to-r from-[#8e147b] via-[#ab1d96] to-[#8e147b]',
    headerSubtleText: 'text-[#ff9ef0]',
    footerBg: 'bg-[#780f68]',
    footerStrokeHex: '#e85bd3',
    footerDivider: 'bg-pink-400/40',
    footerSubtext: 'text-pink-100',
    pageBgGradient: 'bg-gradient-to-b from-[#fdf4fc] via-[#fae8f8] to-[#f4daf1] text-[#3b0734]',
    modalSurface: 'bg-white text-slate-900 border-pink-200',
    modalHeaderGradient: 'bg-gradient-to-r from-[#8e147b] via-[#ab1d96] to-[#8e147b]',
    modalDivider: 'border-pink-100',
    modalSubBg: 'bg-fuchsia-50/70',
    cardBg: 'bg-white',
    cardBorder: 'border-[#f0c8ea]',
    cardHoverBorder: 'hover:border-[#ab1d96]/60',
    cardSelectedBg: 'bg-fuchsia-50/90',
    cardTitle: 'text-[#3b0734]',
    cardBody: 'text-[#5b1d52]',
    cardMuted: 'text-[#7b3a72]',
    iconTileBg: 'bg-fuchsia-50',
    iconAccentText: 'text-[#ab1d96]',
    accentText: 'text-[#9b1988]',
    accentHex: '#ab1d96',
    accentStrongHex: '#841373',
    accentDarkHex: '#630b55',
    accentLightHex: '#f472b6',
    primaryButtonGradient: 'bg-gradient-to-r from-[#c026d3] via-[#ab1d96] to-[#841373]',
    primaryButtonSolid: 'bg-[#ab1d96] hover:bg-[#92157f]',
    primaryBadgeBg: 'bg-[#ab1d96]',
    checkboxAccent: 'accent-[#ab1d96]',
    inputFocusRing: 'focus:ring-[#ab1d96]',
    progressGradient: 'bg-gradient-to-r from-[#ab1d96] to-emerald-400',
    wavePrimaryHex: '#f0abfc',
    waveSecondaryHex: '#f5d0fe',
    pillDivider: 'bg-[#ab1d96]/35',
    infoBoxBg: 'bg-fuchsia-50 border-[#e5b3df]',
    infoBoxText: 'text-[#4a0e42]',
    logBoxBg: 'bg-[#280723] border-[#611555]',
    welcomeCardBorder: 'border-fuchsia-300/80',
    welcomeHeroGradient: 'bg-gradient-to-b from-[#5e0b52] via-[#8e147b] to-[#ab1d96]',
    welcomeBadgeBg: 'bg-[#6b0d5d]/90',
    welcomeBadgeBorder: 'border-pink-300/45',
    welcomeBannerGradient: 'bg-gradient-to-r from-[#7d106c]/90 via-[#9b1988]/90 to-[#7d106c]/90',
    welcomeAccentSpan: 'text-pink-200',
    welcomeSubtext: 'text-pink-100',
    welcomeStripGradient: 'bg-gradient-to-r from-[#ab1d96] via-[#c026d3] to-[#9333ea]',
    welcomeTextDark: 'text-[#4a0b41]',
    welcomeFooterBg: 'bg-[#6b0d5d]',
    welcomeOkGradient: 'bg-gradient-to-r from-[#e879f9] via-[#c026d3] to-[#ab1d96]',
    homeBannerBorder: 'border-pink-200',
    homeBannerText: 'text-[#4a0b41]',
    homeBannerIconBg: 'bg-[#ab1d96]',
    isDark: false,
  },
  dark: {
    theme: 'dark',
    backdropBg: 'bg-[#12081a]',
    headerGradient: 'bg-gradient-to-r from-[#180b21] via-[#281338] to-[#180b21]',
    headerSubtleText: 'text-[#d8b4fe]',
    footerBg: 'bg-[#12071b]',
    footerStrokeHex: '#9333ea',
    footerDivider: 'bg-purple-500/40',
    footerSubtext: 'text-purple-200',
    pageBgGradient: 'bg-gradient-to-b from-[#1a0d26] via-[#14091e] to-[#0d0514] text-slate-100',
    modalSurface: 'bg-[#1b0e26] text-slate-100 border-purple-900/70',
    modalHeaderGradient: 'bg-gradient-to-r from-[#22112e] via-[#341a46] to-[#22112e]',
    modalDivider: 'border-purple-900/60',
    modalSubBg: 'bg-[#13091c]',
    cardBg: 'bg-[#241333]',
    cardBorder: 'border-purple-800/60',
    cardHoverBorder: 'hover:border-purple-400/70',
    cardSelectedBg: 'bg-purple-900/60',
    cardTitle: 'text-white',
    cardBody: 'text-purple-100',
    cardMuted: 'text-purple-300',
    iconTileBg: 'bg-purple-950/90',
    iconAccentText: 'text-purple-300',
    accentText: 'text-purple-300',
    accentHex: '#a855f7',
    accentStrongHex: '#7e22ce',
    accentDarkHex: '#4c1d95',
    accentLightHex: '#d8b4fe',
    primaryButtonGradient: 'bg-gradient-to-r from-[#7e22ce] via-[#6b21a8] to-[#4c1d95]',
    primaryButtonSolid: 'bg-[#7e22ce] hover:bg-[#6b21a8]',
    primaryBadgeBg: 'bg-[#7e22ce]',
    checkboxAccent: 'accent-[#a855f7]',
    inputFocusRing: 'focus:ring-purple-500',
    progressGradient: 'bg-gradient-to-r from-purple-500 to-emerald-400',
    wavePrimaryHex: '#3b1d54',
    waveSecondaryHex: '#2c1440',
    pillDivider: 'bg-purple-400/40',
    infoBoxBg: 'bg-[#2a173b] border-purple-700/60',
    infoBoxText: 'text-purple-100',
    logBoxBg: 'bg-[#0b0411] border-purple-900/70',
    welcomeCardBorder: 'border-purple-500/60',
    welcomeHeroGradient: 'bg-gradient-to-b from-[#12071b] via-[#22112e] to-[#341a46]',
    welcomeBadgeBg: 'bg-[#1a0b24]/90',
    welcomeBadgeBorder: 'border-purple-400/40',
    welcomeBannerGradient: 'bg-gradient-to-r from-[#2e1542]/95 via-[#43205e]/95 to-[#2e1542]/95',
    welcomeAccentSpan: 'text-purple-300',
    welcomeSubtext: 'text-purple-200',
    welcomeStripGradient: 'bg-gradient-to-r from-[#6b21a8] via-[#7e22ce] to-[#9333ea]',
    welcomeTextDark: 'text-white',
    welcomeFooterBg: 'bg-[#14081e]',
    welcomeOkGradient: 'bg-gradient-to-r from-[#a855f7] via-[#7e22ce] to-[#581c87]',
    homeBannerBorder: 'border-purple-300/60',
    homeBannerText: 'text-[#22112e]',
    homeBannerIconBg: 'bg-[#3b1d54]',
    isDark: true,
  },
  green: {
    theme: 'green',
    backdropBg: 'bg-[#033d2d]',
    headerGradient: 'bg-gradient-to-r from-[#034433] via-[#065f46] to-[#034433]',
    headerSubtleText: 'text-[#6ee7b7]',
    footerBg: 'bg-[#023829]',
    footerStrokeHex: '#34d399',
    footerDivider: 'bg-emerald-400/40',
    footerSubtext: 'text-emerald-100',
    pageBgGradient: 'bg-gradient-to-b from-[#f0fdf8] via-[#e2faef] to-[#d2f5e6] text-[#052e22]',
    modalSurface: 'bg-white text-slate-900 border-emerald-200',
    modalHeaderGradient: 'bg-gradient-to-r from-[#034433] via-[#065f46] to-[#034433]',
    modalDivider: 'border-emerald-100',
    modalSubBg: 'bg-emerald-50/70',
    cardBg: 'bg-white',
    cardBorder: 'border-[#b7ebd5]',
    cardHoverBorder: 'hover:border-[#059669]/60',
    cardSelectedBg: 'bg-emerald-50/90',
    cardTitle: 'text-[#052e22]',
    cardBody: 'text-[#114a39]',
    cardMuted: 'text-[#2b6b57]',
    iconTileBg: 'bg-emerald-50',
    iconAccentText: 'text-[#059669]',
    accentText: 'text-[#047857]',
    accentHex: '#059669',
    accentStrongHex: '#065f46',
    accentDarkHex: '#064e3b',
    accentLightHex: '#34d399',
    primaryButtonGradient: 'bg-gradient-to-r from-[#10b981] via-[#059669] to-[#065f46]',
    primaryButtonSolid: 'bg-[#059669] hover:bg-[#047857]',
    primaryBadgeBg: 'bg-[#059669]',
    checkboxAccent: 'accent-[#059669]',
    inputFocusRing: 'focus:ring-emerald-500',
    progressGradient: 'bg-gradient-to-r from-emerald-500 to-teal-400',
    wavePrimaryHex: '#6ee7b7',
    waveSecondaryHex: '#a7f3d0',
    pillDivider: 'bg-emerald-500/35',
    infoBoxBg: 'bg-emerald-50 border-[#a7e6cb]',
    infoBoxText: 'text-[#063d2d]',
    logBoxBg: 'bg-[#02241b] border-[#0b5641]',
    welcomeCardBorder: 'border-emerald-300/80',
    welcomeHeroGradient: 'bg-gradient-to-b from-[#022c22] via-[#044a37] to-[#065f46]',
    welcomeBadgeBg: 'bg-[#033b2c]/90',
    welcomeBadgeBorder: 'border-emerald-300/40',
    welcomeBannerGradient: 'bg-gradient-to-r from-[#064e3b]/90 via-[#047857]/90 to-[#064e3b]/90',
    welcomeAccentSpan: 'text-emerald-300',
    welcomeSubtext: 'text-emerald-100',
    welcomeStripGradient: 'bg-gradient-to-r from-[#059669] via-[#10b981] to-[#0d9488]',
    welcomeTextDark: 'text-[#043628]',
    welcomeFooterBg: 'bg-[#033b2c]',
    welcomeOkGradient: 'bg-gradient-to-r from-[#34d399] via-[#10b981] to-[#059669]',
    homeBannerBorder: 'border-emerald-200',
    homeBannerText: 'text-[#043628]',
    homeBannerIconBg: 'bg-[#059669]',
    isDark: false,
  },
  blue: {
    theme: 'blue',
    backdropBg: 'bg-[#120b73]',
    headerGradient: 'bg-gradient-to-r from-[#120b73] via-[#2014ba] to-[#120b73]',
    headerSubtleText: 'text-[#93c5fd]',
    footerBg: 'bg-[#100a66]',
    footerStrokeHex: '#60a5fa',
    footerDivider: 'bg-indigo-400/40',
    footerSubtext: 'text-indigo-100',
    pageBgGradient: 'bg-gradient-to-b from-[#eef0ff] via-[#e4e8ff] to-[#d9dfff] text-[#110d4f]',
    modalSurface: 'bg-white text-slate-900 border-indigo-200',
    modalHeaderGradient: 'bg-gradient-to-r from-[#120b73] via-[#2014ba] to-[#120b73]',
    modalDivider: 'border-indigo-100',
    modalSubBg: 'bg-indigo-50/70',
    cardBg: 'bg-white',
    cardBorder: 'border-[#c4c9f8]',
    cardHoverBorder: 'hover:border-[#2014ba]/60',
    cardSelectedBg: 'bg-indigo-50/90',
    cardTitle: 'text-[#110d4f]',
    cardBody: 'text-[#221d6b]',
    cardMuted: 'text-[#433e8c]',
    iconTileBg: 'bg-indigo-50',
    iconAccentText: 'text-[#2014ba]',
    accentText: 'text-[#2014ba]',
    accentHex: '#2014ba',
    accentStrongHex: '#190f99',
    accentDarkHex: '#120b73',
    accentLightHex: '#818cf8',
    primaryButtonGradient: 'bg-gradient-to-r from-[#3124db] via-[#2014ba] to-[#140c85]',
    primaryButtonSolid: 'bg-[#2014ba] hover:bg-[#190f99]',
    primaryBadgeBg: 'bg-[#2014ba]',
    checkboxAccent: 'accent-[#2014ba]',
    inputFocusRing: 'focus:ring-[#2014ba]',
    progressGradient: 'bg-gradient-to-r from-[#3124db] to-emerald-400',
    wavePrimaryHex: '#a5b4fc',
    waveSecondaryHex: '#c7d2fe',
    pillDivider: 'bg-[#2014ba]/35',
    infoBoxBg: 'bg-indigo-50 border-[#b9bff7]',
    infoBoxText: 'text-[#16115c]',
    logBoxBg: 'bg-[#09063b] border-[#1f1687]',
    welcomeCardBorder: 'border-indigo-300/80',
    welcomeHeroGradient: 'bg-gradient-to-b from-[#0d0759] via-[#190f99] to-[#2014ba]',
    welcomeBadgeBg: 'bg-[#120b73]/90',
    welcomeBadgeBorder: 'border-indigo-300/40',
    welcomeBannerGradient: 'bg-gradient-to-r from-[#190f99]/90 via-[#3124db]/90 to-[#190f99]/90',
    welcomeAccentSpan: 'text-indigo-200',
    welcomeSubtext: 'text-indigo-100',
    welcomeStripGradient: 'bg-gradient-to-r from-[#2014ba] via-[#3730a3] to-[#4f46e5]',
    welcomeTextDark: 'text-[#110d4f]',
    welcomeFooterBg: 'bg-[#120b73]',
    welcomeOkGradient: 'bg-gradient-to-r from-[#6366f1] via-[#3124db] to-[#2014ba]',
    homeBannerBorder: 'border-indigo-200',
    homeBannerText: 'text-[#110d4f]',
    homeBannerIconBg: 'bg-[#2014ba]',
    isDark: false,
  },
};

export function getThemePalette(theme: AppTheme = 'magenta'): ThemePalette {
  return PALETTES[theme] || PALETTES.magenta;
}
