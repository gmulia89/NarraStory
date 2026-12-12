import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { BookOpen, CheckCircle2, HardDrive, Loader2, LogIn, LogOut } from 'lucide-react';
import { auth, connectGoogleDrive, signInWithGoogle, signOutUser } from './firebase';
import { useDriveConnected } from './components/GoogleDriveConnectButton';
import type { AppView, VNProject, VNSaveSlot } from './types/vn';
import { createStarterProject } from './data/starterProject';
import {
  createBlankProject,
  createId,
  loadActiveProjectId,
  loadProjects,
  loadSaveSlots,
  persistSaveSlots,
  saveActiveProjectId,
  saveProjects,
} from './utils/storage';
import {
  fetchPublishedNovelFull,
  getNovelIdFromUrl,
  isOwnerUser,
  setNovelIdInUrl,
  type PublishedNovelSummary,
} from './services/novelCloudService';
import { syncClientSeoHead } from './utils/seoClient';
import { ScriptStudio } from './components/ScriptStudio';
import { VNPlayer } from './components/VNPlayer';
import { CharacterStudio } from './components/CharacterStudio';
import { BackgroundStudio } from './components/BackgroundStudio';
import { PublicGallery } from './components/PublicGallery';
import { PublishModal } from './components/PublishModal';

const OWNER_NAV_ITEMS: { id: AppView; label: string }[] = [
  { id: 'gallery', label: 'Galeri' },
  { id: 'script', label: 'Naskah' },
  { id: 'play', label: 'Mainkan' },
  { id: 'characters', label: 'Karakter' },
  { id: 'backgrounds', label: 'Latar' },
];

