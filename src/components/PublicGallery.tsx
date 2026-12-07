import { useCallback, useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  BookOpen,
  Check,
  Copy,
  Download,
  Globe,
  Heart,
  Play,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { signInWithGoogle } from '../firebase';
import {
  buildShareUrl,
  deletePublishedNovel,
  fetchUserLikedNovelIds,
  listMyPublishedNovels,
  listPublicNovels,
  MIN_READ_DIALOGS,
  MIN_READ_SECONDS,
  toggleNovelLike,
  type PublishedNovelSummary,
} from '../services/novelCloudService';

interface PublicGalleryProps {
  user: User | null;
  isOwner: boolean;
  onPlayPublished: (novelId: string) => void;
  onLoadIntoStudio: (novelId: string) => void;
  onOpenPublishModal: () => void;
}

export function PublicGallery({
  user,
  isOwner,
  onPlayPublished,
  onLoadIntoStudio,
  onOpenPublishModal,
}: PublicGalleryProps) {
  const [tab, setTab] = useState<'public' | 'mine'>('public');
  const [novels, setNovels] = useState<PublishedNovelSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [likedIds, setLikedIds] = useState<Set<string>>(() => new Set());
  const [likingIds, setLikingIds] = useState<Record<string, boolean>>({});

  const effectiveTab = isOwner ? tab : 'public';

  const loadNovels = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      if (effectiveTab === 'mine' && isOwner && user) {
        const rows = await listMyPublishedNovels(user.uid);
        setNovels(rows);
      } else {
        const rows = await listPublicNovels();
        setNovels(rows);
      }
    } catch (err) {
      let msg = 'Gagal memuat daftar cerita terpublikasi.';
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
      setLoading(false);
    }
  }, [effectiveTab, isOwner, user]);

  useEffect(() => {
    void loadNovels();
  }, [loadNovels]);

  const novelIdsKey = novels.map((n) => n.id).join(',');

  // Hydrate which displayed novels the signed-in reader/owner has already loved
  useEffect(() => {
    const uid = user?.uid;
    if (!uid || !novelIdsKey) {
      setLikedIds(new Set());
      return;
    }
    let active = true;
    fetchUserLikedNovelIds(novelIdsKey.split(','), uid)
      .then((ids) => {
        if (active) setLikedIds(ids);
      })
      .catch(() => {
        // Non-fatal hydration failure
      });
    return () => {
      active = false;
    };
  }, [user?.uid, novelIdsKey]);

  const handleToggleLike = async (novelId: string) => {
    if (likingIds[novelId]) return;
    setErrorMsg(null);
    setLikingIds((prev) => ({ ...prev, [novelId]: true }));
    try {
      if (!user) {
        await signInWithGoogle();
      }
      const currentlyLiked = likedIds.has(novelId);
      const res = await toggleNovelLike(novelId, currentlyLiked);
      setLikedIds((prev) => {
        const next = new Set(prev);
        if (res.liked) {
          next.add(novelId);
        } else {
          next.delete(novelId);
        }
        return next;
      });
      if (res.delta !== 0) {
        setNovels((prev) =>
          prev.map((item) =>
            item.id === novelId
              ? { ...item, likesCount: Math.max(0, (item.likesCount ?? 0) + res.delta) }
              : item,
          ),
        );
      }
    } catch {
      setErrorMsg('Masuk dengan akun Google (sebagai Pembaca) untuk memberi suka pada cerita.');
    } finally {
      setLikingIds((prev) => ({ ...prev, [novelId]: false }));
    }
  };

  const handleCopyShare = async (novelId: string) => {
    try {
      await navigator.clipboard.writeText(buildShareUrl(novelId));
      setCopiedId(novelId);
      window.setTimeout(() => setCopiedId((prev) => (prev === novelId ? null : prev)), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleDelete = async (novelId: string) => {
    setDeletingId(novelId);
    try {
      await deletePublishedNovel(novelId);
      setNovels((prev) => prev.filter((n) => n.id !== novelId));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus cerita.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-6 sm:py-8">
      <div className="flex flex-wrap items-end justify-between gap-4 mb-7">
        <div>
          <h1
            className="text-2xl sm:text-4xl font-semibold text-white tracking-tight [text-wrap:balance]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Galeri Narra Story
          </h1>
          <p className="text-sm text-slate-400 mt-1.5 max-w-xl">
            {user && !isOwner
              ? `Masuk sebagai ${user.displayName || user.email} · Pembaca (akses Galeri). Pilih cerita untuk membaca atau beri suka.`
              : 'Pilih visual novel interaktif di bawah ini dan langsung mainkan tanpa perlu masuk akun.'}
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {isOwner && (
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-[#151A23] border border-white/8">
              <button
                type="button"
                onClick={() => setTab('public')}
                className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  effectiveTab === 'public'
                    ? 'bg-white/12 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Galeri Publik
              </button>
              <button
                type="button"
                onClick={() => setTab('mine')}
                className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  effectiveTab === 'mine'
                    ? 'bg-white/12 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Semua Terbitan Saya
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => void loadNovels()}
            className="p-2 rounded-lg bg-[#151A23] hover:bg-[#1E2532] border border-white/8 text-slate-300 hover:text-white transition-colors"
            title="Muat ulang galeri"
            aria-label="Muat ulang galeri"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          {isOwner && (
            <button
              type="button"
              onClick={onOpenPublishModal}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Publikasikan Novel</span>
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="mb-5 rounded-lg bg-red-500/10 border border-red-500/20 px-4 py-3 text-xs text-red-300">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[0, 1, 2].map((skeleton) => (
            <div
              key={skeleton}
              className="rounded-xl bg-[#151A23] border border-white/8 overflow-hidden animate-pulse"
            >
              <div className="aspect-video bg-white/5" />
              <div className="p-4 space-y-2.5">
                <div className="h-5 w-2/3 bg-white/8 rounded" />
                <div className="h-3.5 w-full bg-white/5 rounded" />
                <div className="h-3 w-1/2 bg-white/5 rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : novels.length === 0 ? (
        <div className="rounded-xl bg-[#151A23] border border-white/8 p-10 text-center max-w-lg mx-auto space-y-4">
          <h2
            className="text-xl font-semibold text-white"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Belum ada cerita yang dipublikasikan
          </h2>
          <p className="text-sm text-slate-400 leading-relaxed">
            {isOwner
              ? 'Publikasikan visual novel pertamamu dari Studio agar pembaca umum dapat langsung memainkannya di sini.'
              : 'Penulis Narra Story sedang menyiapkan cerita interaktif pertama. Silakan kembali lagi nanti.'}
          </p>
          {isOwner && (
            <button
              type="button"
              onClick={onOpenPublishModal}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] text-white text-sm font-semibold transition-colors"
            >
              <Globe className="w-4 h-4" />
              <span>Publikasikan Novel Sekarang</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {novels.map((novel) => {
            const visits = novel.visitCount ?? 0;
            const reads = novel.readCount ?? 0;
            const likes = novel.likesCount ?? 0;
            return (
              <article
                key={novel.id}
                className="rounded-xl bg-[#151A23] border border-white/8 hover:border-white/18 transition-colors overflow-hidden flex flex-col"
              >
                <div className="relative aspect-video bg-[#0E1117] overflow-hidden">
                  {novel.coverImageUrl && (
                    <img
                      src={novel.coverImageUrl}
                      alt={novel.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  )}
                  <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#151A23] to-transparent" />
                </div>

                <div className="p-4 pt-2 flex-1 flex flex-col justify-between gap-4">
                  <div>
                    <h2
                      className="text-lg font-semibold text-white leading-snug line-clamp-1"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      {novel.title}
                    </h2>
                    <p className="text-xs text-slate-400 mt-1 line-clamp-2 leading-relaxed">
                      {novel.subtitle || 'Visual novel interaktif di Narra Story.'}
                    </p>
                    <p className="text-xs text-slate-400 mt-2.5 truncate">
                      Oleh <span className="text-slate-200">{novel.authorName}</span> ·{' '}
                      <span className="font-mono tabular-nums">{novel.sceneCount} babak</span>
                      {novel.status === 'unlisted' ? ' · Tautan saja' : ''}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
                      {visits} kunjungan · {reads} dibaca · {likes} suka
                    </p>
                  </div>

                  <div className="flex items-center gap-2 pt-3 border-t border-white/6">
                    <button
                      type="button"
                      onClick={() => onPlayPublished(novel.id)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Mainkan</span>
                    </button>

                    <button
                      type="button"
                      disabled={Boolean(likingIds[novel.id])}
                      aria-pressed={likedIds.has(novel.id)}
                      onClick={() => void handleToggleLike(novel.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg border text-xs font-medium transition-all duration-150 whitespace-nowrap disabled:opacity-60 active:scale-95 ${
                        likedIds.has(novel.id)
                          ? 'bg-rose-500/18 border-rose-500/40 text-rose-300 hover:bg-rose-500/25'
                          : 'bg-white/8 border-transparent hover:bg-white/14 text-slate-200 hover:text-rose-300'
                      }`}
                      title={likedIds.has(novel.id) ? 'Batalkan suka' : 'Sukai cerita ini'}
                      aria-label={
                        likedIds.has(novel.id)
                          ? `Batalkan suka pada ${novel.title}`
                          : `Sukai ${novel.title}`
                      }
                    >
                      <Heart
                        className={`w-3.5 h-3.5 transition-transform duration-150 ${
                          likedIds.has(novel.id) ? 'fill-rose-500 text-rose-500 scale-110' : ''
                        }`}
                      />
                      <span className="font-mono tabular-nums">{likes}</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleCopyShare(novel.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-white/8 hover:bg-white/14 text-xs text-slate-200 transition-colors whitespace-nowrap"
                      title="Salin tautan berbagi"
                      aria-label={`Salin tautan ${novel.title}`}
                    >
                      {copiedId === novel.id ? (
                        <Check className="w-3.5 h-3.5 text-[#73C29B]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedId === novel.id ? 'Tersalin' : 'Tautan'}</span>
                    </button>

                    {isOwner && (
                      <>
                        <button
                          type="button"
                          onClick={() => onLoadIntoStudio(novel.id)}
                          className="p-2 rounded-lg bg-white/8 hover:bg-white/14 text-slate-200 transition-colors"
                          title="Muat ke Studio untuk disunting"
                          aria-label={`Sunting ${novel.title}`}
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={deletingId === novel.id}
                          onClick={() => void handleDelete(novel.id)}
                          className="p-2 rounded-lg bg-white/6 hover:bg-red-500/20 text-slate-400 hover:text-red-300 transition-colors"
                          title="Tarik publikasi"
                          aria-label={`Hapus publikasi ${novel.title}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <div className="mt-8 pt-4 border-t border-white/6 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span className="inline-flex items-center gap-1.5">
          <BookOpen className="w-3.5 h-3.5 text-[#E8B86D]" />
          <span>
            Kunjungan dihitung 1x per IP per hari · Dibaca tercatat setelah minimal {MIN_READ_SECONDS} detik &amp; {MIN_READ_DIALOGS} dialog atau pergantian babak.
          </span>
        </span>
      </div>
    </div>
  );
}
