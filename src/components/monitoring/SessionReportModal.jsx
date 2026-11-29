import React, { useState, useEffect, useMemo } from 'react';
import { MapContainer, Polyline, Marker, Circle, Polygon, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  FileText,
  Download,
  FileSpreadsheet,
  Users,
  Clock,
  ShieldAlert,
  Play,
  Pause,
  Route,
  AlertTriangle
} from 'lucide-react';
import Modal from '../common/Modal';
import Button from '../common/Button';
import { WorldTileLayers } from '../map/WorldMapLayerSwitcher';
import { fetchStudentHistory } from '../../services/reportService';
import { ALERT_TYPE_LABELS } from '../../services/alertService';
import { TRACKING } from '../../config/tracking';

const formatDurationHuman = (ms) => {
  if (!ms || ms < 0) return '0m';
  const totalSec = Math.round(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const hrs = Math.floor(mins / 60);
  if (hrs > 0) return `${hrs}h ${mins % 60}m`;
  if (mins > 0) return `${mins}m ${totalSec % 60}s`;
  return `${totalSec}s`;
};

const formatDateTime = (iso) => {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
  } catch { return '—'; }
};

const csvEscape = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;

const ReplayMapFollower = ({ center }) => {
  const map = useMap();
  useEffect(() => {
    if (center && center.length === 2) {
      map.panTo(center, { animate: true, duration: 0.35 });
    }
  }, [center, map]);
  return null;
};

const createReplayIcon = (name) =>
  L.divIcon({
    className: 'custom-replay-pin',
    html: `
      <div style="width:28px;height:28px;border-radius:9999px;background:#0891b2;border:3px solid #fff;color:#fff;font-size:11px;font-weight:800;display:flex;align-items:center;justify-content:center;box-shadow:0 3px 10px rgba(0,0,0,0.45);transform:translate(-50%,-50%);">
        ${(name || 'S').charAt(0).toUpperCase()}
      </div>
    `,
    iconSize: [28, 28],
    iconAnchor: [14, 14]
  });

