// Privacy notice settings. Bump PRIVACY_NOTICE_VERSION whenever the notice text changes in a
// way that needs students to agree again; it is saved on each new student's profile.
export const PRIVACY_NOTICE_VERSION = '2026-12-26';

// Set VITE_PRIVACY_CONTACT_EMAIL in Vercel (or edit here) to show a real contact address on the
// privacy page. While it is empty the page tells people to ask their college faculty.
export const PRIVACY_CONTACT_EMAIL = (import.meta.env?.VITE_PRIVACY_CONTACT_EMAIL || '').trim();

// Name shown as the person who runs the app. Replace with your own name or organisation.
export const PRIVACY_OPERATOR_NAME =
  (import.meta.env?.VITE_PRIVACY_OPERATOR_NAME || '').trim() || 'The CLIDGE project owner';
