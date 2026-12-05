import React, { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, CameraOff, CheckCircle2, QrCode, ShieldAlert } from 'lucide-react';
import { ApiError, api } from '../lib/api';
import {
  GlassCard,
  PageHeader,
  StatusBadge,
  btnPrimaryCls,
  btnSecondaryCls,
  inputCls,
} from '../components/ui/GlassUI';

export function QrScannerPage() {
  const [searchParams] = useSearchParams();
  const [events, setEvents] = useState<any[]>([]);
  const [eventId, setEventId] = useState(searchParams.get('eventId') ?? '');
  const [manualInput, setManualInput] = useState('');
  const [cameraActive, setCameraActive] = useState(false);
  const [lastResult, setLastResult] = useState<{ ok: boolean; title: string; detail: string } | null>(null);
  const [recentScans, setRecentScans] = useState<any[]>([]);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const busyScanRef = useRef(false);

  useEffect(() => {
    api.get<any[]>('/events?status=PUBLISHED').then((evs) => {
      setEvents(evs);
      if (!eventId && evs[0]) setEventId(evs[0].id);
    });
  }, []);

  useEffect(() => {
    return () => {
      if (scannerRef.current?.isScanning) {
        scannerRef.current.stop().catch(() => {});
      }
    };
  }, []);

  const submitQrOrReg = async (tokenOrReg: string) => {
    if (!eventId || !tokenOrReg.trim()) return;
    const rawValue = tokenOrReg.trim();
    let lookupValue = rawValue;
    try {
      const parsed = new URL(rawValue);
      const match = parsed.pathname.match(/\/student\/([^/]+)\/?$/i);
      if (match) lookupValue = decodeURIComponent(match[1]);
    } catch {
      const match = rawValue.match(/^\/student\/([^/?#]+)\/?$/i);
      if (match) lookupValue = decodeURIComponent(match[1]);
    }
    try {
      const res = await api.post<any>('/attendance/scan-qr', {
        eventId,
        qrTokenOrRegNo: lookupValue,
        deviceInfo: navigator.userAgent.slice(0, 120),
      });
      setLastResult({
        ok: true,
        title: `Attendance Verified — ${res.volunteer.full_name}`,
        detail: `${res.volunteer.registration_number} • Credited & Eligibility: ${res.eligibilityStatus}`,
      });
      setRecentScans((prev) => [res, ...prev.slice(0, 9)]);
      setManualInput('');
    } catch (err) {
      setLastResult({
        ok: false,
        title: 'Verification Rejected',
        detail: err instanceof ApiError ? err.message : 'Unable to record QR attendance.',
      });
    }
  };

  const toggleCamera = async () => {
    if (cameraActive && scannerRef.current) {
      await scannerRef.current.stop().catch(() => {});
      setCameraActive(false);
      return;
    }
    try {
      const scanner = new Html5Qrcode('kju-yrc-qr-reader');
      scannerRef.current = scanner;
      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 240, height: 240 } },
        async (decodedText) => {
          if (busyScanRef.current) return;
          busyScanRef.current = true;
          await submitQrOrReg(decodedText);
          setTimeout(() => {
            busyScanRef.current = false;
          }, 1600);
        },
        () => {},
      );
      setCameraActive(true);
    } catch {
      setLastResult({
        ok: false,
        title: 'Camera Unavailable',
        detail: 'Camera access was denied or unavailable. Use the two-device scanner / registration number input below.',
      });
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitQrOrReg(manualInput);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="QR Attendance Scanner"
        subtitle="Two-device live QR check-in with backend eligibility & duplicate protection"
      />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <GlassCard mirror className="space-y-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
              1. Select Active YRC Event
            </label>
            <select value={eventId} onChange={(e) => setEventId(e.target.value)} className={inputCls}>
              {events.length === 0 ? (
                <option value="" className="bg-zinc-900">No published events available</option>
              ) : (
                events.map((ev) => (
                  <option key={ev.id} value={ev.id} className="bg-zinc-900">
                    {ev.title} ({new Date(ev.event_date).toLocaleDateString()})
                  </option>
                ))
              )}
            </select>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                2. Camera Scanner
              </span>
              <button type="button" onClick={toggleCamera} className={cameraActive ? btnSecondaryCls : btnPrimaryCls}>
                {cameraActive ? <CameraOff className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
                {cameraActive ? 'Stop Camera' : 'Start Camera Scanner'}
              </button>
            </div>
            <div
              id="kju-yrc-qr-reader"
              className="w-full min-h-[240px] rounded-2xl bg-black/50 border border-white/10 overflow-hidden flex items-center justify-center text-xs text-zinc-500"
            >
              {!cameraActive && 'Camera preview inactive — scan the QR code on the volunteer’s university ID, or enter their registration number below'}
            </div>
          </div>

          <form onSubmit={handleManualSubmit} className="pt-3 border-t border-white/10 space-y-2.5">
            <label className="block text-xs font-semibold uppercase tracking-wider text-zinc-400">
              3. Registration Number Fallback
            </label>
            <div className="flex gap-2">
              <input
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder="Enter university registration number"
                className={`${inputCls} font-mono`}
              />
              <button type="submit" disabled={!eventId} className={btnPrimaryCls}>
                <QrCode className="w-4 h-4" /> Verify
              </button>
            </div>
          </form>
        </GlassCard>

        <div className="space-y-4">
          {lastResult && (
            <GlassCard
              className={`border ${
                lastResult.ok
                  ? 'border-emerald-500/40 bg-emerald-500/10'
                  : 'border-rose-500/40 bg-rose-500/10'
              }`}
            >
              <div className="flex items-start gap-3">
                {lastResult.ok ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                ) : (
                  <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                )}
                <div>
                  <h3 className="font-bold text-white text-sm">{lastResult.title}</h3>
                  <p className="text-xs text-zinc-200 mt-1">{lastResult.detail}</p>
                </div>
              </div>
            </GlassCard>
          )}

          <GlassCard>
            <h3 className="font-display font-bold text-white mb-3">Session Check-In Stream</h3>
            <div className="space-y-2">
              {recentScans.length === 0 ? (
                <p className="text-xs text-zinc-500 py-6 text-center">
                  Verified QR scans from this session will appear here in real time.
                </p>
              ) : (
                recentScans.map((s, idx) => (
                  <div key={idx} className="flex items-center justify-between p-3 rounded-xl bg-white/[0.04] text-xs">
                    <div>
                      <p className="font-medium text-white">{s.volunteer.full_name}</p>
                      <p className="font-mono text-amber-300">{s.volunteer.registration_number}</p>
                    </div>
                    <StatusBadge status={s.eligibilityStatus} />
                  </div>
                ))
              )}
            </div>
          </GlassCard>
        </div>
      </div>
    </div>
  );
}
