import React, { useState, useEffect, useCallback } from 'react';
import {
  History,
  FileBarChart,
  RefreshCw,
  Clock,
  CheckCircle2,
  Radio,
  Loader2
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLocation } from '../../context/LocationContext';
import { fetchCollegeSessionHistory } from '../../services/sessionService';
import {
  fetchSessionReport,
  fetchSessionParticipants,
  fetchStudentHistory,
  generateSessionReport
} from '../../services/reportService';
import { fetchSessionAlerts } from '../../services/alertService';
import SessionReportModal from './SessionReportModal';
import Button from '../common/Button';

export const SessionHistoryTab = () => {
  const { currentUser } = useAuth();
  const { collegeZones } = useLocation();

  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadingReportCode, setLoadingReportCode] = useState(null);
  const [activeReport, setActiveReport] = useState(null);
  const [reportModalOpen, setReportModalOpen] = useState(false);

  const loadSessions = useCallback(async () => {
    if (!currentUser?.collegeCode) return;
    setLoading(true);
    try {
      const list = await fetchCollegeSessionHistory(currentUser.collegeCode);
      setSessions(list);
    } finally {
      setLoading(false);
    }
  }, [currentUser?.collegeCode]);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const handleViewReport = async (session) => {
    setLoadingReportCode(session.sessionCode);
    try {
      let report = await fetchSessionReport(session.sessionCode);
      if (!report || session.active) {
        // Build fresh or fallback report from participants + alerts + history
        const [participants, alerts] = await Promise.all([
          fetchSessionParticipants(session.sessionCode),
          fetchSessionAlerts(session.sessionCode)
        ]);
        const historyByStudent = {};
        await Promise.all(
          participants.map(async (p) => {
            const uid = p.studentUid || p.id;
            historyByStudent[uid] = await fetchStudentHistory(session.sessionCode, uid);
          })
        );
        report = await generateSessionReport(session, participants, alerts, historyByStudent, collegeZones);
      }
      setActiveReport(report);
      setReportModalOpen(true);
    } finally {
      setLoadingReportCode(null);
    }
  };

  const formatDate = (iso) => {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleString([], {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch { return '—'; }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-navy-900 rounded-3xl p-5 border border-slate-200/80 dark:border-navy-800 shadow-card flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base sm:text-lg font-extrabold text-navy-950 dark:text-white flex items-center gap-2">
            <History className="w-5 h-5 text-cyan-600" /> Session History & Audit Reports
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Past and active location tracking sessions for <strong>{currentUser?.collegeName}</strong> ({currentUser?.collegeCode}). Export full timelines as PDF or CSV/Excel.
          </p>
        </div>

        <Button type="button" variant="outline" size="sm" icon={RefreshCw} onClick={loadSessions}>
          Refresh
        </Button>
      </div>

      {loading ? (
        <div className="p-10 text-center bg-white dark:bg-navy-900 rounded-3xl border border-slate-200 dark:border-navy-800 text-xs text-slate-500 flex items-center justify-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin text-cyan-600" /> Loading session history...
        </div>
      ) : sessions.length === 0 ? (
        <div className="p-12 text-center bg-white dark:bg-navy-900 rounded-3xl border border-dashed border-slate-300 dark:border-navy-700 space-y-2">
          <History className="w-10 h-10 text-slate-400 mx-auto" />
          <p className="text-sm font-extrabold text-navy-950 dark:text-white">No sessions recorded yet</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Start a location session in the Live Map tab. Ended sessions will appear here with full PDF &amp; CSV reports.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {sessions.map((sess) => {
            const isLoadingThis = loadingReportCode === sess.sessionCode;
            return (
              <div
                key={sess.sessionCode}
                className="bg-white dark:bg-navy-900 rounded-3xl p-5 border border-slate-200/80 dark:border-navy-800 shadow-card flex flex-col justify-between gap-4 text-xs"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-extrabold text-cyan-700 dark:text-cyan-300 bg-cyan-50 dark:bg-cyan-950 px-2.5 py-0.5 rounded-lg border border-cyan-200 dark:border-cyan-800">
                      {sess.sessionCode}
                    </span>
                    {sess.active ? (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 flex items-center gap-1">
                        <Radio className="w-3 h-3 animate-pulse" /> Active Now
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600 dark:bg-navy-800 dark:text-slate-300 flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Ended
                      </span>
                    )}
                  </div>

                  <h3 className="text-base font-extrabold text-navy-950 dark:text-white">{sess.title || 'Location Session'}</h3>

                  <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-1">
                    <p>Faculty: <strong className="text-navy-900 dark:text-slate-200">{sess.facultyName}</strong></p>
                    <p className="flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" /> Started: {formatDate(sess.createdAt)}
                    </p>
                    {sess.endedAt && (
                      <p className="flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5" /> Ended: {formatDate(sess.endedAt)}
                      </p>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-100 dark:border-navy-800 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    Accuracy threshold: ±{sess.maxAccuracyMeters || 50}m
                  </span>
                  <Button
                    type="button"
                    variant="cyan"
                    size="sm"
                    icon={FileBarChart}
                    disabled={isLoadingThis}
                    onClick={() => handleViewReport(sess)}
                  >
                    {isLoadingThis ? 'Loading Report...' : 'View Full Report'}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <SessionReportModal
        isOpen={reportModalOpen}
        onClose={() => setReportModalOpen(false)}
        report={activeReport}
        zones={collegeZones}
      />
    </div>
  );
};

export default SessionHistoryTab;
