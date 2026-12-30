import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, ArrowLeft } from 'lucide-react';
import {
  PRIVACY_NOTICE_VERSION,
  PRIVACY_CONTACT_EMAIL,
  PRIVACY_OPERATOR_NAME
} from '../config/privacy.js';

const Section = ({ title, children }) => (
  <section className="space-y-2">
    <h2 className="text-base font-extrabold text-navy-950 dark:text-white">{title}</h2>
    <div className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed space-y-2">{children}</div>
  </section>
);

export const PrivacyPage = () => (
  <div className="min-h-screen bg-slate-50 dark:bg-navy-950 font-sans">
    <div className="max-w-3xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-7">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-xs font-bold text-cyan-600 dark:text-cyan-400 hover:underline"
      >
        <ArrowLeft className="w-3.5 h-3.5" /> Back to CLIDGE
      </Link>

      <header className="space-y-2">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-6 h-6 text-cyan-600" />
          <h1 className="text-2xl sm:text-3xl font-extrabold text-navy-950 dark:text-white">Privacy Notice</h1>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">Version {PRIVACY_NOTICE_VERSION}</p>
        <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
          CLIDGE lets students choose to share their live location with faculty of their own college during a class
          session or event. This page explains what is collected, who can see it, and what you can ask us to do.
        </p>
      </header>

      <Section title="Who runs CLIDGE">
        <p>
          {PRIVACY_OPERATOR_NAME} provides CLIDGE for colleges. Your college decides when sessions and events are held
          and which faculty use them. We only use your data to provide the service to your college.
        </p>
      </Section>

      <Section title="What we collect">
        <ul className="list-disc pl-5 space-y-1">
          <li>Your name, email, registration number, department, year and college code, when you sign up.</li>
          <li>
            Your live location (coordinates, accuracy, place name, campus zone and whether it is a restricted zone),
            <strong> only while you tap Start sharing</strong> in a session.
          </li>
          <li>
            A location history during sharing (about one point a minute, or every 10 metres you move), alerts such as
            entering a restricted zone or losing signal, and your join, leave and offline times.
          </li>
        </ul>
      </Section>

      <Section title="Why we use it">
        <p>
          For your college&apos;s educational activities (class and event attendance) and for student safety on campus.
          We do not sell your data, show advertising, or build profiles of you for any other purpose.
        </p>
      </Section>

      <Section title="Who can see it">
        <p>
          You, and faculty of your own college. Faculty of other colleges cannot see it. Faculty see your location live
          and your history for sessions they run.
        </p>
      </Section>

      <Section title="Where it is stored and who helps us">
        <ul className="list-disc pl-5 space-y-1">
          <li>Google Firebase stores your account and data (Mumbai, India region) and handles sign-in.</li>
          <li>Vercel hosts the website.</li>
          <li>
            Map pictures come from map providers. For places outside campus zones, your coordinates are sent to
            OpenStreetMap&apos;s Nominatim service to look up a place name.
          </li>
        </ul>
      </Section>

      <Section title="How long we keep it">
        <p>
          Your live location is replaced with each update. Location history, last known locations and alerts of a session
          are deleted automatically 90 days after the session was created. You can also delete your account and data
          yourself at any time, or ask your college to have it removed. Your profile is kept until you delete your account.
          Attendance records and session reports are your college&apos;s records and stay with the college.
        </p>
      </Section>

      <Section title="Your choices and rights">
        <ul className="list-disc pl-5 space-y-1">
          <li>You can tap Stop sharing at any time. Nothing is shared until you tap Start sharing.</li>
          <li>
            You can delete your account, location history, alerts and event sign-ups yourself: open your Profile and
            choose <strong>Delete my account and data</strong>.
          </li>
          <li>You can also ask us to show or correct your data, or to withdraw your consent.</li>
          <li>We will act on a request within 90 days, and sooner where we can.</li>
          <li>You can complain to us first. If you are not satisfied, you can complain to the Data Protection Board of India.</li>
        </ul>
      </Section>

      <Section title="Students under 18">
        <p>
          If you are under 18, your college is responsible for getting your parent or guardian&apos;s permission before
          you use CLIDGE. At sign-up you confirm that you are 18 or older, or that your college has that permission.
        </p>
      </Section>

      <Section title="Contact">
        {PRIVACY_CONTACT_EMAIL ? (
          <p>
            Send requests and complaints to{' '}
            <a className="font-bold text-cyan-600 dark:text-cyan-400 hover:underline" href={`mailto:${PRIVACY_CONTACT_EMAIL}`}>
              {PRIVACY_CONTACT_EMAIL}
            </a>
            .
          </p>
        ) : (
          <p>Ask your college faculty, who will pass your request on to us.</p>
        )}
      </Section>
    </div>
  </div>
);

export default PrivacyPage;
