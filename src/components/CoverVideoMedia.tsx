import { useEffect, useMemo, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import {
  diagnoseVideoFailure,
  getGoogleDriveFallbackUrl,
  getVideoPlaybackCandidates,
  resolvePlayableImageUrl,
} from '../utils/imageUrl';

export type CoverVideoStatus = 'idle' | 'loading' | 'playing' | 'error';

interface CoverVideoMediaProps {
  videoUrl?: string | null;
  posterImageUrl?: string | null;
  alt: string;
  imageClassName?: string;
  videoClassName?: string;
  showMuteToggle?: boolean;
  pauseWhenOffscreen?: boolean;
  onStatusChange?: (status: CoverVideoStatus, errorMessage?: string) => void;
}

/**
 * Renders a novel cover backdrop that seamlessly auto-plays a looping video
 * (from Google Drive or direct HTTPS MP4/WebM) on top of the static cover artwork.
 * Always starts muted with `playsInline` so desktop & mobile browsers guarantee instant autoplay,
 * and falls back cleanly to the static cover image while loading or if the video cannot be fetched.
 */
export function CoverVideoMedia({
  videoUrl,
  posterImageUrl,
  alt,
  imageClassName = 'w-full h-full object-cover',
  videoClassName = 'w-full h-full object-cover',
  showMuteToggle = false,
  pauseWhenOffscreen = false,
  onStatusChange,
}: CoverVideoMediaProps) {
  const trimmedVideoUrl = (videoUrl ?? '').trim();
  const candidates = useMemo(
    () => getVideoPlaybackCandidates(trimmedVideoUrl),
    [trimmedVideoUrl],
  );
  const resolvedPoster = resolvePlayableImageUrl(posterImageUrl);

  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;

  const [candidateIdx, setCandidateIdx] = useState(0);
  const [videoReady, setVideoReady] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [muted, setMuted] = useState(true);

  const activeSrc = candidates[candidateIdx] ?? '';

  // Reset state whenever the configured video URL changes
  useEffect(() => {
    setCandidateIdx(0);
    setVideoReady(false);
    setVideoFailed(false);
    setMuted(true);

    if (!trimmedVideoUrl || candidates.length === 0) {
      onStatusChangeRef.current?.('idle');
    } else {
      onStatusChangeRef.current?.('loading');
    }
  }, [trimmedVideoUrl, candidates.length]);

  // Trigger muted autoplay whenever the active candidate source changes
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl || !activeSrc || videoFailed) return;

    videoEl.muted = true;
    videoEl.defaultMuted = true;
    videoEl.load();
    void videoEl.play().catch(() => {
      // Browser may wait for canplay/viewport visibility; handled gracefully
    });
  }, [activeSrc, videoFailed]);

  // Keep DOM muted property in sync with toggle state
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = muted;
    }
  }, [muted]);

  // Pause offscreen gallery cover videos to preserve battery and GPU bandwidth
  useEffect(() => {
    if (!pauseWhenOffscreen || !activeSrc || videoFailed) return;
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        const videoEl = videoRef.current;
        if (!entry || !videoEl) return;
        if (entry.isIntersecting) {
          void videoEl.play().catch(() => {});
        } else {
          videoEl.pause();
        }
      },
      { threshold: 0.15 },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [pauseWhenOffscreen, activeSrc, videoFailed]);

  const handleVideoError = () => {
    if (!trimmedVideoUrl) return;
    if (candidateIdx + 1 < candidates.length) {
      setCandidateIdx((prev) => prev + 1);
      return;
    }

    setVideoReady(false);
    setVideoFailed(true);
    void diagnoseVideoFailure(trimmedVideoUrl).then((msg) => {
      onStatusChangeRef.current?.('error', msg);
    });
  };

  return (
    <div ref={containerRef} className="relative w-full h-full overflow-hidden bg-[#0A0D12]">
      {/* Underlying cover artwork (instant display while buffering & seamless fallback) */}
      {resolvedPoster ? (
        <img
          src={resolvedPoster}
          alt={alt}
          referrerPolicy="no-referrer"
          onError={(e) => {
            const fallback = getGoogleDriveFallbackUrl(e.currentTarget.src);
            if (fallback && e.currentTarget.src !== fallback) {
              e.currentTarget.src = fallback;
            }
          }}
          className={imageClassName}
        />
      ) : (
        <div className="w-full h-full bg-gradient-to-br from-[#1C2434] via-[#121722] to-[#0A0D12]" />
      )}

      {/* Auto-playing looping video layer */}
      {activeSrc && !videoFailed && (
        <video
          ref={videoRef}
          key={activeSrc}
          src={activeSrc}
          poster={resolvedPoster || undefined}
          autoPlay
          muted={muted}
          loop
          playsInline
          preload="auto"
          onPlaying={() => {
            setVideoReady(true);
            onStatusChangeRef.current?.('playing');
          }}
          onCanPlay={() => {
            const el = videoRef.current;
            if (el && el.paused && !pauseWhenOffscreen) {
              void el.play().catch(() => {});
            }
          }}
          onError={handleVideoError}
          className={`absolute inset-0 ${videoClassName} transition-opacity duration-500 ${
            videoReady ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}

      {/* Optional subtle mute/unmute toggle for cover videos with audio */}
      {showMuteToggle && activeSrc && videoReady && !videoFailed && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setMuted((prev) => !prev);
          }}
          aria-pressed={!muted}
          aria-label={muted ? 'Aktifkan suara video sampul' : 'Bisukan video sampul'}
          title={muted ? 'Aktifkan suara video sampul' : 'Bisukan video sampul'}
          className="absolute top-3 right-3 z-20 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#0E1117]/80 hover:bg-[#0E1117] border border-white/15 text-[11px] font-medium text-slate-200 hover:text-white backdrop-blur-sm transition-colors"
        >
          {muted ? (
            <>
              <VolumeX className="w-3.5 h-3.5 text-slate-300" />
              <span>Suara Video</span>
            </>
          ) : (
            <>
              <Volume2 className="w-3.5 h-3.5 text-[#E8B86D]" />
              <span>Bisukan</span>
            </>
          )}
        </button>
      )}
    </div>
  );
}
