import React, { useEffect, useRef, useState } from 'react';
import { Camera, Circle, Loader2, Square, Upload, X } from 'lucide-react';
import { useI18n } from '../lib/i18n';

interface TeleprompterModalProps {
  onClose: () => void;
  onSaveRecording: (file: File) => Promise<void>;
}

export const TeleprompterModal: React.FC<TeleprompterModalProps> = ({
  onClose,
  onSaveRecording,
}) => {
  const { t } = useI18n();
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const [script, setScript] = useState(
    'Kumusta mga ka-budol! Today ipapakita ko sa inyo kung bakit sulit na sulit ito sa budget...\n\nFirst, check natin yung quality at packaging.\nSecond, sobrang dali gamitin araw-araw!\n\nComment "LINK" below kung gusto niyo rin subukan!'
  );
  const [fontSize, setFontSize] = useState(24);
  const [scrollSpeed, setScrollSpeed] = useState(28);
  const [mirrorText, setMirrorText] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setCameraError(t.teleprompterNoCamera);
          return;
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
          audio: true,
        });
        if (!active) {
          stream.getTracks().forEach((tr) => tr.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => undefined);
        }
      } catch (err) {
        if (active) {
          setCameraError(err instanceof Error ? err.message : t.teleprompterNoCamera);
        }
      }
    })();

    return () => {
      active = false;
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
      if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    };
  }, [t.teleprompterNoCamera]);

  useEffect(() => {
    if (!isRecording) return;
    const timer = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    const scroller = window.setInterval(() => {
      if (scrollRef.current) {
        scrollRef.current.scrollTop += Math.max(1, Math.round(scrollSpeed / 15));
      }
    }, 66);
    return () => {
      window.clearInterval(timer);
      window.clearInterval(scroller);
    };
  }, [isRecording, scrollSpeed]);

  const startRecording = () => {
    if (!streamRef.current) return;
    if (recordedUrl) {
      URL.revokeObjectURL(recordedUrl);
      setRecordedUrl(null);
    }
    setRecordedBlob(null);
    chunksRef.current = [];
    if (scrollRef.current) scrollRef.current.scrollTop = 0;

    const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp8,opus')
      ? 'video/webm;codecs=vp8,opus'
      : 'video/webm';
    const recorder = new MediaRecorder(streamRef.current, { mimeType });
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: mimeType });
      setRecordedBlob(blob);
      const url = URL.createObjectURL(blob);
      setRecordedUrl(url);
    };
    recorderRef.current = recorder;
    recorder.start(250);
    setElapsedSec(0);
    setIsRecording(true);
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const handleUploadRecording = async () => {
    if (!recordedBlob) return;
    setIsUploading(true);
    try {
      const file = new File([recordedBlob], `teleprompter_${Date.now()}.webm`, {
        type: recordedBlob.type || 'video/webm',
      });
      await onSaveRecording(file);
      onClose();
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : 'Failed to upload recording.');
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-4xl rounded-xl border border-slate-700 bg-[#121621] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-5 py-3.5 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Camera className="w-4 h-4 text-blue-400" />
            <span>{t.teleprompterTitle}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              if (isRecording) stopRecording();
              onClose();
            }}
            className="text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[1.2fr_1fr] gap-4 p-5 overflow-y-auto">
          {/* Camera + Scrolling Teleprompter Overlay */}
          <div className="space-y-3">
            <div className="relative aspect-video rounded-lg overflow-hidden bg-black border border-slate-800">
              {recordedUrl && !isRecording ? (
                <video src={recordedUrl} controls className="w-full h-full object-contain" />
              ) : (
                <video
                  ref={videoRef}
                  muted
                  playsInline
                  className="w-full h-full object-cover scale-x-[-1]"
                />
              )}

              {/* Teleprompter Scroller Overlay */}
              {!recordedUrl && (
                <div
                  ref={scrollRef}
                  className="absolute inset-x-4 top-3 h-[58%] overflow-y-auto rounded-lg bg-black/55 px-4 py-3 text-center pointer-events-auto"
                >
                  <p
                    className={`text-white font-semibold leading-relaxed whitespace-pre-wrap ${
                      mirrorText ? 'scale-x-[-1]' : ''
                    }`}
                    style={{ fontSize: `${fontSize}px` }}
                  >
                    {script}
                  </p>
                </div>
              )}

              {isRecording && (
                <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded bg-rose-600/90 text-white text-xs font-mono tabular-nums">
                  REC {String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:
                  {String(elapsedSec % 60).padStart(2, '0')}
                </div>
              )}
            </div>

            {cameraError && (
              <div className="text-xs text-amber-300 bg-amber-950/40 border border-amber-500/30 rounded-lg p-3">
                {cameraError}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              {!isRecording ? (
                <button
                  type="button"
                  disabled={!streamRef.current || Boolean(cameraError)}
                  onClick={startRecording}
                  className="px-4 py-2 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
                >
                  <Circle className="w-3.5 h-3.5 fill-current" />
                  <span>{recordedUrl ? t.teleprompterReRecord : t.teleprompterStartRec}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopRecording}
                  className="px-4 py-2 rounded-lg bg-slate-700 hover:bg-slate-600 text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>{t.teleprompterStopRec}</span>
                </button>
              )}

              {recordedBlob && !isRecording && (
                <button
                  type="button"
                  disabled={isUploading}
                  onClick={() => void handleUploadRecording()}
                  className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
                >
                  {isUploading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  <span>{t.teleprompterImportTimeline}</span>
                </button>
              )}
            </div>
          </div>

          {/* Script & Scroller Controls */}
          <div className="space-y-3">
            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-300">{t.teleprompterScriptLabel}</span>
              <textarea
                rows={9}
                value={script}
                onChange={(e) => setScript(e.target.value)}
                className="w-full rounded-lg bg-[#0B0D12] border border-slate-700 p-3 text-xs text-slate-100 leading-relaxed focus:outline-none focus:border-blue-500"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-xs text-slate-400 font-mono tabular-nums">
                <span>{t.fontSizeLabel}</span>
                <span>{fontSize}px</span>
              </div>
              <input
                type="range"
                min={16}
                max={40}
                value={fontSize}
                onChange={(e) => setFontSize(Number(e.target.value))}
                className="w-full accent-blue-500"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-xs text-slate-400 font-mono tabular-nums">
                <span>{t.teleprompterSpeedLabel}</span>
                <span>{scrollSpeed}</span>
              </div>
              <input
                type="range"
                min={10}
                max={80}
                value={scrollSpeed}
                onChange={(e) => setScrollSpeed(Number(e.target.value))}
                className="w-full accent-blue-500"
              />
            </label>

            <label className="flex items-center justify-between text-xs text-slate-300 cursor-pointer pt-1">
              <span>{t.teleprompterMirrorLabel}</span>
              <input
                type="checkbox"
                checked={mirrorText}
                onChange={(e) => setMirrorText(e.target.checked)}
                className="accent-blue-600"
              />
            </label>
          </div>
        </div>
      </div>
    </div>
  );
};
