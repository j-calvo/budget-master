export const THEME_COLORS = {
  emerald: '#050A07',
  carbon: '#090D16',
  alabaster: '#D6D1C4',
};

export function getThemeColor(theme) {
  return Object.prototype.hasOwnProperty.call(THEME_COLORS, theme)
    ? THEME_COLORS[theme]
    : THEME_COLORS.emerald;
}

export function syncThemeColorMeta(theme, doc = typeof document !== 'undefined' ? document : null) {
  const color = getThemeColor(theme);
  if (!doc) return color;

  let meta = doc.querySelector('meta[name="theme-color"]');
  if (!meta) {
    meta = doc.createElement('meta');
    meta.setAttribute('name', 'theme-color');
    doc.head?.appendChild(meta);
  }
  meta.setAttribute('content', color);
  return color;
}
