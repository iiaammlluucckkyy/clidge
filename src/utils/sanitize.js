/** Escape text before putting it into an HTML string (Leaflet divIcon, popups). */
export const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

/** Allow only #rrggbb colours inside style attributes. */
export const safeColor = (value, fallback = '#06b6d4') =>
  /^#[0-9a-f]{6}$/i.test(value || '') ? value : fallback;

/** Quote a CSV cell and stop spreadsheets from running it as a formula. */
export const csvCell = (value) => {
  let text = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};
