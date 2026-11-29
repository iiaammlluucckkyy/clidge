import React from 'react';
import {
  User,
  Mail,
  Hash,
  BookOpen,
  Calendar,
  MapPin,
  Radio,
  Clock,
  Route,
  ExternalLink,
  ShieldAlert,
  Navigation
} from 'lucide-react';
import Modal from '../common/Modal';
import Button from '../common/Button';
import { ALERT_TYPE_LABELS } from '../../services/alertService';

const STATUS_BADGE = {
  LIVE: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300',
  STALE: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300',
  OFFLINE: 'bg-slate-200 text-slate-800 dark:bg-navy-800 dark:text-slate-300',
  STOPPED: 'bg-slate-200 text-slate-800 dark:bg-navy-800 dark:text-slate-300',
  'GPS OFF': 'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300',
  'IN RED ZONE': 'bg-rose-600 text-white',
  'OUTSIDE CAMPUS': 'bg-violet-600 text-white',
  DEMO: 'bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300'
};

export const StudentDetailModal = ({
  isOpen,
  onClose,
  student,
  alerts = [],
  onShowPath,
  onFlyTo
}) => {
  if (!student) return null;

  const studentUid = student.studentUid || student.id;
  const studentAlerts = alerts.filter(a => a.studentUid === studentUid);
  const violationCount = studentAlerts.filter(
    a => a.type === 'enter' || a.type === 'still_inside'
  ).length;

  const badgeText = student.isDemo ? 'DEMO' : student.computedStatus;
  const badgeClass = STATUS_BADGE[badgeText] || STATUS_BADGE.LIVE;

  const fmtTime = (iso) => {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch { return '—'; }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={student.name || 'Student Details'}
      subtitle={student.isDemo ? 'Transient Demo Preview (Not Stored)' : 'Live Session Telemetry & Profile'}
      maxWidth="max-w-lg"
    >
      <div className="space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-navy-800">
          <span className={`px-3 py-1 rounded-full text-[11px] font-extrabold ${badgeClass}`}>
            {badgeText}
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-800 font-bold">
            <ShieldAlert className="w-3.5 h-3.5" />
            Red-Zone Violations: {violationCount}
          </span>
        </div>

        {/* Identity grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-navy-950 border border-slate-200/80 dark:border-navy-800 space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
              <User className="w-3 h-3" /> Full Name
            </span>
            <p className="font-bold text-navy-950 dark:text-white">{student.name}</p>
          </div>

          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-navy-950 border border-slate-200/80 dark:border-navy-800 space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
              <Hash className="w-3 h-3" /> Roll Number
            </span>
            <p className="font-mono font-bold text-navy-950 dark:text-white">
              {student.regNumber || student.rollNumber || 'Not provided'}
            </p>
          </div>

          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-navy-950 border border-slate-200/80 dark:border-navy-800 space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
              <BookOpen className="w-3 h-3" /> Department & Year
            </span>
            <p className="font-bold text-navy-950 dark:text-white">
              {[student.department || 'General', student.year || 'Student'].join(' • ')}
            </p>
          </div>

          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-navy-950 border border-slate-200/80 dark:border-navy-800 space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
              <Mail className="w-3 h-3" /> Email
            </span>
            <p className="font-semibold text-navy-950 dark:text-white truncate">{student.email || '—'}</p>
          </div>
        </div>

        {/* Location & timing */}
        <div className="p-3.5 rounded-2xl bg-cyan-50/50 dark:bg-cyan-950/30 border border-cyan-200 dark:border-cyan-800 space-y-2">
          <p className="font-bold text-cyan-800 dark:text-cyan-200 flex items-start gap-1.5">
            <MapPin className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{student.zoneName ? `Zone: ${student.zoneName}` : (student.placeName || 'Locating...')}</span>
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-[11px] text-slate-600 dark:text-slate-300 pt-1 border-t border-cyan-200/60 dark:border-cyan-800/60">
            <div>
              <span className="block text-[10px] text-slate-400 uppercase font-bold">Coordinates</span>
              <span className="font-mono">
                {Number(student.latitude).toFixed(6)}, {Number(student.longitude).toFixed(6)}
              </span>
            </div>
            <div>
              <span className="block text-[10px] text-slate-400 uppercase font-bold">Accuracy</span>
              <span className="font-semibold flex items-center gap-1">
                <Radio className="w-3 h-3 text-cyan-600" /> ±{student.accuracy ?? '?'} m
              </span>
            </div>
            <div>
              <span className="block text-[10px] text-slate-400 uppercase font-bold">Last Updated</span>
              <span className="font-semibold flex items-center gap-1">
                <Clock className="w-3 h-3" /> {fmtTime(student.updatedAt)}
              </span>
            </div>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1">
            <Calendar className="w-3 h-3" />
            Joined session: <strong>{fmtTime(student.joinedAt)}</strong>
          </div>
        </div>

        {/* Student alerts history */}
        {studentAlerts.length > 0 && (
          <div className="space-y-1.5">
            <span className="text-[10px] font-bold uppercase text-slate-400">Recent Session Alerts ({studentAlerts.length})</span>
            <div className="max-h-32 overflow-y-auto space-y-1 pr-1">
              {studentAlerts.slice(0, 8).map(al => {
                const meta = ALERT_TYPE_LABELS[al.type] || { label: al.type };
                return (
                  <div key={al.id} className="px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-navy-950 border border-slate-200 dark:border-navy-800 flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-semibold">{meta.label}{al.zoneName ? `: ${al.zoneName}` : ''}</span>
                    <span className="text-slate-400 font-mono">{fmtTime(al.timestamp || al.createdAt)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Action buttons */}
        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-navy-800">
          {!student.isDemo && onShowPath && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              icon={Route}
              onClick={() => {
                onShowPath(student);
                onClose();
              }}
            >
              Show path
            </Button>
          )}
          {onFlyTo && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              icon={Navigation}
              onClick={() => {
                onFlyTo(student);
                onClose();
              }}
            >
              Center on map
            </Button>
          )}
          <a
            href={`https://www.google.com/maps?q=${Number(student.latitude)},${Number(student.longitude)}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-bold"
          >
            Open in Google Maps <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </div>
    </Modal>
  );
};

export default StudentDetailModal;