export const SessionReportModal = ({
  isOpen,
  onClose,
  report,
  zones = []
}) => {
  const [selectedStudentUid, setSelectedStudentUid] = useState('');
  const [historyPoints, setHistoryPoints] = useState([]);
  const [loadingPath, setLoadingPath] = useState(false);
  const [replayIndex, setReplayIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState('students'); // 'students' | 'replay' | 'alerts'

  const students = report?.studentSummaries || [];
  const alertsLog = report?.alertsLog || [];

  useEffect(() => {
    if (!isOpen || students.length === 0) return;
    setSelectedStudentUid(students[0].studentUid);
    setActiveSubTab('students');
    setIsPlaying(false);
  }, [isOpen, report?.sessionCode]);

  useEffect(() => {
    if (!isOpen || !report?.sessionCode || !selectedStudentUid) {
      setHistoryPoints([]);
      return;
    }
    setLoadingPath(true);
    setIsPlaying(false);
    setReplayIndex(0);
    fetchStudentHistory(report.sessionCode, selectedStudentUid)
      .then(pts => {
        setHistoryPoints(Array.isArray(pts) ? pts : []);
        setReplayIndex(0);
      })
      .finally(() => setLoadingPath(false));
  }, [isOpen, report?.sessionCode, selectedStudentUid]);

  // Playback timer for time slider
  useEffect(() => {
    if (!isPlaying || historyPoints.length < 2) return;
    const t = setInterval(() => {
      setReplayIndex(prev => {
        if (prev >= historyPoints.length - 1) {
          setIsPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 900);
    return () => clearInterval(t);
  }, [isPlaying, historyPoints.length]);

  const activePoint = historyPoints[replayIndex] || null;
  const polyCoords = useMemo(
    () => historyPoints.filter(p => p.lat != null && p.lng != null).map(p => [Number(p.lat), Number(p.lng)]),
    [historyPoints]
  );

  const selectedStudent = students.find(s => s.studentUid === selectedStudentUid) || students[0] || null;

  if (!report) return null;

  const handleExportPdf = () => {
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    doc.setFontSize(16);
    doc.text(`CLIDGE Session Report: ${report.title || report.sessionCode}`, 40, 42);
    doc.setFontSize(10);
    doc.text(
      `Code: ${report.sessionCode} | Faculty: ${report.facultyName || 'Faculty'} | College: ${report.collegeCode} | Duration: ${formatDurationHuman(report.totalDurationMs)} | Students: ${report.totalStudents}`,
      40,
      62
    );
    doc.text(
      `Start: ${formatDateTime(report.startTime)} | End: ${formatDateTime(report.endTime)} | Total Alerts: ${report.totalAlerts}`,
      40,
      78
    );

    autoTable(doc, {
      startY: 96,
      head: [[
        'Name',
        'Roll No',
        'Dept / Year',
        'Joined',
        'Left',
        'Shared Time',
        'Disconnects',
        'Violations',
        'Allowed',
        'Left Campus',
        'Location Timeline'
      ]],
      body: students.map(s => [
        s.name,
        s.rollNumber || '—',
        `${s.department || '—'} (${s.year || '—'})`,
        formatDateTime(s.joinedAt),
        formatDateTime(s.leftAt),
        formatDurationHuman(s.totalSharedMs),
        String(s.disconnects || 0),
        String(s.redZoneViolations || 0),
        String(s.allowedVisits || 0),
        String(s.leftCampusEvents || 0),
        s.timelineText || '—'
      ]),
      styles: { fontSize: 7.5, cellPadding: 4 },
      headStyles: { fillColor: [6, 23, 39] }
    });

    if (alertsLog.length > 0) {
      const nextY = (doc.lastAutoTable?.finalY || 220) + 24;
      doc.setFontSize(12);
      doc.text('Alerts Log', 40, nextY);
      autoTable(doc, {
        startY: nextY + 10,
        head: [['Time', 'Student', 'Roll No', 'Type', 'Zone / Note', 'Accuracy', 'Acknowledged']],
        body: alertsLog.map(a => [
          formatDateTime(a.timestamp || a.createdAt),
          a.studentName || '—',
          a.rollNumber || '—',
          a.type || '—',
          a.zoneName || a.message || '—',
          a.accuracy != null ? `±${a.accuracy}m` : '—',
          a.acknowledged ? 'Yes' : 'No'
        ]),
        styles: { fontSize: 7.5, cellPadding: 4 },
        headStyles: { fillColor: [190, 18, 60] }
      });
    }

    doc.save(`CLIDGE_Session_Report_${report.sessionCode}.pdf`);
  };

  const handleExportCsv = () => {
    const lines = [];
    lines.push([
      'Session Name',
      'Session Code',
      'Faculty',
      'Start Time',
      'End Time',
      'Duration',
      'Students Joined'
    ].map(csvEscape).join(','));
    lines.push([
      report.title,
      report.sessionCode,
      report.facultyName,
      report.startTime,
      report.endTime,
      formatDurationHuman(report.totalDurationMs),
      report.totalStudents
    ].map(csvEscape).join(','));
    lines.push('');

    lines.push([
      'Name',
      'Roll Number',
      'Department',
      'Year',
      'First Join Time',
      'Last Leave Time',
      'Total Shared Time',
      'Disconnects',
      'Total Offline Time',
      'Red Zone Violations',
      'Allowed Visits',
      'Left Campus Events',
      'Location Timeline'
    ].map(csvEscape).join(','));

    for (const s of students) {
      lines.push([
        s.name,
        s.rollNumber,
        s.department,
        s.year,
        s.joinedAt,
        s.leftAt,
        formatDurationHuman(s.totalSharedMs),
        s.disconnects,
        formatDurationHuman(s.totalOfflineMs),
        s.redZoneViolations,
        s.allowedVisits,
        s.leftCampusEvents,
        s.timelineText
      ].map(csvEscape).join(','));
    }

    lines.push('');
    lines.push(['Alert Time', 'Student', 'Roll No', 'Type', 'Zone / Details', 'Accuracy (m)', 'Acknowledged'].map(csvEscape).join(','));
    for (const a of alertsLog) {
      lines.push([
        a.timestamp || a.createdAt,
        a.studentName,
        a.rollNumber,
        a.type,
        a.zoneName || a.message || '',
        a.accuracy ?? '',
        a.acknowledged ? 'Yes' : 'No'
      ].map(csvEscape).join(','));
    }

    // UTF-8 BOM for seamless Excel opening
    const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `CLIDGE_Report_${report.sessionCode}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Session Report: ${report.title || report.sessionCode}`}
      subtitle={`Code ${report.sessionCode} • Faculty: ${report.facultyName || 'Faculty'} • Generated ${formatDateTime(report.generatedAt)}`}
      maxWidth="max-w-5xl"
    >
      <div className="space-y-5 text-xs">
        {/* Top Session Summary Cards & Export Buttons */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 flex-1">
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-navy-950 border border-slate-200 dark:border-navy-800">
              <span className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
                <Users className="w-3 h-3 text-cyan-600" /> Students Joined
              </span>
              <p className="text-lg font-extrabold text-navy-950 dark:text-white">{report.totalStudents}</p>
            </div>
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-navy-950 border border-slate-200 dark:border-navy-800">
              <span className="text-[10px] font-bold uppercase text-slate-400 flex items-center gap-1">
                <Clock className="w-3 h-3 text-emerald-600" /> Duration
              </span>
              <p className="text-lg font-extrabold text-navy-950 dark:text-white">
                {formatDurationHuman(report.totalDurationMs)}
              </p>
            </div>
            <div className="p-3 rounded-2xl bg-rose-50/70 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800">
              <span className="text-[10px] font-bold uppercase text-rose-500 flex items-center gap-1">
                <ShieldAlert className="w-3 h-3" /> Red-Zone Breaches
              </span>
              <p className="text-lg font-extrabold text-rose-700 dark:text-rose-300">{report.redZoneAlerts || 0}</p>
            </div>
            <div className="p-3 rounded-2xl bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800">
              <span className="text-[10px] font-bold uppercase text-amber-600 flex items-center gap-1">
                <AlertTriangle className="w-3 h-3" /> Offline / Signal Alerts
              </span>
              <p className="text-lg font-extrabold text-amber-700 dark:text-amber-300">
                {(report.offlineAlerts || 0) + (report.leftCampusAlerts || 0)}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button type="button" variant="cyan" size="sm" icon={Download} onClick={handleExportPdf}>
              Export PDF
            </Button>
            <Button type="button" variant="outline" size="sm" icon={FileSpreadsheet} onClick={handleExportCsv}>
              Export CSV / Excel
            </Button>
          </div>
        </div>

        {/* Report Section Switcher */}
        <div className="bg-slate-100 dark:bg-navy-950 p-1 rounded-xl inline-flex items-center gap-1 font-bold">
          <button
            type="button"
            onClick={() => setActiveSubTab('students')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 ${activeSubTab === 'students' ? 'bg-white dark:bg-navy-800 text-navy-950 dark:text-white shadow-sm' : 'text-slate-500'}`}
          >
            <FileText className="w-3.5 h-3.5" /> Student Timelines ({students.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('replay')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 ${activeSubTab === 'replay' ? 'bg-white dark:bg-navy-800 text-navy-950 dark:text-white shadow-sm' : 'text-slate-500'}`}
          >
            <Route className="w-3.5 h-3.5" /> Path Replay Map
          </button>
          <button
            type="button"
            onClick={() => setActiveSubTab('alerts')}
            className={`px-3 py-1.5 rounded-lg flex items-center gap-1.5 ${activeSubTab === 'alerts' ? 'bg-white dark:bg-navy-800 text-navy-950 dark:text-white shadow-sm' : 'text-slate-500'}`}
          >
            <ShieldAlert className="w-3.5 h-3.5" /> Alerts Log ({alertsLog.length})
          </button>
        </div>

        {/* Tab 1: Students Summary & Timelines */}
        {activeSubTab === 'students' && (
          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-navy-800">
            <table className="w-full text-left border-collapse text-[11px]">
              <thead className="bg-slate-50 dark:bg-navy-950 text-slate-600 dark:text-slate-300 uppercase text-[10px]">
                <tr>
                  <th className="p-3">Student</th>
                  <th className="p-3">Dept / Year</th>
                  <th className="p-3">Join – Leave</th>
                  <th className="p-3">Shared</th>
                  <th className="p-3">Disconnects</th>
                  <th className="p-3">Violations</th>
                  <th className="p-3">Allowed</th>
                  <th className="p-3 min-w-[260px]">Location Timeline</th>
                  <th className="p-3">Path</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-navy-800">
                {students.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-6 text-center text-slate-500">
                      No real students joined this session.
                    </td>
                  </tr>
                ) : (
                  students.map((s) => (
                    <tr key={s.studentUid} className="hover:bg-slate-50/60 dark:hover:bg-navy-950/40">
                      <td className="p-3">
                        <p className="font-bold text-navy-950 dark:text-white">{s.name}</p>
                        <p className="font-mono text-[10px] text-slate-500">{s.rollNumber || '—'}</p>
                      </td>
                      <td className="p-3">{s.department || '—'} • {s.year || '—'}</td>
                      <td className="p-3 whitespace-nowrap">
                        <div>In: {formatDateTime(s.joinedAt)}</div>
                        <div className="text-slate-400">Out: {formatDateTime(s.leftAt)}</div>
                      </td>
                      <td className="p-3 font-semibold">{formatDurationHuman(s.totalSharedMs)}</td>
                      <td className="p-3">
                        {s.disconnects || 0} ({formatDurationHuman(s.totalOfflineMs)})
                      </td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded-full font-bold ${s.redZoneViolations > 0 ? 'bg-rose-100 text-rose-700' : 'bg-slate-100 text-slate-600'}`}>
                          {s.redZoneViolations || 0}
                        </span>
                      </td>
                      <td className="p-3">{s.allowedVisits || 0}</td>
                      <td className="p-3 text-slate-700 dark:text-slate-300 leading-relaxed">
                        {s.timelineText || '—'}
                      </td>
                      <td className="p-3">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedStudentUid(s.studentUid);
                            setActiveSubTab('replay');
                          }}
                          className="px-2.5 py-1 rounded-lg bg-cyan-50 dark:bg-cyan-950 text-cyan-700 dark:text-cyan-300 font-bold hover:bg-cyan-100"
                        >
                          Replay
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* Tab 2: Interactive Polyline + Time Slider Replay */}
        {activeSubTab === 'replay' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <label className="font-bold text-slate-500 uppercase text-[10px]">Student:</label>
                <select
                  value={selectedStudentUid}
                  onChange={(e) => setSelectedStudentUid(e.target.value)}
                  className="bg-slate-50 dark:bg-navy-950 border border-slate-200 dark:border-navy-700 rounded-xl px-3 py-1.5 text-xs font-bold"
                >
                  {students.map(s => (
                    <option key={s.studentUid} value={s.studentUid}>
                      {s.name} ({s.rollNumber || s.studentUid.slice(0, 6)})
                    </option>
                  ))}
                </select>
              </div>

              {selectedStudent && (
                <p className="text-[11px] text-slate-500 truncate max-w-md">
                  {selectedStudent.timelineText}
                </p>
              )}
            </div>

            {loadingPath ? (
              <div className="p-10 text-center bg-slate-50 dark:bg-navy-950 rounded-2xl border border-slate-200 dark:border-navy-800">
                Loading GPS history trail...
              </div>
            ) : polyCoords.length === 0 ? (
              <div className="p-10 text-center bg-slate-50 dark:bg-navy-950 rounded-2xl border border-slate-200 dark:border-navy-800 text-slate-500">
                No GPS history points recorded for this student yet.
              </div>
            ) : (
              <>
                <div className="h-[340px] rounded-2xl overflow-hidden border border-slate-200 dark:border-navy-800 relative">
                  <MapContainer
                    center={polyCoords[0]}
                    zoom={17}
                    maxZoom={TRACKING.MAP_MAX_ZOOM}
                    className="h-full w-full"
                  >
                    <WorldTileLayers mapStyle="satellite-labels" />
                    <Polyline
                      positions={polyCoords}
                      pathOptions={{ color: '#06b6d4', weight: 4, opacity: 0.85 }}
                    />

                    {zones.map(z =>
                      z.zoneType === 'polygon' && z.polygonPoints?.length >= 3 ? (
                        <Polygon
                          key={z.id}
                          positions={z.polygonPoints.map(p => [p.lat, p.lng])}
                          pathOptions={{
                            color: z.isRedZone ? '#e11d48' : (z.color || '#06b6d4'),
                            fillColor: z.isRedZone ? '#e11d48' : (z.color || '#06b6d4'),
                            fillOpacity: z.isRedZone ? 0.25 : 0.12,
                            weight: 2
                          }}
                        />
                      ) : (
                        <Circle
                          key={z.id}
                          center={[Number(z.latitude), Number(z.longitude)]}
                          radius={Number(z.radius) || 60}
                          pathOptions={{
                            color: z.isRedZone ? '#e11d48' : (z.color || '#06b6d4'),
                            fillColor: z.isRedZone ? '#e11d48' : (z.color || '#06b6d4'),
                            fillOpacity: z.isRedZone ? 0.25 : 0.12,
                            weight: 2
                          }}
                        />
                      )
                    )}

                    {activePoint && (
                      <>
                        <ReplayMapFollower center={[Number(activePoint.lat), Number(activePoint.lng)]} />
                        <Marker
                          position={[Number(activePoint.lat), Number(activePoint.lng)]}
                          icon={createReplayIcon(selectedStudent?.name)}
                        >
                          <Popup>
                            <div className="p-2 text-xs">
                              <strong>{activePoint.zone || activePoint.placeName || 'Transit'}</strong>
                              <div>{formatDateTime(activePoint.recordedAt)}</div>
                            </div>
                          </Popup>
                        </Marker>
                      </>
                    )}
                  </MapContainer>
                </div>

                {/* Time Slider & Play Control */}
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-navy-950 border border-slate-200 dark:border-navy-800 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (replayIndex >= historyPoints.length - 1) setReplayIndex(0);
                        setIsPlaying(p => !p);
                      }}
                      className="px-3 py-1.5 rounded-xl bg-navy-950 dark:bg-cyan-600 text-white font-bold flex items-center gap-1.5"
                    >
                      {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      <span>{isPlaying ? 'Pause' : 'Play Path'}</span>
                    </button>

                    {activePoint && (
                      <div className="text-[11px] font-semibold text-navy-950 dark:text-white flex flex-wrap items-center gap-3">
                        <span className="text-cyan-700 dark:text-cyan-300">
                          {activePoint.zone || activePoint.placeName || 'Unknown'}
                        </span>
                        <span className="font-mono text-slate-500">{formatDateTime(activePoint.recordedAt)}</span>
                        <span>Point {replayIndex + 1} / {historyPoints.length}</span>
                      </div>
                    )}
                  </div>

                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, historyPoints.length - 1)}
                    value={replayIndex}
                    onChange={(e) => {
                      setIsPlaying(false);
                      setReplayIndex(Number(e.target.value));
                    }}
                    className="w-full accent-cyan-600"
                  />
                </div>
              </>
            )}
          </div>
        )}

        {/* Tab 3: Full Session Alerts Log */}
        {activeSubTab === 'alerts' && (
          <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-navy-800 max-h-80 overflow-y-auto">
            <table className="w-full text-left border-collapse text-[11px]">
              <thead className="bg-slate-50 dark:bg-navy-950 text-slate-600 dark:text-slate-300 uppercase text-[10px]">
                <tr>
                  <th className="p-3">Time</th>
                  <th className="p-3">Student</th>
                  <th className="p-3">Alert Type</th>
                  <th className="p-3">Zone / Note</th>
                  <th className="p-3">Accuracy</th>
                  <th className="p-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-navy-800">
                {alertsLog.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-6 text-center text-slate-500">
                      No alerts occurred during this session.
                    </td>
                  </tr>
                ) : (
                  alertsLog.map(al => {
                    const meta = ALERT_TYPE_LABELS[al.type] || { label: al.type };
                    return (
                      <tr key={al.id}>
                        <td className="p-3 font-mono whitespace-nowrap">{formatDateTime(al.timestamp || al.createdAt)}</td>
                        <td className="p-3">
                          <strong>{al.studentName}</strong>
                          {al.rollNumber && <span className="block font-mono text-[10px] text-slate-400">{al.rollNumber}</span>}
                        </td>
                        <td className="p-3 font-bold">{meta.label}</td>
                        <td className="p-3">
                          {al.zoneName || al.message || '—'}
                          {al.durationMs != null && al.type === 'exit' && (
                            <span className="block text-[10px] text-emerald-600">Inside for {formatDurationHuman(al.durationMs)}</span>
                          )}
                        </td>
                        <td className="p-3 font-mono">{al.accuracy != null ? `±${al.accuracy}m` : '—'}</td>
                        <td className="p-3">{al.acknowledged ? 'Acknowledged' : 'Unread'}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  );
};

export default SessionReportModal;
