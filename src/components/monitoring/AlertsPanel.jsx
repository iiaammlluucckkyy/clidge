import React, { useState, useEffect, useRef } from 'react';
import {
  Bell,
  BellRing,
  Check,
  CheckCheck,
  Volume2,
  VolumeX,
  MapPin,
  Clock,
  ShieldAlert
} from 'lucide-react';
import { ALERT_TYPE_LABELS } from '../../services/alertService';

/**
 * Play a short Web Audio API alert chime without external audio assets.
 */
const playAlertChime = (isUrgent = true) => {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = isUrgent ? [880, 660, 880] : [587, 740];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = isUrgent ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.14, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.12);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.13);
    });
  } catch {}
};

const formatDuration = (ms) => {
  if (!ms || ms < 0) return '';
  const totalSec = Math.round(ms / 1000);
  if (totalSec < 60) return `${totalSec}s`;
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
};

const COLOR_BADGE = {
  rose: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/70 dark:text-rose-200 dark:border-rose-800',
  amber: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/70 dark:text-amber-200 dark:border-amber-800',
  emerald: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/70 dark:text-emerald-200 dark:border-emerald-800',
  orange: 'bg-orange-100 text-orange-800 border-orange-200 dark:bg-orange-950/70 dark:text-orange-200 dark:border-orange-800',
  violet: 'bg-violet-100 text-violet-800 border-violet-200 dark:bg-violet-950/70 dark:text-violet-200 dark:border-violet-800',
  slate: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-navy-800 dark:text-slate-300 dark:border-navy-700'
};

