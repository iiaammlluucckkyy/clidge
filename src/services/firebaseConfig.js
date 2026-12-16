/**
 * ============================================================================
 * CLIDGE FIREBASE CONFIGURATION
 * ============================================================================
 *
 * Security Note: The Faculty Access Key is NO LONGER stored in client code.
 * Faculty key verification runs server-side via /api/register-faculty
 * using the FACULTY_ACCESS_KEY environment variable on Vercel.
 * ============================================================================
 */
export const PASTED_FIREBASE_CONFIG = {
  apiKey: "AIzaSyDlsG-HPbS7bi5skDb-Fo11IIgVerP92cg",
  authDomain: "clidge-test-dd674.firebaseapp.com",
  projectId: "clidge-test-dd674",
  storageBucket: "clidge-test-dd674.firebasestorage.app",
  messagingSenderId: "1048150230987",
  appId: "1:1048150230987:web:51267c6965904dd6b9584e"
};

// ============================================================================
// Internal config resolution (reads PASTED_FIREBASE_CONFIG first, then .env)
// Only reads explicit safe Firebase VITE_* properties (never spreads import.meta.env)
// ============================================================================
const readEnvProp = (prop) => {
  try {
    if (typeof process !== 'undefined' && process.env) {
      return process.env[prop];
    }
  } catch {}
  return '';
};

const isValidApiKey = (key) => {
  if (!key || typeof key !== 'string') return false;
  const trimmed = key.trim();
  if (!trimmed) return false;
  const upper = trimmed.toUpperCase();
  return (
    !upper.includes('DEMO') &&
    !upper.includes('MOCK') &&
    !upper.includes('PLACEHOLDER') &&
    !upper.includes('YOUR') &&
    !upper.includes('EXAMPLE') &&
    !upper.includes('CLIDGE') &&
    trimmed.length >= 30
  );
};

const envApiKey = typeof import.meta !== 'undefined' ? (import.meta.env?.VITE_FIREBASE_API_KEY || '') : readEnvProp('VITE_FIREBASE_API_KEY');
const pastedValid = isValidApiKey(PASTED_FIREBASE_CONFIG.apiKey);
const envValid = isValidApiKey(envApiKey);

export const firebaseConfig = pastedValid
  ? { ...PASTED_FIREBASE_CONFIG }
  : {
      apiKey: envValid ? envApiKey : "",
      authDomain: (typeof import.meta !== 'undefined' ? import.meta.env?.VITE_FIREBASE_AUTH_DOMAIN : readEnvProp('VITE_FIREBASE_AUTH_DOMAIN')) || "",
      projectId: (typeof import.meta !== 'undefined' ? import.meta.env?.VITE_FIREBASE_PROJECT_ID : readEnvProp('VITE_FIREBASE_PROJECT_ID')) || "",
      storageBucket: (typeof import.meta !== 'undefined' ? import.meta.env?.VITE_FIREBASE_STORAGE_BUCKET : readEnvProp('VITE_FIREBASE_STORAGE_BUCKET')) || "",
      messagingSenderId: (typeof import.meta !== 'undefined' ? import.meta.env?.VITE_FIREBASE_MESSAGING_SENDER_ID : readEnvProp('VITE_FIREBASE_MESSAGING_SENDER_ID')) || "",
      appId: (typeof import.meta !== 'undefined' ? import.meta.env?.VITE_FIREBASE_APP_ID : readEnvProp('VITE_FIREBASE_APP_ID')) || ""
    };

export const isFirebaseConfigured = () => {
  // In headless Node unit tests, default to local Demo store so tests stay isolated from production DB
  const isNodeEnv =
    typeof window === 'undefined' &&
    typeof process !== 'undefined' &&
    Boolean(process.versions?.node);
  if (isNodeEnv && process.env?.CLIDGE_ALLOW_NODE_FIREBASE !== 'true') {
    return false;
  }
  if (typeof globalThis !== 'undefined' && globalThis.__CLIDGE_FORCE_DEMO_MODE__) {
    return false;
  }
  // ?localDemo=1 works on the dev server only, never on the published site.
  if (typeof window !== 'undefined' && import.meta.env?.PROD !== true) {
    try {
      if (window.location?.search?.includes('localDemo=1')) {
        window.sessionStorage?.setItem('clidge_local_demo', '1');
        return false;
      }
      if (window.sessionStorage?.getItem('clidge_local_demo') === '1') {
        return false;
      }
    } catch {}
  }

  return Boolean(
    isValidApiKey(firebaseConfig.apiKey) &&
    firebaseConfig.projectId &&
    firebaseConfig.authDomain &&
    firebaseConfig.appId
  );
};
