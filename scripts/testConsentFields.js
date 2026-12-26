import assert from 'node:assert/strict';

if (typeof localStorage === 'undefined') {
  const storage = {};
  global.localStorage = {
    getItem: (k) => storage[k] || null,
    setItem: (k, v) => { storage[k] = String(v); },
    removeItem: (k) => { delete storage[k]; },
    clear: () => { Object.keys(storage).forEach((k) => delete storage[k]); }
  };
}

const { registerAccount } = await import('../src/services/authService.js');
const { PRIVACY_NOTICE_VERSION } = await import('../src/config/privacy.js');

// Demo mode: the seeded legacy college MEC001 exists.
const base = {
  name: 'Consent Tester',
  password: 'secret123',
  role: 'student',
  collegeCode: 'MEC001',
  registrationNumber: 'T001',
  department: 'CSE',
  year: 'I Year'
};

const withConsent = await registerAccount({ ...base, email: 'consent.yes@example.com', consentAccepted: true });
assert.equal(withConsent.ageConfirmed, true);
assert.equal(withConsent.consentNoticeVersion, PRIVACY_NOTICE_VERSION);
assert.ok(withConsent.consentAcceptedAt, 'consent time is saved');

const without = await registerAccount({ ...base, email: 'consent.no@example.com' });
assert.equal('consentAcceptedAt' in without, false, 'no consent fields when not ticked');

console.log('consent fields: all checks passed');
