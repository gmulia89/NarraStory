import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FolderSync,
  Globe,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { VNProject } from '../types/vn';
import {
  DRIVE_CATEGORY_META,
  DRIVE_ROOT_FOLDER_NAME,
  DriveAuthError,
  listAllManagedDriveFileIdsInNovel,
  sanitizeFolderName,
  scanExternalAssetsForSync,
  syncExternalAssetsToDrive,
  type ExternalSyncCandidate,
  type SyncItemProgress,
} from '../services/driveAssetService';
import { formatBytesCompact, formatOptimizationNotice } from '../utils/imageOptimizer';
import { GoogleDriveConnectButton, useDriveConnected } from './GoogleDriveConnectButton';

interface DriveSyncModalProps {
  project: VNProject;
  onApplySyncedProject: (updated: VNProject) => void;
  onOpenPublishModal?: () => void;
  onClose: () => void;
}

export function DriveSyncModal({
  project,
  onApplySyncedProject,
  onOpenPublishModal,
  onClose,
}: DriveSyncModalProps) {
  const driveConnected = useDriveConnected();
  const [phase, setPhase] = useState<'idle' | 'scanning' | 'confirm' | 'syncing' | 'done'>('idle');
  const [candidates, setCandidates] = useState<ExternalSyncCandidate[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [progressMap, setProgressMap] = useState<Record<string, SyncItemProgress>>({});
  const [summary, setSummary] = useState<{
    succeeded: number;
    failed: number;
    totalOriginalImageBytes: number;
    totalOptimizedImageBytes: number;
    optimizedImageCount: number;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const runScan = useCallback(async () => {
    if (!driveConnected) return;
    setPhase('scanning');
    setErrorMsg(null);
    setSummary(null);
    try {
      const managedIds = await listAllManagedDriveFileIdsInNovel(project);
      const found = scanExternalAssetsForSync(project, managedIds);
      setCandidates(found);
      setSelectedKeys(new Set(found.map((item) => item.key)));
      setProgressMap({});
      setPhase('confirm');
    } catch (err) {
      setPhase('idle');
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memindai aset eksternal pada novel ini.',
      );
    }
  }, [driveConnected, project]);

  useEffect(() => {
    if (driveConnected && phase === 'idle') {
      void runScan();
    }
  }, [driveConnected, phase, runScan]);

  const toggleSelect = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleConfirmSync = async () => {
    const chosen = candidates.filter((c) => selectedKeys.has(c.key));
    if (chosen.length === 0) return;

    setPhase('syncing');
    setErrorMsg(null);
    const initialProgress: Record<string, SyncItemProgress> = {};
    chosen.forEach((item) => {
      initialProgress[item.key] = { key: item.key, status: 'pending' };
    });
    setProgressMap(initialProgress);

    try {
      const result = await syncExternalAssetsToDrive({
        project,
        candidates: chosen,
        onProgress: (update) => {
          setProgressMap((prev) => ({ ...prev, [update.key]: update }));
        },
      });

      if (result.succeededCount > 0) {
        onApplySyncedProject(result.updatedProject);
      }
      setSummary({
        succeeded: result.succeededCount,
        failed: result.failedCount,
        totalOriginalImageBytes: result.totalOriginalImageBytes,
        totalOptimizedImageBytes: result.totalOptimizedImageBytes,
        optimizedImageCount: result.optimizedImageCount,
      });
      setPhase('done');
    } catch (err) {
      if (err instanceof DriveAuthError) {
        setErrorMsg(err.message);
        setPhase('idle');
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Proses sinkronisasi terhenti.');
        setPhase('confirm');
      }
    }
  };

  const novelFolderLabel = sanitizeFolderName(project.title, 'Novel Tanpa Judul');
  const selectedCount = selectedKeys.size;
  const completedCount = Object.values(progressMap).filter(
    (p) => p.status === 'done' || p.status === 'error',
  ).length;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => {
        if (phase !== 'syncing') onClose();
      }}
    >
      <div
        className="w-full max-w-2xl max-h-[86vh] rounded-xl bg-[#151A23] border border-white/12 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-white/8 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <FolderSync className="w-5 h-5 text-[#E8B86D] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-base font-semibold text-white truncate">
                Sync Aset Novel Lama ke Google Drive
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5 truncate font-mono">
                Tujuan: {DRIVE_ROOT_FOLDER_NAME} / {novelFolderLabel}
              </p>
            </div>
          </div>
          {phase !== 'syncing' && (
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/8 transition-colors shrink-0"
              aria-label="Tutup sinkronisasi Drive"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Error banner */}
        {errorMsg && (
          <div className="px-5 py-2.5 bg-red-500/10 border-b border-red-500/20 text-xs text-red-300 flex items-center gap-2 shrink-0">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {!driveConnected ? (
            <div className="py-10 text-center max-w-md mx-auto space-y-4">
              <p className="text-sm text-slate-300 leading-relaxed">
                Hubungkan Google Drive Anda terlebih dahulu untuk memindai tautan eksternal (GitHub
                dan Drive lama) pada novel <strong>{project.title}</strong>.
              </p>
              <div className="flex justify-center">
                <GoogleDriveConnectButton
                  onConnected={() => setErrorMsg(null)}
                  onError={(msg) => setErrorMsg(msg)}
                />
              </div>
            </div>
          ) : phase === 'scanning' ? (
            <div className="py-14 flex flex-col items-center justify-center gap-3 text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-[#E8B86D]" />
              <p className="text-xs">
                Memindai seluruh karakter, latar, dialog, SFX, dan BGM pada novel ini...
              </p>
            </div>
          ) : phase === 'confirm' && candidates.length === 0 ? (
            <div className="py-10 text-center max-w-md mx-auto space-y-3">
              <CheckCircle2 className="w-10 h-10 text-[#73C29B] mx-auto" />
              <h4 className="text-sm font-semibold text-white">
                Semua Aset Eksternal Sudah Rapi di Folder Novel Ini
              </h4>
              <p className="text-xs text-slate-400 leading-relaxed">
                Tidak ditemukan lagi tautan GitHub atau Google Drive lama di luar folder{' '}
                <span className="text-slate-200 font-medium">{novelFolderLabel}</span>. Aset lokal
                dan preset bawaan aplikasi dilewati secara otomatis.
              </p>
            </div>
          ) : (
            <>
              {phase === 'confirm' && (
                <div className="rounded-lg bg-[#0E1117] border border-white/10 p-3.5 flex items-start gap-2.5 text-xs text-slate-300 leading-relaxed">
                  <ShieldCheck className="w-4 h-4 text-[#73C29B] shrink-0 mt-0.5" />
                  <div>
                    <p className="font-medium text-white">
                      Konfirmasi Penyalinan {candidates.length} Aset Eksternal ke Google Drive
                    </p>
                    <p className="text-slate-400 mt-0.5">
                      Aplikasi akan menyalin file di bawah ini ke subfolder kategori masing-masing
                      di <span className="text-slate-200">{novelFolderLabel}</span> dengan izin
                      publik otomatis. Seluruh gambar akan otomatis dioptimalkan ke{' '}
                      <span className="text-slate-200 font-medium">WebP ringan</span> (transparansi
                      PNG tetap utuh) agar cepat dibuka pembaca. File asli di GitHub maupun Drive
                      lama Anda <strong>tidak akan dihapus</strong>.
                    </p>
                  </div>
                </div>
              )}

              {phase === 'syncing' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-300 font-medium">
                      Menyinkronkan &amp; mengoptimalkan aset ke Google Drive...
                    </span>
                    <span className="font-mono tabular-nums text-[#E8B86D]">
                      {completedCount}/{selectedCount}
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-[#0E1117] overflow-hidden border border-white/8">
                    <div
                      className="h-full bg-[#DC4C3E] transition-all duration-300"
                      style={{
                        width: `${
                          selectedCount > 0 ? Math.round((completedCount / selectedCount) * 100) : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>
              )}

              {phase === 'done' && summary && (
                <div className="rounded-lg bg-[#0E1117] border border-[#73C29B]/35 p-4 space-y-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#73C29B]">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      Sinkronisasi Selesai: {summary.succeeded} berhasil
                      {summary.failed > 0 ? `, ${summary.failed} gagal` : ''}
                    </span>
                  </div>
                  {summary.optimizedImageCount > 0 &&
                    summary.totalOriginalImageBytes > summary.totalOptimizedImageBytes && (
                      <p className="text-xs font-mono tabular-nums text-[#E8B86D]">
                        Optimasi WebP ({summary.optimizedImageCount} gambar):{' '}
                        {formatBytesCompact(summary.totalOriginalImageBytes)} →{' '}
                        {formatBytesCompact(summary.totalOptimizedImageBytes)} (hemat{' '}
                        {Math.round(
                          ((summary.totalOriginalImageBytes - summary.totalOptimizedImageBytes) /
                            summary.totalOriginalImageBytes) *
                            100,
                        )}
                        %)
                      </p>
                    )}
                  <p className="text-xs text-slate-300 leading-relaxed">
                    Seluruh referensi aset yang berhasil telah diperbarui ke folder Google Drive
                    novel ini.
                    {project.publishedNovelId
                      ? ' Jangan lupa klik "Perbarui Publikasi" agar pembaca di Galeri langsung memakai tautan baru.'
                      : ''}
                  </p>
                </div>
              )}

              <div className="space-y-2">
                {candidates.map((item) => {
                  const isChecked = selectedKeys.has(item.key);
                  const prog = progressMap[item.key];
                  const folderName = DRIVE_CATEGORY_META[item.category].folderName;
                  return (
                    <div
                      key={item.key}
                      className="rounded-lg bg-[#0E1117] border border-white/8 px-3.5 py-2.5 flex items-start gap-3"
                    >
                      {phase === 'confirm' && (
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleSelect(item.key)}
                          className="mt-1 accent-[#DC4C3E] cursor-pointer"
                        />
                      )}
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-white truncate max-w-[260px]">
                            {item.suggestedFileName}
                          </span>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-white/8 text-slate-300">
                            {item.sourceType === 'github' ? 'GitHub' : 'Drive Lama'}
                          </span>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#E8B86D]/15 text-[#E8B86D]">
                            → {folderName}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 truncate">
                          Dipakai di: {item.usages.slice(0, 3).join(', ')}
                          {item.usages.length > 3 ? ` (+${item.usages.length - 3} lainnya)` : ''}
                        </p>
                        {prog?.status === 'error' && prog.error && (
                          <p className="text-[11px] text-red-400">{prog.error}</p>
                        )}
                      </div>

                      {prog && (
                        <div className="text-[11px] font-medium shrink-0 pt-0.5 text-right">
                          {prog.status === 'pending' && (
                            <span className="text-slate-500">Menunggu</span>
                          )}
                          {prog.status === 'downloading' && (
                            <span className="inline-flex items-center gap-1 text-slate-300">
                              <Loader2 className="w-3 h-3 animate-spin" />
                              Unduh
                            </span>
                          )}
                          {prog.status === 'optimizing' && (
                            <span className="inline-flex items-center gap-1 text-sky-300">
                              <Loader2 className="w-3 h-3 animate-spin" />
                              Optimasi
                            </span>
                          )}
                          {prog.status === 'uploading' && (
                            <span className="inline-flex items-center gap-1 text-[#E8B86D]">
                              <Loader2 className="w-3 h-3 animate-spin" />
                              Unggah
                            </span>
                          )}
                          {prog.status === 'done' && (
                            <div className="flex flex-col items-end">
                              <span className="text-[#73C29B]">Selesai</span>
                              {prog.optimization?.wasOptimized && (
                                <span className="text-[10px] font-mono tabular-nums text-slate-400">
                                  {formatOptimizationNotice(prog.optimization)}
                                </span>
                              )}
                            </div>
                          )}
                          {prog.status === 'error' && (
                            <span className="text-red-400">Gagal</span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-white/8 bg-[#11151D] flex items-center justify-between gap-3 shrink-0">
          {phase === 'confirm' && candidates.length > 0 ? (
            <>
              <button
                type="button"
                onClick={() => void runScan()}
                className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Pindai Ulang</span>
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg bg-white/8 hover:bg-white/14 text-xs font-medium text-slate-200 transition-colors"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={selectedCount === 0}
                  onClick={() => void handleConfirmSync()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] disabled:opacity-50 text-xs font-semibold text-white transition-colors"
                >
                  <FolderSync className="w-3.5 h-3.5" />
                  <span>Mulai Sinkronisasi ({selectedCount} file)</span>
                </button>
              </div>
            </>
          ) : phase === 'done' ? (
            <>
              <div />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg bg-white/8 hover:bg-white/14 text-xs font-medium text-slate-200 transition-colors"
                >
                  Tutup
                </button>
                {project.publishedNovelId && onOpenPublishModal && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPublishModal();
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] text-xs font-semibold text-white transition-colors"
                  >
                    <Globe className="w-3.5 h-3.5" />
                    <span>Perbarui Publikasi</span>
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <div />
              <button
                type="button"
                disabled={phase === 'syncing'}
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-white/8 hover:bg-white/14 disabled:opacity-50 text-xs font-medium text-slate-200 transition-colors"
              >
                Tutup
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
