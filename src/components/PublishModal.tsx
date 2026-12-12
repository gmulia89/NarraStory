import { useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Check,
  Copy,
  ExternalLink,
  Globe,
  Link2,
  LogIn,
  LogOut,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { signInWithGoogle, signOutUser } from '../firebase';
import { countCoverCharacters, type VNProject } from '../types/vn';
import {
  buildShareUrl,
  deletePublishedNovel,
  isOwnerUser,
  publishNovelProject,
  type PublishVisibility,
} from '../services/novelCloudService';
import { extractYouTubeVideoId } from '../utils/youtube';
import { getSafeWattpadUrl } from '../utils/wattpad';

interface PublishModalProps {
  project: VNProject;
  user: User | null;
  onClose: () => void;
  onPublished: (novelId: string, authorName: string) => void;
  onUnpublished: () => void;
  onOpenPublishedReader: (novelId: string) => void;
}

export function PublishModal({
  project,
  user,
  onClose,
  onPublished,
  onUnpublished,
  onOpenPublishedReader,
}: PublishModalProps) {
  const [authorName, setAuthorName] = useState<string>(
    project.author || user?.displayName || 'Narra Story',
  );
  const [visibility, setVisibility] = useState<PublishVisibility>('published');
  const [submitting, setSubmitting] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [unpublishing, setUnpublishing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [publishedId, setPublishedId] = useState<string | null>(
    project.publishedNovelId ?? null,
  );
  const [replacedNotice, setReplacedNotice] = useState<number>(0);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const ownerVerified = isOwnerUser(user);
  const shareUrl = publishedId ? buildShareUrl(publishedId) : '';

  const handleSignIn = async () => {
    setErrorMsg(null);
    setAuthBusy(true);
    try {
      const cred = await signInWithGoogle();
      if (!project.author || project.author === 'Narra Story' || project.author === 'LayarKisah') {
        setAuthorName(cred.user.displayName || 'Narra Story');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Gagal masuk dengan Google. Pastikan popup tidak diblokir.',
      );
    } finally {
      setAuthBusy(false);
    }
  };

  const handlePublish = async () => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const res = await publishNovelProject(project, {
        authorName: authorName.trim() || user?.displayName || 'Narra Story',
        status: visibility,
        existingNovelId: publishedId,
      });
      setPublishedId(res.novelId);
      setReplacedNotice(res.replacedLocalImages);
      onPublished(res.novelId, authorName.trim() || user?.displayName || 'Narra Story');
    } catch (err) {
      let msg = 'Gagal mempublikasikan visual novel.';
      if (err instanceof Error) {
        try {
          const parsed = JSON.parse(err.message) as { error?: string };
          msg = parsed.error || err.message;
        } catch {
          msg = err.message;
        }
      }
      setErrorMsg(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleUnpublish = async () => {
    if (!publishedId) return;
    setErrorMsg(null);
    setUnpublishing(true);
    try {
      await deletePublishedNovel(publishedId);
      setPublishedId(null);
      setReplacedNotice(0);
      onUnpublished();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menarik publikasi.');
    } finally {
      setUnpublishing(false);
    }
  };

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        copyTimerRef.current = null;
      }, 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl bg-[#151A23] border border-white/12 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/8">
          <div>
            <h2 className="text-base font-semibold text-white">Publikasikan Visual Novel</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Terbitkan ke Galeri Narra Story atau bagikan lewat tautan langsung
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/8 transition-colors"
            aria-label="Tutup jendela publikasi"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Novel summary */}
          <div className="rounded-lg bg-[#0E1117] border border-white/8 p-4">
            <h3
              className="text-base font-semibold text-white"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              {project.title}
            </h3>
            <p className="text-xs text-slate-400 mt-1 line-clamp-2">{project.subtitle}</p>
            <p className="text-xs text-slate-500 mt-2 font-mono tabular-nums">
              {project.chapters && project.chapters.length > 0
                ? `${project.chapters.length} bab · `
                : ''}
              {project.scenes.length} babak · {countCoverCharacters(project.characters)} karakter ·{' '}
              {project.backgrounds.length} latar
              {extractYouTubeVideoId(project.coverVideoUrl) ? ' · Video YouTube' : ''}
              {getSafeWattpadUrl(project.wattpadUrl) ? ' · Wattpad' : ''}
            </p>
          </div>

          {!user ? (
            <div className="space-y-4">
              <p className="text-sm text-slate-300 leading-relaxed">
                Masuk menggunakan akun Google pemilik untuk mempublikasikan cerita ke Narra Story. Pembaca umum tetap dapat membaca di Galeri tanpa perlu masuk.
              </p>

              {errorMsg && (
                <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3.5 py-2.5">
                  {errorMsg}
                </p>
              )}

              <button
                type="button"
                disabled={authBusy}
                onClick={handleSignIn}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] disabled:opacity-60 text-white text-sm font-semibold transition-colors"
              >
                <LogIn className="w-4 h-4" />
                <span>{authBusy ? 'Menghubungkan...' : 'Masuk sebagai Pemilik'}</span>
              </button>
            </div>
          ) : !ownerVerified ? (
            <div className="space-y-4">
              <div className="rounded-lg bg-amber-500/10 border border-amber-500/20 p-4 flex items-start gap-3">
                <ShieldAlert className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                <p className="text-xs text-amber-200 leading-relaxed">
                  Akun <strong className="text-white">{user.email}</strong> tidak memiliki izin publikasi. Hanya pemilik Narra Story yang dapat menerbitkan atau mengubah cerita.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void signOutUser()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-white/10 hover:bg-white/15 text-white text-sm font-medium transition-colors"
              >
                <LogOut className="w-4 h-4" />
                <span>Keluar & Ganti Akun</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Signed-in account bar */}
              <div className="flex items-center justify-between gap-3 text-xs text-slate-400">
                <span className="truncate">
                  Pemilik: <strong className="text-slate-200">{user.email}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  className="inline-flex items-center gap-1 text-slate-400 hover:text-white transition-colors whitespace-nowrap"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Keluar</span>
                </button>
              </div>

              {/* Author display name */}
              <div>
                <label className="block text-xs text-slate-400 mb-1.5">
                  Nama Pena / Penulis (tampil di Galeri)
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={authorName}
                  onChange={(e) => setAuthorName(e.target.value)}
                  placeholder="Nama penulis..."
                  className="w-full rounded-lg bg-[#0E1117] border border-white/12 px-3.5 py-2 text-sm text-white focus:outline-none focus:border-[#DC4C3E]"
                />
              </div>

              {/* Visibility selector */}
              <div>
                <label className="block text-xs text-slate-400 mb-2">Visibilitas Publikasi</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setVisibility('published')}
                    className={`text-left p-3 rounded-lg border transition-colors ${
                      visibility === 'published'
                        ? 'bg-[#1D2432] border-[#DC4C3E] text-white'
                        : 'bg-[#0E1117] border-white/10 text-slate-300 hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      <Globe className="w-3.5 h-3.5 text-[#E8B86D]" />
                      <span>Publik</span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Muncul di Galeri Pembaca & dapat dibuka tanpa login.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setVisibility('unlisted')}
                    className={`text-left p-3 rounded-lg border transition-colors ${
                      visibility === 'unlisted'
                        ? 'bg-[#1D2432] border-[#DC4C3E] text-white'
                        : 'bg-[#0E1117] border-white/10 text-slate-300 hover:border-white/20'
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      <Link2 className="w-3.5 h-3.5 text-[#E8B86D]" />
                      <span>Tautan Saja</span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Hanya dapat dimainkan oleh orang yang memiliki tautan.
                    </p>
                  </button>
                </div>
              </div>

              {replacedNotice > 0 && (
                <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3.5 py-2.5 leading-relaxed">
                  {replacedNotice} gambar unggahan lokal lama diganti ke ilustrasi bawaan agar ukuran data cloud tetap ringan. Unggah gambar melalui Google Drive di menu Karakter atau Latar agar tersimpan permanen.
                </p>
              )}

              {errorMsg && (
                <p className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3.5 py-2.5">
                  {errorMsg}
                </p>
              )}

              {/* Share URL section once published */}
              {publishedId && (
                <div className="rounded-lg bg-[#0E1117] border border-white/12 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#73C29B]">
                      Novel terpublikasi daring
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenPublishedReader(publishedId);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 text-slate-300 hover:text-white transition-colors"
                    >
                      <span>Buka sebagai Pembaca</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={shareUrl}
                      className="flex-1 min-w-0 rounded-md bg-[#151A23] border border-white/10 px-2.5 py-1.5 text-xs font-mono text-slate-200 focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={handleCopyLink}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/16 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0"
                    >
                      {copied ? <Check className="w-3.5 h-3.5 text-[#73C29B]" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copied ? 'Tersalin' : 'Salin'}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Action buttons */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/8">
                {publishedId ? (
                  <button
                    type="button"
                    disabled={unpublishing}
                    onClick={handleUnpublish}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium text-slate-400 hover:text-red-400 disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{unpublishing ? 'Menarik...' : 'Tarik Publikasi'}</span>
                  </button>
                ) : (
                  <span className="text-xs text-slate-500">Siap dibagikan ke pembaca</span>
                )}

                <button
                  type="button"
                  disabled={submitting}
                  onClick={handlePublish}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] disabled:opacity-60 text-white text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  <Globe className="w-4 h-4" />
                  <span>
                    {submitting
                      ? 'Menyimpan...'
                      : publishedId
                        ? 'Perbarui Publikasi'
                        : 'Publikasikan Sekarang'}
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