const PUBLIC_NAV_ITEMS: { id: AppView; label: string }[] = [
  { id: 'gallery', label: 'Galeri' },
];

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [driveConnecting, setDriveConnecting] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const driveConnected = useDriveConnected();

  const [projects, setProjects] = useState<VNProject[]>(() => loadProjects());
  const [activeProjectId, setActiveProjectId] = useState<string>(() =>
    loadActiveProjectId(projects),
  );
  const project = projects.find((p) => p.id === activeProjectId) ?? projects[0];

  const [saveSlots, setSaveSlots] = useState<(VNSaveSlot | null)[]>(() => loadSaveSlots());
  // Default to Public Gallery so anyone can browse & read without signing in
  const [activeView, setActiveView] = useState<AppView>('gallery');
  const [selectedSceneId, setSelectedSceneId] = useState<string>(
    () => project.startSceneId || project.scenes[0]?.id || '',
  );
  const [playLaunchConfig, setPlayLaunchConfig] = useState<{
    sceneId?: string;
    immediate: boolean;
    runKey: number;
  }>({ immediate: false, runKey: 0 });

  // Published reader state (when viewing a novel from Gallery or shared ?novel= link)
  const [readerNovel, setReaderNovel] = useState<{
    summary: PublishedNovelSummary;
    project: VNProject;
  } | null>(null);
  const [loadingSharedNovel, setLoadingSharedNovel] = useState(false);
  const [sharedLoadError, setSharedLoadError] = useState<string | null>(null);
  const [showPublishModal, setShowPublishModal] = useState(false);
  const openNovelReqIdRef = useRef(0);

  const isOwner = isOwnerUser(user);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser && !isOwnerUser(nextUser)) {
        setShowPublishModal(false);
        setAuthNotice(
          `Masuk sebagai Pembaca (${nextUser.displayName || nextUser.email || 'Pengunjung'}). Anda dapat mengakses Galeri dan menyukai cerita.`,
        );
      } else {
        setAuthNotice(null);
      }
    });
    return unsubscribe;
  }, []);

  // Strictly keep guests & signed-in Readers in Gallery (or reading a published novel opened from Gallery)
  useEffect(() => {
    if (!authReady || isOwner) return;
    const isRestrictedStudioView =
      activeView === 'script' || activeView === 'characters' || activeView === 'backgrounds';
    const isLocalDraftPlay =
      activeView === 'play' && !readerNovel && !loadingSharedNovel && !getNovelIdFromUrl();

    if (isRestrictedStudioView || isLocalDraftPlay) {
      setActiveView('gallery');
    }
    setShowPublishModal(false);
  }, [authReady, isOwner, activeView, readerNovel, loadingSharedNovel]);

  useEffect(() => {
    if (isOwner) {
      saveProjects(projects);
      saveActiveProjectId(project.id);
    }
  }, [projects, project.id, isOwner]);

  const openPublishedNovel = useCallback(
    async (
      novelId: string,
      targetSceneId?: string,
      options?: { pushHistory?: boolean },
    ) => {
      const reqId = ++openNovelReqIdRef.current;
      setLoadingSharedNovel(true);
      setSharedLoadError(null);
      setActiveView('play');
      setNovelIdInUrl(novelId, options?.pushHistory ?? true);
      try {
        const loaded = await fetchPublishedNovelFull(novelId);
        if (openNovelReqIdRef.current !== reqId) return;
        if (!loaded) {
          setReaderNovel(null);
          setSharedLoadError(
            'Visual novel dengan tautan ini tidak ditemukan atau sudah ditarik oleh penulisnya.',
          );
        } else {
          const hasTarget =
            Boolean(targetSceneId) &&
            loaded.project.scenes.some((sc) => sc.id === targetSceneId);
          const resolvedSceneId = hasTarget
            ? targetSceneId!
            : loaded.project.startSceneId || loaded.project.scenes[0]?.id;
          setReaderNovel(loaded);
          setPlayLaunchConfig((prev) => ({
            sceneId: resolvedSceneId,
            immediate: hasTarget,
            runKey: prev.runKey + 1,
          }));
        }
      } catch {
        if (openNovelReqIdRef.current !== reqId) return;
        setReaderNovel(null);
        setSharedLoadError('Gagal memuat visual novel terpublikasi. Coba muat ulang halaman.');
      } finally {
        if (openNovelReqIdRef.current === reqId) {
          setLoadingSharedNovel(false);
        }
      }
    },
    [],
  );

  // Automatically open shared reader link (?novel=<id>) on page load & sync browser Back/Forward
  useEffect(() => {
    const urlNovelId = getNovelIdFromUrl();
    if (urlNovelId) {
      void openPublishedNovel(urlNovelId, undefined, { pushHistory: false });
    }
  }, [openPublishedNovel]);

  useEffect(() => {
    const onPopState = () => {
      const urlNovelId = getNovelIdFromUrl();
      if (urlNovelId) {
        void openPublishedNovel(urlNovelId, undefined, { pushHistory: false });
      } else {
        openNovelReqIdRef.current += 1;
        setLoadingSharedNovel(false);
        setReaderNovel(null);
        setSharedLoadError(null);
        setActiveView('gallery');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [openPublishedNovel]);

  // Keep document title, meta tags, canonical URL, and JSON-LD synchronized with active view
  useEffect(() => {
    syncClientSeoHead({
      activeView,
      readerNovel: readerNovel?.summary ?? null,
      sharedLoadError,
    });
  }, [activeView, readerNovel, sharedLoadError]);

  const handleLogin = async () => {
    setAuthBusy(true);
    setAuthNotice(null);
    try {
      const cred = await signInWithGoogle();
      if (isOwnerUser(cred.user)) {
        if (!readerNovel && activeView === 'gallery') {
          setActiveView('script');
        }
      } else {
        setShowPublishModal(false);
        if (!readerNovel) {
          setActiveView('gallery');
        }
        setAuthNotice(
          `Masuk sebagai Pembaca (${cred.user.displayName || cred.user.email || 'Pengunjung'}). Anda dapat mengakses Galeri dan menyukai cerita.`,
        );
      }
    } catch {
      setAuthNotice('Gagal masuk dengan Google. Pastikan popup tidak diblokir peramban.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleConnectDriveHeader = async () => {
    if (driveConnecting || !isOwner) return;
    setDriveConnecting(true);
    setAuthNotice(null);
    try {
      await connectGoogleDrive();
    } catch (err) {
      const msg =
        err instanceof Error && err.message.includes('popup-closed')
          ? 'Jendela sambung Google Drive ditutup sebelum selesai.'
          : 'Gagal menghubungkan Google Drive. Pastikan popup tidak diblokir peramban.';
      setAuthNotice(msg);
    } finally {
      setDriveConnecting(false);
    }
  };

  const handleSignOut = async () => {
    setAuthBusy(true);
    setAuthNotice(null);
    setShowPublishModal(false);
    try {
      await signOutUser();
      if (!readerNovel) {
        setActiveView('gallery');
      }
    } catch {
      setAuthNotice('Gagal keluar dari akun. Silakan coba lagi.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleUpdateProject = (updater: (prev: VNProject) => VNProject) => {
    if (!isOwner) return;
    setProjects((prevList) =>
      prevList.map((item) => (item.id === project.id ? updater(item) : item)),
    );
  };

  const handleSelectProject = (projectId: string) => {
    if (!isOwner) return;
    const found = projects.find((p) => p.id === projectId);
    if (!found) return;
    setActiveProjectId(found.id);
    setSelectedSceneId(found.startSceneId || found.scenes[0]?.id || '');
  };

  const handleCreateProject = (options: {
    title: string;
    subtitle: string;
    mode: 'blank' | 'starter';
  }) => {
    if (!isOwner) return;
    const authorName = user?.displayName || 'Narra Story';
    const created: VNProject =
      options.mode === 'blank'
        ? createBlankProject({
            title: options.title,
            subtitle: options.subtitle,
            author: authorName,
          })
        : {
            ...createStarterProject(),
            id: createId('novel'),
            title: options.title.trim() || 'Salinan Senja di Stasiun Kerta',
            subtitle:
              options.subtitle.trim() || createStarterProject().subtitle,
            author: authorName,
            publishedNovelId: undefined,
            updatedAt: new Date().toISOString(),
          };

    openNovelReqIdRef.current += 1;
    setLoadingSharedNovel(false);
    setProjects((prev) => [created, ...prev]);
    setActiveProjectId(created.id);
    setSelectedSceneId(created.startSceneId || created.scenes[0]?.id || '');
    setReaderNovel(null);
    setSharedLoadError(null);
    setNovelIdInUrl(null);
    setActiveView('script');
  };

  const handleDeleteProject = (projectId: string) => {
    if (!isOwner) return;
    setProjects((prev) => {
      const remaining = prev.filter((p) => p.id !== projectId);
      const nextList =
        remaining.length > 0
          ? remaining
          : [createBlankProject({ author: user?.displayName || 'Narra Story' })];
      const nextActive = nextList[0];
      setActiveProjectId(nextActive.id);
      setSelectedSceneId(nextActive.startSceneId || nextActive.scenes[0]?.id || '');
      return nextList;
    });
  };

  const handleSaveSlot = (slotIdx: number, slot: VNSaveSlot) => {
    setSaveSlots((prev) => {
      const next = [...prev];
      next[slotIdx] = slot;
      persistSaveSlots(next);
      return next;
    });
  };

  const handlePlayLocalFromTitle = () => {
    if (!isOwner) return;
    openNovelReqIdRef.current += 1;
    setLoadingSharedNovel(false);
    setReaderNovel(null);
    setSharedLoadError(null);
    setNovelIdInUrl(null);
    setPlayLaunchConfig((prev) => ({
      sceneId: project.startSceneId,
      immediate: false,
      runKey: prev.runKey + 1,
    }));
    setActiveView('play');
  };

  const handlePlayLocalFromScene = (sceneId: string) => {
    if (!isOwner) return;
    openNovelReqIdRef.current += 1;
    setLoadingSharedNovel(false);
    setReaderNovel(null);
    setSharedLoadError(null);
    setNovelIdInUrl(null);
    setPlayLaunchConfig((prev) => ({
      sceneId,
      immediate: true,
      runKey: prev.runKey + 1,
    }));
    setActiveView('play');
  };

  const handleLoadPublishedIntoStudio = async (novelId: string) => {
    if (!isOwner) return;
    const reqId = ++openNovelReqIdRef.current;
    setLoadingSharedNovel(false);
    try {
      const loaded = await fetchPublishedNovelFull(novelId);
      if (openNovelReqIdRef.current !== reqId || !loaded) return;
      const editable: VNProject = {
        ...loaded.project,
        publishedNovelId: loaded.summary.id,
      };
      setProjects((prev) => {
        const exists = prev.some(
          (p) => p.id === editable.id || p.publishedNovelId === editable.publishedNovelId,
        );
        if (exists) {
          return prev.map((p) =>
            p.id === editable.id || p.publishedNovelId === editable.publishedNovelId
              ? { ...editable, id: p.id }
              : p,
          );
        }
        return [editable, ...prev];
      });
      const existingMatch = projects.find(
        (p) => p.id === editable.id || p.publishedNovelId === editable.publishedNovelId,
      );
      setActiveProjectId(existingMatch?.id ?? editable.id);
      setSelectedSceneId(editable.startSceneId || editable.scenes[0]?.id || '');
      setReaderNovel(null);
      setSharedLoadError(null);
      setNovelIdInUrl(null);
      setActiveView('script');
    } catch {
      // Handled inside service
    }
  };

  const handleResetStarter = () => {
    if (!isOwner) return;
    const starter: VNProject = {
      ...createStarterProject(),
      id: project.id,
    };
    setProjects((prev) => prev.map((p) => (p.id === project.id ? starter : p)));
    setSelectedSceneId(starter.startSceneId);
  };

  const handleImportProject = (imported: VNProject) => {
    if (!isOwner) return;
    const normalized: VNProject = {
      ...imported,
      id: imported.id || createId('novel'),
      updatedAt: new Date().toISOString(),
    };
    setProjects((prev) => {
      const exists = prev.some((p) => p.id === normalized.id);
      return exists
        ? prev.map((p) => (p.id === normalized.id ? normalized : p))
        : [normalized, ...prev];
    });
    setActiveProjectId(normalized.id);
    setSelectedSceneId(normalized.startSceneId || normalized.scenes[0]?.id || '');
  };

  const handleNavigate = (target: AppView) => {
    if (target === 'play') {
      if (isOwner) {
        handlePlayLocalFromTitle();
      }
      return;
    }
    if ((target === 'script' || target === 'characters' || target === 'backgrounds') && !isOwner) {
      return;
    }
    openNovelReqIdRef.current += 1;
    setLoadingSharedNovel(false);
    setReaderNovel(null);
    setSharedLoadError(null);
    setNovelIdInUrl(null, target === 'gallery');
    setActiveView(target);
  };

  const navItems = isOwner ? OWNER_NAV_ITEMS : PUBLIC_NAV_ITEMS;
  const activePlayerProject = readerNovel ? readerNovel.project : isOwner ? project : null;

  return (
    <div className="min-h-screen bg-[#0E1117] text-[#F3F4F6] flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 h-14 bg-[#0E1117]/95 backdrop-blur-md border-b border-white/8">
        <div className="max-w-[1440px] h-full mx-auto px-4 sm:px-6 flex items-center justify-between gap-3 sm:gap-8">
          {/* Zone 1: Single-element Brand Wordmark */}
          <button
            type="button"
            onClick={() => handleNavigate('gallery')}
            className="text-base sm:text-lg font-semibold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC4C3E] rounded"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            Narra Story
          </button>

          {/* Zone 2: Single-line Navigation Links (Owner sees full Studio + Gallery; Public sees Gallery) */}
          <nav
            aria-label="Navigasi utama"
            className="min-w-0 flex items-center gap-4 sm:gap-7 overflow-x-auto"
          >
            {navItems.map((item) => {
              const isActive = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:text-white ${
                    isActive ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span className="absolute inset-x-0 bottom-0 h-[2px] bg-[#DC4C3E]" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Account Sign-in / Sign-out */}
          <div className="flex items-center gap-2.5 shrink-0">
            {user ? (
              <>
                <span className="hidden lg:inline text-xs text-slate-400 truncate max-w-[170px]">
                  {user.displayName || user.email} · {isOwner ? 'Pemilik' : 'Pembaca'}
                </span>
                {isOwner &&
                  (driveConnected ? (
                    <span
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#73C29B]/12 border border-[#73C29B]/30 text-[11px] sm:text-xs font-medium text-[#73C29B] whitespace-nowrap shrink-0"
                      title="Tersinkron dengan Google Drive (Narra Story Assets siap untuk unggah & sync)"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span className="hidden sm:inline">Drive Aktif</span>
                      <span className="sm:hidden">Drive</span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={driveConnecting}
                      onClick={() => void handleConnectDriveHeader()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#E8B86D]/12 hover:bg-[#E8B86D]/20 border border-[#E8B86D]/35 disabled:opacity-60 text-[11px] sm:text-xs font-medium text-[#E8B86D] transition-colors whitespace-nowrap shrink-0"
                      title="Hubungkan Google Drive agar bisa unggah langsung & sync aset novel"
                    >
                      {driveConnecting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      ) : (
                        <HardDrive className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span className="hidden sm:inline">
                        {driveConnecting ? 'Menghubungkan...' : 'Hubungkan Drive'}
                      </span>
                      <span className="sm:hidden">Drive</span>
                    </button>
                  ))}
                <button
                  type="button"
                  disabled={authBusy}
                  onClick={() => void handleSignOut()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-white/8 hover:bg-white/15 disabled:opacity-60 text-xs sm:text-sm font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0"
                  title={`Keluar dari akun ${user.email ?? (isOwner ? 'pemilik' : 'pembaca')}`}
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Keluar</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={authBusy}
                onClick={() => void handleLogin()}
                className="inline-flex items-center gap-1.5 px-3.5 sm:px-4 py-2 rounded-lg bg-white/10 hover:bg-white/16 disabled:opacity-60 text-xs sm:text-sm font-medium text-white transition-colors whitespace-nowrap shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>{authBusy ? 'Masuk...' : 'Masuk'}</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Subtle role / auth notice bar */}
      {authNotice && (
        <div className="bg-[#151A23] border-b border-white/8">
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2 flex items-center justify-between gap-3 text-xs text-slate-200">
            <span className="inline-flex items-center gap-2 min-w-0">
              <BookOpen className="w-3.5 h-3.5 text-[#E8B86D] shrink-0" />
              <span className="truncate sm:whitespace-normal">{authNotice}</span>
            </span>
            <button
              type="button"
              onClick={() => setAuthNotice(null)}
              className="text-slate-400 hover:text-white whitespace-nowrap shrink-0"
            >
              Tutup
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1">
        {activeView === 'script' && isOwner && (
          <ScriptStudio
            key={project.id}
            project={project}
            projects={projects}
            selectedSceneId={selectedSceneId}
            onSelectScene={setSelectedSceneId}
            onSelectProject={handleSelectProject}
            onCreateProject={handleCreateProject}
            onDeleteProject={handleDeleteProject}
            onUpdateProject={handleUpdateProject}
            onPlayFromScene={handlePlayLocalFromScene}
            onResetStarter={handleResetStarter}
            onImportProject={handleImportProject}
            onNavigateTab={(tab) => handleNavigate(tab)}
            onOpenPublishModal={() => setShowPublishModal(true)}
          />
        )}

        {activeView === 'play' && (
          <>
            {loadingSharedNovel ? (
              <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-10">
                <div className="aspect-video w-full rounded-xl bg-[#151A23] border border-white/8 flex items-center justify-center">
                  <p className="text-sm text-slate-400">Memuat visual novel...</p>
                </div>
              </div>
            ) : sharedLoadError || !activePlayerProject ? (
              <div className="max-w-lg mx-auto px-4 py-16 text-center space-y-4">
                <h2
                  className="text-xl font-semibold text-white"
                  style={{ fontFamily: 'var(--font-display)' }}
                >
                  Cerita Tidak Tersedia
                </h2>
                <p className="text-sm text-slate-400 leading-relaxed">
                  {sharedLoadError || 'Pilih cerita dari Galeri Narra Story untuk mulai membaca.'}
                </p>
                <button
                  type="button"
                  onClick={() => handleNavigate('gallery')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#DC4C3E] hover:bg-[#C93E31] text-white text-sm font-semibold transition-colors"
                >
                  <span>Jelajahi Galeri</span>
                </button>
              </div>
            ) : (
              <VNPlayer
                key={`${readerNovel?.summary.id ?? project.id}-${playLaunchConfig.runKey}`}
                project={activePlayerProject}
                initialSceneId={playLaunchConfig.sceneId}
                startImmediately={playLaunchConfig.immediate}
                saveSlots={saveSlots}
                onSaveSlot={handleSaveSlot}
                publishedSummary={readerNovel?.summary ?? null}
                currentUser={user}
                isOwner={isOwner}
                onBackToGallery={() => handleNavigate('gallery')}
                onOpenEditor={
                  isOwner
                    ? (sceneId) => {
                        if (!readerNovel && sceneId) setSelectedSceneId(sceneId);
                        handleNavigate('script');
                      }
                    : undefined
                }
              />
            )}
          </>
        )}

        {activeView === 'characters' && isOwner && (
          <CharacterStudio
            key={project.id}
            project={project}
            onUpdateProject={handleUpdateProject}
            onOpenPublishModal={() => setShowPublishModal(true)}
          />
        )}

        {activeView === 'backgrounds' && isOwner && (
          <BackgroundStudio
            key={project.id}
            project={project}
            onUpdateProject={handleUpdateProject}
          />
        )}

        {activeView === 'gallery' && (
          <PublicGallery
            user={user}
            isOwner={isOwner}
            onPlayPublished={(novelId, sceneId) => void openPublishedNovel(novelId, sceneId)}
            onLoadIntoStudio={(novelId) => void handleLoadPublishedIntoStudio(novelId)}
            onOpenPublishModal={() => setShowPublishModal(true)}
          />
        )}
      </main>

      {/* Owner-Only Publish Modal */}
      {showPublishModal && isOwner && (
        <PublishModal
          key={project.id}
          project={project}
          user={user}
          onClose={() => setShowPublishModal(false)}
          onPublished={(novelId, authorName) => {
            handleUpdateProject((prev) => ({
              ...prev,
              author: authorName,
              publishedNovelId: novelId,
            }));
          }}
          onUnpublished={() => {
            handleUpdateProject((prev) => {
              const next = { ...prev };
              delete next.publishedNovelId;
              return next;
            });
          }}
          onOpenPublishedReader={(novelId) => void openPublishedNovel(novelId)}
        />
      )}
    </div>
  );
}
