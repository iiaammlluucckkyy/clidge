/**
 * Vercel Serverless Function: Server-side Faculty Access Key validation.
 * Keeps the Faculty Access Key out of the client JS bundle.
 * Set FACULTY_ACCESS_KEY in Vercel Environment Variables.
 */

export default function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ valid: false, error: 'Method Not Allowed' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body || '{}');
    } catch {
      return res.status(400).json({ valid: false, error: 'Invalid JSON payload' });
    }
  }

  const submittedKey = (body?.key || '').trim();
  const primaryKey = process.env.FACULTY_ACCESS_KEY;
  const legacyKey = process.env.ADMIN_PROVISION_SECRET;

  if (!primaryKey && !legacyKey) {
    return res.status(500).json({
      valid: false,
      error: 'FACULTY_ACCESS_KEY environment variable is not configured on the server.'
    });
  }

  const isValid = Boolean(
    submittedKey &&
    ((primaryKey && submittedKey === primaryKey) || (legacyKey && submittedKey === legacyKey))
  );

  if (!isValid) {
    return res.status(403).json({
      valid: false,
      error: 'Invalid Faculty Access Key. Ask the app owner for the secret Faculty Access Key, or sign up as a Student.'
    });
  }

  return res.status(200).json({ valid: true });
}
