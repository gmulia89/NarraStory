import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  BookOpen,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Heart,
  ListOrdered,
  Pencil,
  Play,
  RefreshCw,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { signInWithGoogle } from '../firebase';
import {
  buildShareUrl,
  deletePublishedNovel,
  fetchPublishedNovelScenesIndex,
  fetchUserLikedNovelIds,
  listMyPublishedNovels,
  listPublicNovels,
  MIN_READ_DIALOGS,
  MIN_READ_SECONDS,
  toggleNovelLike,
  type PublishedNovelSummary,
  type PublishedSceneItem,
} from '../services/novelCloudService';
import { getGoogleDriveFallbackUrl, resolvePlayableImageUrl } from '../utils/imageUrl';
import {
  extractYouTubeVideoId,
  getYouTubeEmbedUrl,
  getYouTubeThumbnailUrl,
} from '../utils/youtube';
import { getSafeWattpadUrl } from '../utils/wattpad';
import { groupScenesByChapter } from '../types/vn';

interface PublicGalleryProps {
  user: User | null;
  isOwner: boolean;
  onPlayPublished: (novelId: string, sceneId?: string) => void;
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
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [likedIds, setLikedIds] = useState<Set<string>>(() => new Set());
  const [likingIds, setLikingIds] = useState<Record<string, boolean>>({});
  const [chapterModalNovel, setChapterModalNovel] = useState<PublishedNovelSummary | null>(null);
  const [scenesCache, setScenesCache] = useState<Record<string, PublishedSceneItem[]>>({});
  const [loadingChapters, setLoadingChapters] = useState(false);
  const [chaptersError, setChaptersError] = useState<string | null>(null);
  const [chapterFilter, setChapterFilter] = useState<string>('all');
  const [playingVideoNovelId, setPlayingVideoNovelId] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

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
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedId((prev) => (prev === novelId ? null : prev));
      }, 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleDelete = async (novelId: string) => {
    setDeletingId(novelId);
    try {
      await deletePublishedNovel(novelId);
      setNovels((prev) => prev.filter((n) => n.id !== novelId));
      setConfirmDeleteId((prev) => (prev === novelId ? null : prev));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus cerita.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleOpenChapterPicker = async (novel: PublishedNovelSummary) => {
    setPlayingVideoNovelId(null);
    setChapterModalNovel(novel);
    setChapterFilter('all');
    setChaptersError(null);
    if (scenesCache[novel.id]) {
      return;
    }
    setLoadingChapters(true);
    try {
      const items = await fetchPublishedNovelScenesIndex(novel.id);
      setScenesCache((prev) => ({ ...prev, [novel.id]: items }));
    } catch {
      setChaptersError('Gagal memuat daftar babak untuk cerita ini. Coba lagi.');
    } finally {
      setLoadingChapters(false);
    }
  };

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-6 sm:py-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-7">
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

        <div className="flex flex-wrap items-center gap-2">
          {isOwner && (
            <div className="inline-flex items-center h-9 p-1 rounded-lg bg-[#151A23] border border-white/10">
              <button
                type="button"
                onClick={() => setTab('public')}
                className={`h-full px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  effectiveTab === 'public'
                    ? 'bg-white/14 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Galeri Publik
              </button>
              <button
                type="button"
                onClick={() => setTab('mine')}
                className={`h-full px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  effectiveTab === 'mine'
                    ? 'bg-white/14 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                Terbitan Saya
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => void loadNovels()}
            className="inline-flex items-center justify-center h-9 w-9 rounded-lg bg-[#151A23] hover:bg-[#1E2532] border border-white/10 text-slate-300 hover:text-white transition-colors shrink-0"
            title="Muat ulang galeri"
            aria-label="Muat ulang galeri"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          {isOwner && (
            <button
              type="button"
              onClick={onOpenPublishModal}
              className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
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
            const youtubeId = extractYouTubeVideoId(novel.coverVideoUrl);
            const wattpadUrl = getSafeWattpadUrl(novel.wattpadUrl);
            const isPlayingVideo = Boolean(youtubeId && playingVideoNovelId === novel.id);
            const coverPosterUrl = novel.coverImageUrl
              ? resolvePlayableImageUrl(novel.coverImageUrl)
              : youtubeId
                ? getYouTubeThumbnailUrl(youtubeId)
                : '';
            return (
              <article
                key={novel.id}
                className="rounded-xl bg-[#151A23] border border-white/8 hover:border-white/18 transition-colors overflow-hidden flex flex-col"
              >
                <div className="relative aspect-video bg-[#0E1117] overflow-hidden group">
                  {isPlayingVideo && youtubeId ? (
                    <>
                      <iframe
                        src={getYouTubeEmbedUrl(youtubeId, { autoplay: true })}
                        title={`Video sampul ${novel.title}`}
                        className="w-full h-full border-0"
                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                        referrerPolicy="strict-origin-when-cross-origin"
                        allowFullScreen
                      />
                      <button
                        type="button"
                        onClick={() => setPlayingVideoNovelId(null)}
                        className="absolute top-2.5 right-2.5 z-10 inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#0E1117]/90 hover:bg-[#1A212E] border border-white/15 text-[11px] font-medium text-white shadow-lg transition-colors"
                        aria-label={`Tutup video ${novel.title}`}
                      >
                        <X className="w-3 h-3" />
                        <span>Tutup</span>
                      </button>
                    </>
                  ) : (
                    <>
                      {coverPosterUrl && (
                        <img
                          src={coverPosterUrl}
                          alt={novel.title}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            const fallback = getGoogleDriveFallbackUrl(e.currentTarget.src);
                            if (fallback && e.currentTarget.src !== fallback) {
                              e.currentTarget.src = fallback;
                            }
                          }}
                          className="w-full h-full object-cover"
                        />
                      )}
                      <div className="absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-[#151A23] to-transparent pointer-events-none" />
                      {youtubeId ? (
                        <button
                          type="button"
                          onClick={() => setPlayingVideoNovelId(novel.id)}
                          className="absolute inset-0 flex items-center justify-center bg-black/25 hover:bg-black/40 transition-colors focus-visible:outline-none"
                          aria-label={`Putar video sampul ${novel.title}`}
                        >
                          <span className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#0E1117]/85 group-hover:bg-[#DC4C3E] border border-white/20 group-hover:border-[#DC4C3E] text-white text-xs font-semibold shadow-lg transition-colors">
                            <Video className="w-3.5 h-3.5" />
                            <span>Putar Video</span>
                          </span>
                        </button>
                      ) : (
                        <a
                          href={buildShareUrl(novel.id)}
                          onClick={(e) => {
                            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                            e.preventDefault();
                            setPlayingVideoNovelId(null);
                            onPlayPublished(novel.id);
                          }}
                          className="absolute inset-0 focus-visible:outline-none"
                          aria-label={`Mainkan ${novel.title}`}
                        />
                      )}
                    </>
                  )}
                </div>

                <div className="p-4 pt-3 flex-1 flex flex-col justify-between gap-4">
                  <div>
                    <h2
                      className="text-lg font-semibold text-white leading-snug line-clamp-1"
                      style={{ fontFamily: 'var(--font-display)' }}
                    >
                      <a
                        href={buildShareUrl(novel.id)}
                        onClick={(e) => {
                          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                          e.preventDefault();
                          setPlayingVideoNovelId(null);
                          onPlayPublished(novel.id);
                        }}
                        className="hover:text-[#E8B86D] transition-colors"
                      >
                        {novel.title}
                      </a>
                    </h2>
                    <p className="text-xs text-slate-400 mt-1 line-clamp-2 leading-relaxed">
                      {novel.subtitle || 'Visual novel interaktif di Narra Story.'}
                    </p>
                    <p className="text-xs text-slate-400 mt-2.5 truncate">
                      Oleh <span className="text-slate-200">{novel.authorName}</span> ·{' '}
                      <span className="font-mono tabular-nums">
                        {novel.chapters && novel.chapters.length > 0
                          ? `${novel.chapters.length} bab · ${novel.sceneCount} babak`
                          : `${novel.sceneCount} babak`}
                      </span>
                      {novel.status === 'unlisted' ? ' · Tautan saja' : ''}
                    </p>
                    <p className="text-[11px] text-slate-500 mt-1 font-mono tabular-nums">
                      {visits} kunjungan · {reads} dibaca · {likes} suka
                    </p>
                  </div>

                  {/* Clean Action Area */}
                  <div className="space-y-2.5 pt-3 border-t border-white/8">
                    {/* Row 1: Primary Reader Actions */}
                    <div className="grid grid-cols-2 gap-2">
                      <a
                        href={buildShareUrl(novel.id)}
                        onClick={(e) => {
                          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                          e.preventDefault();
                          setPlayingVideoNovelId(null);
                          onPlayPublished(novel.id);
                        }}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 py-2 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] text-white text-xs font-semibold transition-colors whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5 fill-current shrink-0" />
                        <span>Mainkan</span>
                      </a>

                      <button
                        type="button"
                        onClick={() => void handleOpenChapterPicker(novel)}
                        className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-2 rounded-lg bg-white/8 hover:bg-white/14 border border-white/8 text-slate-100 text-xs font-medium transition-colors whitespace-nowrap"
                        title="Pilih babak untuk langsung dibaca"
                      >
                        <ListOrdered className="w-3.5 h-3.5 text-[#E8B86D] shrink-0" />
                        <span>Pilih Babak</span>
                      </button>
                    </div>

                    {/* Row 2: Secondary Reader Actions (Like, Share, Wattpad) */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={Boolean(likingIds[novel.id])}
                          aria-pressed={likedIds.has(novel.id)}
                          onClick={() => void handleToggleLike(novel.id)}
                          className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap disabled:opacity-60 active:scale-95 ${
                            likedIds.has(novel.id)
                              ? 'bg-rose-500/18 border-rose-500/40 text-rose-300 hover:bg-rose-500/25'
                              : 'bg-white/[0.04] border-white/8 hover:bg-white/10 text-slate-200 hover:text-rose-300'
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
                          className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-white/[0.04] hover:bg-white/10 border border-white/8 text-xs font-medium text-slate-200 transition-colors whitespace-nowrap"
                          title="Salin tautan berbagi"
                          aria-label={`Salin tautan ${novel.title}`}
                        >
                          {copiedId === novel.id ? (
                            <Check className="w-3.5 h-3.5 text-[#73C29B]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5 text-slate-400" />
                          )}
                          <span>{copiedId === novel.id ? 'Tersalin' : 'Salin Tautan'}</span>
                        </button>
                      </div>

                      {wattpadUrl && (
                        <a
                          href={wattpadUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-[#FF6122]/15 hover:bg-[#FF6122]/25 border border-[#FF6122]/35 text-xs font-medium text-[#FF9B73] hover:text-white transition-colors whitespace-nowrap"
                          title={`Baca versi Wattpad ${novel.title}`}
                        >
                          <span>Wattpad</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>

                    {/* Row 3: Dedicated Owner Management Bar (Separated from Reader Actions) */}
                    {isOwner && (
                      <div className="pt-2.5 border-t border-white/6 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onLoadIntoStudio(novel.id)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white transition-colors py-1 whitespace-nowrap"
                          title="Muat ke Studio untuk disunting"
                        >
                          <Pencil className="w-3.5 h-3.5 text-[#E8B86D]" />
                          <span>Sunting di Studio</span>
                        </button>

                        {confirmDeleteId === novel.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={deletingId === novel.id}
                              onClick={() => void handleDelete(novel.id)}
                              className="px-2.5 py-1 rounded-md bg-red-500/20 hover:bg-red-500/35 border border-red-500/40 text-[11px] font-semibold text-red-200 transition-colors whitespace-nowrap disabled:opacity-50"
                            >
                              {deletingId === novel.id ? 'Menghapus...' : 'Ya, Tarik'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded-md text-[11px] text-slate-400 hover:text-white transition-colors whitespace-nowrap"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(novel.id)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-red-400 transition-colors py-1 whitespace-nowrap"
                            title="Tarik publikasi novel ini dari galeri"
                            aria-label={`Hapus publikasi ${novel.title}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Tarik</span>
                          </button>
                        )}
                      </div>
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

      {/* Chapter / Babak Picker Modal */}
      {chapterModalNovel && (() => {
        const modalScenes = scenesCache[chapterModalNovel.id] ?? [];
        const modalChapters = chapterModalNovel.chapters ?? [];
        const hasChapters = modalChapters.length > 0;
        const chapterGroups = groupScenesByChapter(modalScenes, modalChapters);
        const visibleGroups =
          chapterFilter === 'all'
            ? chapterGroups.filter((g) => g.scenes.length > 0)
            : chapterGroups.filter((g) =>
                chapterFilter === '__unassigned__'
                  ? g.chapter === null
                  : g.chapter?.id === chapterFilter,
              );

        return (
          <div
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setChapterModalNovel(null)}
          >
            <div
              className="w-full max-w-xl max-h-[82vh] rounded-xl bg-[#151A23] border border-white/12 shadow-2xl flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-white/8">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-[#E8B86D]">
                    {hasChapters ? 'Pilih Bab & Babak Cerita' : 'Pilih Babak Cerita'}
                  </p>
                  <h3
                    className="text-lg font-semibold text-white truncate mt-0.5"
                    style={{ fontFamily: 'var(--font-display)' }}
                  >
                    {chapterModalNovel.title}
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Ketuk salah satu babak di bawah untuk langsung membacanya.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setChapterModalNovel(null)}
                  className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-white/8 transition-colors shrink-0"
                  aria-label="Tutup daftar babak"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {hasChapters && !loadingChapters && !chaptersError && modalScenes.length > 0 && (
                <div className="px-5 py-2.5 border-b border-white/8 bg-[#11161F] flex items-center gap-1.5 overflow-x-auto">
                  <button
                    type="button"
                    onClick={() => setChapterFilter('all')}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                      chapterFilter === 'all'
                        ? 'bg-white/14 border-white/15 text-white'
                        : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-white/5'
                    }`}
                  >
                    Semua Bab
                  </button>
                  {chapterGroups.map((group) => {
                    const key = group.chapter ? group.chapter.id : '__unassigned__';
                    const label = group.chapter ? group.chapter.title : 'Babak Lainnya';
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setChapterFilter(key)}
                        className={`px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                          chapterFilter === key
                            ? 'bg-white/14 border-white/15 text-white'
                            : 'border-transparent text-slate-400 hover:text-slate-200 hover:bg-white/5'
                        }`}
                      >
                        {label}{' '}
                        <span className="font-mono tabular-nums text-[10px] opacity-70">
                          ({group.scenes.length})
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}

              <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
                {loadingChapters && !scenesCache[chapterModalNovel.id] ? (
                  <div className="space-y-2.5">
                    {[0, 1, 2].map((i) => (
                      <div
                        key={i}
                        className="h-16 rounded-lg bg-white/5 border border-white/6 animate-pulse"
                      />
                    ))}
                  </div>
                ) : chaptersError ? (
                  <div className="rounded-lg bg-red-500/10 border border-red-500/20 p-4 text-xs text-red-300 text-center space-y-2.5">
                    <p>{chaptersError}</p>
                    <button
                      type="button"
                      onClick={() => void handleOpenChapterPicker(chapterModalNovel)}
                      className="px-3 py-1.5 rounded-md bg-white/10 hover:bg-white/16 text-white font-medium"
                    >
                      Coba Lagi
                    </button>
                  </div>
                ) : modalScenes.length === 0 ? (
                  <p className="text-sm text-slate-400 text-center py-8">
                    Belum ada daftar babak yang tersedia untuk cerita ini.
                  </p>
                ) : visibleGroups.length === 0 ? (
                  <p className="text-sm text-slate-400 text-center py-8">
                    Belum ada babak di dalam bab ini.
                  </p>
                ) : (
                  visibleGroups.map((group) => (
                    <div
                      key={group.chapter ? group.chapter.id : '__unassigned__'}
                      className="space-y-2.5"
                    >
                      {hasChapters && (
                        <div className="flex items-baseline justify-between gap-2 pb-1.5 border-b border-white/8">
                          <h4 className="text-xs font-semibold text-white tracking-wide truncate">
                            {group.chapter ? (
                              <>
                                <span className="text-[#E8B86D] font-mono tabular-nums mr-1.5">
                                  {String(group.chapterIndex + 1).padStart(2, '0')}
                                </span>
                                {group.chapter.title}
                              </>
                            ) : (
                              <span className="text-slate-300">Babak Lainnya</span>
                            )}
                          </h4>
                          <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
                            {group.scenes.length} babak
                          </span>
                        </div>
                      )}

                      {group.scenes.length === 0 ? (
                        <p className="text-xs text-slate-500 py-2">
                          Belum ada babak di dalam bab ini.
                        </p>
                      ) : (
                        group.scenes.map(({ scene, globalIndex }) => {
                          const sceneBg = chapterModalNovel.backgrounds?.find(
                            (b) => b.id === scene.backgroundId,
                          );
                          const thumbUrl = resolvePlayableImageUrl(
                            sceneBg?.imageUrl || chapterModalNovel.coverImageUrl,
                          );
                          const isStart = scene.id === chapterModalNovel.startSceneId;
                          return (
                            <button
                              key={scene.id}
                              type="button"
                              onClick={() => {
                                const targetNovelId = chapterModalNovel.id;
                                setChapterModalNovel(null);
                                onPlayPublished(targetNovelId, scene.id);
                              }}
                              className="w-full text-left p-3 rounded-lg bg-[#0E1117] hover:bg-[#1A212E] border border-white/8 hover:border-[#DC4C3E]/60 transition-colors flex items-center gap-3.5 group"
                            >
                              <div className="w-20 sm:w-24 aspect-video rounded-md overflow-hidden bg-[#181E29] border border-white/8 shrink-0">
                                {thumbUrl ? (
                                  <img
                                    src={thumbUrl}
                                    alt={scene.title}
                                    referrerPolicy="no-referrer"
                                    onError={(e) => {
                                      const fallback = getGoogleDriveFallbackUrl(
                                        e.currentTarget.src,
                                      );
                                      if (fallback && e.currentTarget.src !== fallback) {
                                        e.currentTarget.src = fallback;
                                      }
                                    }}
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center text-[11px] font-mono text-slate-500">
                                    {globalIndex + 1}
                                  </div>
                                )}
                              </div>

                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-slate-400">
                                  <span className="text-[#E8B86D]">Babak {globalIndex + 1}</span>
                                  {isStart && <span>· Pembuka</span>}
                                  {scene.isEnding && <span>· Akhir</span>}
                                </div>
                                <p className="text-sm font-medium text-white group-hover:text-white truncate mt-0.5">
                                  {scene.title}
                                </p>
                                <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                                  {scene.lineCount} dialog
                                  {scene.endingTitle ? ` · ${scene.endingTitle}` : ''}
                                </p>
                              </div>

                              <Play className="w-4 h-4 text-slate-500 group-hover:text-[#DC4C3E] shrink-0 transition-colors" />
                            </button>
                          );
                        })
                      )}
                    </div>
                  ))
                )}
              </div>

              <div className="px-5 py-3.5 border-t border-white/8 flex items-center justify-between gap-3 bg-[#11161F]">
                <span className="text-xs text-slate-400 font-mono tabular-nums">
                  {hasChapters ? `${modalChapters.length} bab · ` : ''}
                  {scenesCache[chapterModalNovel.id]?.length ?? chapterModalNovel.sceneCount} babak
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const targetNovelId = chapterModalNovel.id;
                    setChapterModalNovel(null);
                    onPlayPublished(targetNovelId);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] text-white text-xs font-semibold transition-colors"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Mulai dari Awal</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