export const AlertsPanel = ({
  alerts = [],
  onAcknowledge,
  onAcknowledgeAll,
  onSelectStudent
}) => {
  const [filterMode, setFilterMode] = useState('unacknowledged'); // 'unacknowledged' | 'all'
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [notifPerm, setNotifPerm] = useState(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );
  const seenAlertIdsRef = useRef(new Set());
  const initializedRef = useRef(false);

  const unacknowledged = alerts.filter(a => !a.acknowledged);
  const visibleAlerts = filterMode === 'unacknowledged' ? unacknowledged : alerts;

  // Trigger audio + Browser Notification API on newly arriving unacknowledged alerts
  useEffect(() => {
    if (!initializedRef.current) {
      alerts.forEach(a => seenAlertIdsRef.current.add(a.id));
      initializedRef.current = true;
      return;
    }

    const brandNew = alerts.filter(a => !seenAlertIdsRef.current.has(a.id) && !a.acknowledged);
    if (brandNew.length === 0) return;

    brandNew.forEach(a => seenAlertIdsRef.current.add(a.id));
    const topAlert = brandNew[0];
    const meta = ALERT_TYPE_LABELS[topAlert.type] || { label: topAlert.type };
    const isUrgent = ['enter', 'still_inside', 'left_campus', 'gps_off'].includes(topAlert.type);

    if (soundEnabled) {
      playAlertChime(isUrgent);
    }

    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      try {
        new Notification(`CLIDGE Alert: ${meta.label}`, {
          body: `${topAlert.studentName}${topAlert.rollNumber ? ` (${topAlert.rollNumber})` : ''}${topAlert.zoneName ? ` — ${topAlert.zoneName}` : ''}`,
          icon: '/logo.png',
          tag: topAlert.id
        });
      } catch {}
    }
  }, [alerts, soundEnabled]);

  const handleRequestNotifications = async () => {
    if (typeof Notification === 'undefined') return;
    try {
      const res = await Notification.requestPermission();
      setNotifPerm(res);
    } catch {}
  };

  return (
    <div className="bg-white dark:bg-navy-900 rounded-3xl border border-slate-200/80 dark:border-navy-800 shadow-card overflow-hidden">
      <div className="p-4 border-b border-slate-100 dark:border-navy-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className={`p-2 rounded-xl ${unacknowledged.length > 0 ? 'bg-rose-100 dark:bg-rose-950 text-rose-600' : 'bg-slate-100 dark:bg-navy-800 text-slate-500'}`}>
            <ShieldAlert className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-xs sm:text-sm font-extrabold text-navy-950 dark:text-white flex items-center gap-2">
              Live Security & Red-Zone Alerts
              {unacknowledged.length > 0 && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-rose-600 text-white animate-pulse">
                  {unacknowledged.length} Unread
                </span>
              )}
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Faculty-side detection: red-zone breaches, campus exits, GPS off &gt;60s, and stopped sharing.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {notifPerm === 'default' && (
            <button
              type="button"
              onClick={handleRequestNotifications}
              className="px-2.5 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 font-bold flex items-center gap-1 hover:bg-amber-100"
            >
              <BellRing className="w-3.5 h-3.5" /> Enable Desktop Alerts
            </button>
          )}
          {notifPerm === 'granted' && (
            <span className="px-2.5 py-1 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold flex items-center gap-1">
              <Bell className="w-3 h-3" /> Alerts On
            </span>
          )}

          <button
            type="button"
            onClick={() => setSoundEnabled(s => !s)}
            className="p-2 rounded-xl bg-slate-100 dark:bg-navy-800 text-slate-700 dark:text-slate-200 hover:bg-slate-200"
            title={soundEnabled ? 'Mute alert sound' : 'Unmute alert sound'}
          >
            {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-cyan-600" /> : <VolumeX className="w-3.5 h-3.5 text-slate-400" />}
          </button>

          {unacknowledged.length > 0 && onAcknowledgeAll && (
            <button
              type="button"
              onClick={onAcknowledgeAll}
              className="px-2.5 py-1.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 font-bold flex items-center gap-1 hover:bg-emerald-100"
            >
              <CheckCheck className="w-3.5 h-3.5" /> Acknowledge All
            </button>
          )}

          <div className="bg-slate-100 dark:bg-navy-950 p-0.5 rounded-xl flex items-center text-[11px] font-bold">
            <button
              type="button"
              onClick={() => setFilterMode('unacknowledged')}
              className={`px-2.5 py-1 rounded-lg ${filterMode === 'unacknowledged' ? 'bg-white dark:bg-navy-800 text-navy-950 dark:text-white shadow-sm' : 'text-slate-500'}`}
            >
              Unread ({unacknowledged.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`px-2.5 py-1 rounded-lg ${filterMode === 'all' ? 'bg-white dark:bg-navy-800 text-navy-950 dark:text-white shadow-sm' : 'text-slate-500'}`}
            >
              All ({alerts.length})
            </button>
          </div>
        </div>
      </div>

      <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-navy-800">
        {visibleAlerts.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            {filterMode === 'unacknowledged'
              ? 'No unacknowledged alerts right now.'
              : 'No alerts recorded during this session yet.'}
          </div>
        ) : (
          visibleAlerts.map((alert) => {
            const meta = ALERT_TYPE_LABELS[alert.type] || { label: alert.type, color: 'slate' };
            const badgeClass = COLOR_BADGE[meta.color] || COLOR_BADGE.slate;
            const timeLabel = alert.timestamp || alert.createdAt;
            const formattedTime = timeLabel
              ? new Date(timeLabel).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
              : '';

            return (
              <div
                key={alert.id}
                className={`p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs transition-colors ${
                  alert.acknowledged ? 'opacity-65 bg-slate-50/40 dark:bg-navy-950/30' : 'bg-rose-50/20 dark:bg-rose-950/15'
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${badgeClass}`}>
                      {meta.label}
                    </span>
                    <span className="font-bold text-navy-950 dark:text-white">{alert.studentName}</span>
                    {alert.rollNumber && (
                      <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-navy-800 text-slate-600 dark:text-slate-300">
                        {alert.rollNumber}
                      </span>
                    )}
                    {(alert.department || alert.year) && (
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                        {[alert.department, alert.year].filter(Boolean).join(' • ')}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
                    {alert.zoneName && (
                      <span className="font-semibold text-rose-700 dark:text-rose-300 flex items-center gap-1">
                        <MapPin className="w-3 h-3 shrink-0" /> {alert.zoneName}
                      </span>
                    )}
                    {alert.durationMs != null && alert.type === 'exit' && (
                      <span className="font-semibold text-emerald-700 dark:text-emerald-300">
                        Time inside: {formatDuration(alert.durationMs)}
                      </span>
                    )}
                    {alert.windowLabel && alert.type === 'still_inside' && (
                      <span className="text-amber-700 dark:text-amber-300">
                        Window ended: {alert.windowLabel}
                      </span>
                    )}
                    {alert.message && !alert.zoneName && (
                      <span>{alert.message}</span>
                    )}
                    {formattedTime && (
                      <span className="text-slate-400 flex items-center gap-1">
                        <Clock className="w-3 h-3" /> {formattedTime}
                      </span>
                    )}
                    {alert.accuracy != null && (
                      <span className="text-slate-400">±{alert.accuracy}m</span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {onSelectStudent && alert.studentUid && (
                    <button
                      type="button"
                      onClick={() => onSelectStudent(alert.studentUid)}
                      className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-navy-800 hover:bg-cyan-50 text-[11px] font-bold text-navy-900 dark:text-white"
                    >
                      Locate
                    </button>
                  )}
                  {!alert.acknowledged ? (
                    <button
                      type="button"
                      onClick={() => onAcknowledge?.(alert.id)}
                      className="px-3 py-1.5 rounded-xl bg-navy-950 dark:bg-cyan-600 hover:opacity-90 text-white text-[11px] font-bold flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" /> Acknowledge
                    </button>
                  ) : (
                    <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                      <CheckCheck className="w-3.5 h-3.5" /> Acked
                    </span>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export default AlertsPanel;
