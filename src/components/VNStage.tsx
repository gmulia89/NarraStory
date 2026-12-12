import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { ChevronDown, ImageOff, Lock, Play, Sparkles, Volume2, X } from 'lucide-react';
import {
  isBuiltinExpression,
  resolveCharacterImage,
  resolveLineSfxVolume,
  resolveLineVoiceAdvanceMode,
  resolveLineVoiceVolume,
  type BackgroundFilter,
  type BuiltinCharacterExpression,
  type CharacterPosition,
  type StageEffect,
  type VNBackground,
  type VNCharacter,
  type VNChoice,
  type VNDialogueLine,
  type VNScene,
  type VNStageCharacter,
  type VoiceAdvanceMode,
} from '../types/vn';
import { getCutoutSpriteUrl } from '../utils/spriteCutout';
import { vnSound } from '../utils/soundFx';
import { getGoogleDriveFallbackUrl, resolvePlayableImageUrl } from '../utils/imageUrl';
import {
  extractYouTubeVideoId,
  getYouTubeEmbedUrl,
  getYouTubeThumbnailUrl,
} from '../utils/youtube';

export type TextSpeed = 'slow' | 'normal' | 'fast' | 'instant';

export interface VNStageHandle {
  triggerNext: () => void;
}

const SPEED_MS: Record<TextSpeed, number> = {
  slow: 36,
  normal: 22,
  fast: 10,
  instant: 0,
};

const BG_FILTER_CLASSES: Record<BackgroundFilter, string> = {
  none: '',
  warm: 'sepia-[0.22] saturate-[1.2] brightness-[0.98]',
  night: 'brightness-[0.68] contrast-[1.12] saturate-[0.82] hue-rotate-[-12deg]',
  rain: 'brightness-[0.82] contrast-[1.06] saturate-[0.85]',
  sepia: 'sepia-[0.6] contrast-[0.96] brightness-[0.92]',
};

const EXPRESSION_META: Record<
  BuiltinCharacterExpression,
  { label: string; transformClass: string; filterClass: string }
> = {
  normal: { label: 'Normal', transformClass: 'translate-y-0', filterClass: '' },
  senang: { label: 'Senang', transformClass: '-translate-y-1.5', filterClass: 'brightness-[1.04]' },
  terkejut: { label: 'Terkejut', transformClass: '-translate-y-2.5 scale-[1.03]', filterClass: '' },
  serius: { label: 'Serius', transformClass: 'translate-y-0.5', filterClass: 'contrast-[1.06]' },
  sedih: { label: 'Sedih', transformClass: 'translate-y-2', filterClass: 'saturate-[0.78] brightness-[0.92]' },
  marah: { label: 'Marah', transformClass: '-translate-y-1 scale-[1.02]', filterClass: 'contrast-[1.08] saturate-[1.08]' },
  malu: { label: 'Malu', transformClass: 'translate-y-1', filterClass: 'brightness-[1.03] saturate-[1.06]' },
};

const BOKEH_ORBS = [
  { left: '6%', top: '12%', size: 96, color: 'rgba(255, 212, 130, 0.45)', delay: '0s', dur: '8.2s' },
  { left: '18%', top: '58%', size: 62, color: 'rgba(255, 236, 190, 0.38)', delay: '-2.1s', dur: '7.1s' },
  { left: '28%', top: '18%', size: 124, color: 'rgba(232, 184, 109, 0.3)', delay: '-4.4s', dur: '9.4s' },
  { left: '42%', top: '42%', size: 48, color: 'rgba(255, 245, 220, 0.46)', delay: '-1.3s', dur: '6.5s' },
  { left: '54%', top: '10%', size: 84, color: 'rgba(255, 196, 150, 0.36)', delay: '-3.5s', dur: '8.6s' },
  { left: '66%', top: '52%', size: 110, color: 'rgba(232, 184, 109, 0.28)', delay: '-5.2s', dur: '9.0s' },
  { left: '76%', top: '20%', size: 54, color: 'rgba(255, 240, 200, 0.48)', delay: '-0.8s', dur: '6.8s' },
  { left: '86%', top: '40%', size: 92, color: 'rgba(255, 204, 145, 0.34)', delay: '-3.0s', dur: '7.8s' },
  { left: '12%', top: '34%', size: 42, color: 'rgba(186, 224, 255, 0.32)', delay: '-6.0s', dur: '7.4s' },
  { left: '60%', top: '30%', size: 38, color: 'rgba(255, 228, 170, 0.5)', delay: '-2.6s', dur: '6.2s' },
  { left: '90%', top: '12%', size: 70, color: 'rgba(255, 190, 170, 0.3)', delay: '-4.8s', dur: '8.4s' },
];

const SPARKLE_MOTES = [
  { left: '10%', top: '24%', size: 5, delay: '0s', dur: '3.6s' },
  { left: '17%', top: '62%', size: 4, delay: '-1.4s', dur: '4.4s' },
  { left: '25%', top: '36%', size: 6, delay: '-2.6s', dur: '3.8s' },
  { left: '34%', top: '18%', size: 4, delay: '-0.7s', dur: '4.8s' },
  { left: '43%', top: '54%', size: 5, delay: '-3.1s', dur: '4.1s' },
  { left: '51%', top: '26%', size: 7, delay: '-1.9s', dur: '3.5s' },
  { left: '59%', top: '66%', size: 4, delay: '-0.4s', dur: '4.6s' },
  { left: '67%', top: '22%', size: 6, delay: '-2.9s', dur: '3.9s' },
  { left: '74%', top: '48%', size: 5, delay: '-1.1s', dur: '4.3s' },
  { left: '82%', top: '28%', size: 4, delay: '-3.4s', dur: '3.7s' },
  { left: '89%', top: '58%', size: 6, delay: '-2.2s', dur: '4.5s' },
  { left: '38%', top: '70%', size: 4, delay: '-1.7s', dur: '4.0s' },
];

const FALLING_PETALS = [
  { left: '14%', delay: '0s', dur: '7.8s', size: 12 },
  { left: '26%', delay: '-2.4s', dur: '8.9s', size: 10 },
  { left: '38%', delay: '-5.1s', dur: '7.4s', size: 13 },
  { left: '52%', delay: '-1.2s', dur: '9.2s', size: 11 },
  { left: '64%', delay: '-3.8s', dur: '8.1s', size: 12 },
  { left: '76%', delay: '-6.2s', dur: '7.6s', size: 10 },
  { left: '88%', delay: '-0.7s', dur: '8.6s', size: 13 },
  { left: '95%', delay: '-4.5s', dur: '9.5s', size: 11 },
];

function StageEffectOverlay({ effect, lineKey }: { effect: StageEffect; lineKey: string }) {
  if (effect === 'none' || effect === 'shake' || effect === 'dim') return null;

  if (effect === 'bokeh') {
    return (
      <div className="pointer-events-none absolute inset-0 z-[15] overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-tr from-amber-500/8 via-transparent to-rose-400/8 mix-blend-screen" />
        {BOKEH_ORBS.map((orb, idx) => (
          <span
            key={idx}
            className="absolute rounded-full mix-blend-screen animate-vn-bokeh"
            style={{
              left: orb.left,
              top: orb.top,
              width: `${orb.size}px`,
              height: `${orb.size}px`,
              background: `radial-gradient(circle, ${orb.color} 0%, rgba(255, 224, 160, 0.14) 55%, transparent 74%)`,
              filter: 'blur(3px)',
              animationDelay: orb.delay,
              animationDuration: orb.dur,
            }}
          />
        ))}
      </div>
    );
  }

  if (effect === 'sparkles') {
    return (
      <div className="pointer-events-none absolute inset-0 z-[15] overflow-hidden">
        {SPARKLE_MOTES.map((mote, idx) => (
          <span
            key={idx}
            className="absolute rounded-full animate-vn-sparkle"
            style={{
              left: mote.left,
              top: mote.top,
              width: `${mote.size}px`,
              height: `${mote.size}px`,
              backgroundColor: '#FFF4D2',
              boxShadow: '0 0 12px 3px rgba(255, 224, 150, 0.75)',
              animationDelay: mote.delay,
              animationDuration: mote.dur,
            }}
          />
        ))}
      </div>
    );
  }

  if (effect === 'petals') {
    return (
      <div className="pointer-events-none absolute inset-0 z-[15] overflow-hidden">
        {FALLING_PETALS.map((petal, idx) => (
          <span
            key={idx}
            className="absolute -top-6 animate-vn-petal"
            style={{
              left: petal.left,
              width: `${petal.size}px`,
              height: `${Math.round(petal.size * 0.65)}px`,
              borderRadius: '75% 15% 75% 15%',
              background:
                'linear-gradient(135deg, rgba(255, 206, 218, 0.9), rgba(244, 148, 174, 0.75))',
              boxShadow: '0 2px 8px rgba(244, 148, 174, 0.35)',
              animationDelay: petal.delay,
              animationDuration: petal.dur,
            }}
          />
        ))}
      </div>
    );
  }

  if (effect === 'rain') {
    return (
      <div className="pointer-events-none absolute inset-0 z-[15] overflow-hidden">
        <div className="absolute inset-0 bg-slate-900/20" />
        <div
          className="absolute inset-0 opacity-35 animate-vn-rain"
          style={{
            backgroundImage:
              'repeating-linear-gradient(106deg, transparent, transparent 22px, rgba(196, 220, 255, 0.35) 22px, rgba(196, 220, 255, 0.35) 23.5px)',
            backgroundSize: '160px 160px',
          }}
        />
      </div>
    );
  }

  if (effect === 'vignette') {
    return (
      <div
        className="pointer-events-none absolute inset-0 z-[15]"
        style={{
          background:
            'radial-gradient(ellipse at center, transparent 38%, rgba(4, 6, 10, 0.78) 100%)',
        }}
      />
    );
  }

  if (effect === 'flash') {
    return (
      <div
        key={`flash-${lineKey}`}
        className="pointer-events-none absolute inset-0 z-[25] bg-gradient-to-b from-white via-[#FFF7E6] to-white animate-vn-flash"
      />
    );
  }

  if (effect === 'heartbeat') {
    return (
      <div
        className="pointer-events-none absolute inset-0 z-[15] animate-vn-heartbeat"
        style={{
          background:
            'radial-gradient(ellipse at center, transparent 42%, rgba(168, 24, 42, 0.52) 100%)',
        }}
      />
    );
  }

  return null;
}

function StageFeaturedMedia({
  url,
  position = 'center',
  compact,
}: {
  url: string;
  position?: CharacterPosition;
  compact?: boolean;
}) {
  const youtubeId = extractYouTubeVideoId(url);
  const normalizedUrl = youtubeId ? '' : resolvePlayableImageUrl(url);
  const [resolvedUrl, setResolvedUrl] = useState<string>(normalizedUrl);
  const [failed, setFailed] = useState(false);
  const [playingYoutube, setPlayingYoutube] = useState(false);

  useEffect(() => {
    setFailed(false);
    setResolvedUrl(normalizedUrl);
  }, [normalizedUrl]);

  useEffect(() => {
    setPlayingYoutube(false);
  }, [youtubeId]);

  const positionClass =
    position === 'left'
      ? 'left-[4%] md:left-[6%] justify-start'
      : position === 'right'
        ? 'right-[4%] md:right-[6%] justify-end'
        : 'left-1/2 -translate-x-1/2 justify-center';

  if (youtubeId) {
    const thumbUrl = getYouTubeThumbnailUrl(youtubeId);
    const embedUrl = getYouTubeEmbedUrl(youtubeId, { autoplay: true });
    const videoBoxSizeClass = compact
      ? 'top-[6%] w-[78%] md:w-[52%] max-w-[420px]'
      : 'top-[7%] md:top-[6%] w-[84%] sm:w-[70%] md:w-[54%] max-w-[660px]';

    return (
      <div
        key={`yt-${youtubeId}-${position}`}
        onClick={(e) => e.stopPropagation()}
        className={`pointer-events-auto absolute z-[22] flex items-center animate-vn-photo ${positionClass} ${videoBoxSizeClass}`}
      >
        <div className="relative w-full aspect-video rounded-xl overflow-hidden border border-white/25 bg-[#0A0D12]/90 shadow-[0_22px_54px_rgba(0,0,0,0.8)]">
          {playingYoutube ? (
            <>
              <iframe
                src={embedUrl}
                title="Video sisipan YouTube"
                className="w-full h-full border-0"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
              />
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setPlayingYoutube(false);
                }}
                className="absolute top-2 right-2 z-10 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-black/75 hover:bg-black/90 text-[11px] font-medium text-white border border-white/15 backdrop-blur-xs transition-colors"
                title="Tutup video"
                aria-label="Tutup video YouTube"
              >
                <X className="w-3.5 h-3.5" />
                <span>Tutup</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setPlayingYoutube(true);
              }}
              className="group relative w-full h-full block text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC4C3E]"
              aria-label="Putar video YouTube di panggung"
            >
              <img
                src={thumbUrl}
                alt="Pratinjau video YouTube"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/25 to-black/20 group-hover:via-black/15 transition-colors" />
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-3">
                <span className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-[#DC4C3E]/95 group-hover:bg-[#E05648] group-hover:scale-105 transition-all flex items-center justify-center text-white shadow-[0_10px_28px_rgba(220,76,62,0.5)]">
                  <Play className="w-5 h-5 sm:w-6 sm:h-6 fill-current ml-0.5" />
                </span>
                <span className="px-2.5 py-1 rounded-md bg-black/70 border border-white/15 text-[11px] sm:text-xs font-semibold text-white backdrop-blur-xs">
                  Putar Video YouTube
                </span>
              </div>
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!resolvedUrl || failed) return null;

  const boxSizeClass = compact
    ? 'top-[6%] h-[74%] md:h-[58%] max-w-[74%] md:max-w-[54%]'
    : 'top-[6%] sm:top-[7%] h-[82%] md:h-[60%] max-w-[82%] sm:max-w-[70%] md:max-w-[56%]';

  return (
    <div
      key={`${resolvedUrl}-${position}`}
      className={`pointer-events-none absolute z-[18] flex items-center animate-vn-photo ${positionClass} ${boxSizeClass}`}
    >
      <div className="relative h-full max-w-full rounded-xl overflow-hidden border border-white/25 bg-[#0A0D12]/65 backdrop-blur-xs p-1.5 shadow-[0_22px_54px_rgba(0,0,0,0.75)] flex items-center justify-center">
        <img
          src={resolvedUrl}
          alt="Foto sisipan panggung"
          referrerPolicy="no-referrer"
          onError={() => {
            const fallback = getGoogleDriveFallbackUrl(resolvedUrl);
            if (fallback && resolvedUrl !== fallback) {
              setResolvedUrl(fallback);
            } else {
              setFailed(true);
            }
          }}
          className="max-h-full max-w-full w-auto h-full object-contain rounded-lg"
        />
      </div>
    </div>
  );
}

interface StageSpriteProps {
  stageChar: VNStageCharacter;
  character: VNCharacter;
  isSpeaking: boolean;
  anySpeakerActive: boolean;
  compact?: boolean;
}

function StageSprite({
  stageChar,
  character,
  isSpeaking,
  anySpeakerActive,
  compact,
}: StageSpriteProps) {
  const { url: rawSourceImageUrl, isCustomExpression } = resolveCharacterImage(
    character,
    stageChar.expression,
  );
  const sourceImageUrl = resolvePlayableImageUrl(rawSourceImageUrl);
  const [resolvedUrl, setResolvedUrl] = useState<string>(sourceImageUrl);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    if (character.spriteMode === 'cutout' && sourceImageUrl) {
      getCutoutSpriteUrl(sourceImageUrl).then((url) => {
        if (active) setResolvedUrl(url);
      });
    } else {
      setResolvedUrl(sourceImageUrl);
    }
    return () => {
      active = false;
    };
  }, [sourceImageUrl, character.spriteMode]);

  const positionClass =
    stageChar.position === 'left'
      ? 'left-[4%] sm:left-[8%] md:left-[10%]'
      : stageChar.position === 'right'
        ? 'right-[4%] sm:right-[8%] md:right-[10%]'
        : 'left-1/2 -translate-x-1/2';

  const expr = isBuiltinExpression(stageChar.expression)
    ? EXPRESSION_META[stageChar.expression]
    : EXPRESSION_META.normal;
  const activeFilterClass = isCustomExpression ? '' : expr.filterClass;
  const dimmed = anySpeakerActive && !isSpeaking;

  const isFramed = character.spriteMode === 'framed';

  // On mobile (< md), dialogue is docked below the image so sprites stand cleanly at bottom-0.
  // On desktop (md+), dialogue overlays the bottom of the 16:9 frame so sprites elevate at bottom-[19%].
  const sizeClass = compact
    ? 'w-[38%] max-w-[160px] md:w-[27%] md:max-w-[220px]'
    : 'w-[42%] max-w-[190px] sm:w-[36%] sm:max-w-[230px] md:w-[29%] md:max-w-[340px]';

  return (
    <div
      className={`pointer-events-none absolute bottom-0 md:bottom-[19%] transition-all duration-300 ease-out animate-vn-sprite ${positionClass} ${sizeClass} ${
        isSpeaking ? 'z-20' : 'z-10'
      }`}
    >
      <div
        className={`relative transition-all duration-300 ease-out ${expr.transformClass} ${
          dimmed ? 'brightness-[0.65] saturate-[0.82] scale-[0.95]' : 'brightness-100 scale-100'
        } ${isSpeaking ? 'scale-[1.03]' : ''}`}
      >
        {failed || !resolvedUrl ? (
          <div className="aspect-[3/4] w-full rounded-xl border border-white/15 bg-[#161B24]/90 flex flex-col items-center justify-center gap-2 text-center p-4 shadow-2xl">
            <span
              className="w-12 h-12 rounded-full flex items-center justify-center text-lg font-semibold text-[#0E1117]"
              style={{ backgroundColor: character.color }}
            >
              {character.name.slice(0, 1).toUpperCase()}
            </span>
            <span className="text-xs font-medium text-white/90">{character.name}</span>
          </div>
        ) : isFramed ? (
          <div
            className={`relative overflow-hidden rounded-xl border transition-all duration-300 shadow-2xl mb-2 md:mb-0 ${
              isSpeaking
                ? 'border-white/40 ring-2 ring-white/20'
                : 'border-white/10'
            }`}
          >
            <img
              src={resolvedUrl}
              alt={`${character.name} (${expr.label})`}
              referrerPolicy="no-referrer"
              onError={() => {
                const fallback = getGoogleDriveFallbackUrl(resolvedUrl);
                if (fallback && resolvedUrl !== fallback) {
                  setResolvedUrl(fallback);
                } else {
                  setFailed(true);
                }
              }}
              className={`w-full aspect-[3/4] object-cover object-top ${activeFilterClass} ${
                stageChar.flipX ? '-scale-x-100' : ''
              }`}
            />
            <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-[#0E1117]/90 to-transparent" />
          </div>
        ) : (
          <img
            src={resolvedUrl}
            alt={`${character.name} (${expr.label})`}
            referrerPolicy="no-referrer"
            onError={() => {
              const fallback = getGoogleDriveFallbackUrl(resolvedUrl);
              if (fallback && resolvedUrl !== fallback) {
                setResolvedUrl(fallback);
              } else {
                setFailed(true);
              }
            }}
            className={`w-full h-auto object-contain select-none drop-shadow-[0_14px_24px_rgba(0,0,0,0.65)] ${activeFilterClass} ${
              stageChar.flipX ? '-scale-x-100' : ''
            }`}
            style={{
              WebkitMaskImage: 'linear-gradient(to bottom, black 86%, transparent 100%)',
              maskImage: 'linear-gradient(to bottom, black 86%, transparent 100%)',
            }}
          />
        )}
      </div>
    </div>
  );
}

interface VNStageProps {
  scene: VNScene;
  line: VNDialogueLine | null;
  lineIndex: number;
  totalLines: number;
  characters: VNCharacter[];
  backgrounds: VNBackground[];
  showChoices: boolean;
  hideUi?: boolean;
  textSpeed?: TextSpeed;
  autoPlay?: boolean;
  soundEnabled?: boolean;
  defaultSfxVolume?: number;
  defaultVoiceVolume?: number;
  defaultVoiceAdvanceMode?: VoiceAdvanceMode;
  compact?: boolean;
  canGoNext: boolean;
  nextButtonLabel?: string;
  onAdvance: () => void;
  onSelectChoice: (choice: VNChoice) => void;
  onTypingStateChange?: (isTyping: boolean) => void;
}

export const VNStage = forwardRef<VNStageHandle, VNStageProps>(function VNStage(
  {
    scene,
    line,
    lineIndex,
    totalLines,
    characters,
    backgrounds,
    showChoices,
    hideUi = false,
    textSpeed = 'normal',
    autoPlay = false,
    soundEnabled = true,
    defaultSfxVolume,
    defaultVoiceVolume,
    defaultVoiceAdvanceMode,
    compact = false,
    canGoNext,
    nextButtonLabel = 'Lanjut',
    onAdvance,
    onSelectChoice,
    onTypingStateChange,
  },
  ref,
) {
  const [revealedCount, setRevealedCount] = useState(0);
  const [bgFailed, setBgFailed] = useState(false);
  const [voicePlaying, setVoicePlaying] = useState(false);
  const [voiceDurationSec, setVoiceDurationSec] = useState<number | null>(null);
  const textScrollRef = useRef<HTMLDivElement>(null);
  const touchMovedRef = useRef(false);

  const fullText = line?.text ?? '';
  const isTyping = revealedCount < fullText.length;
  const hasLineVoice = Boolean(line?.voiceUrl?.trim());
  const syncWithVoice = hasLineVoice && !compact && soundEnabled;
  const effectiveVoiceMode = resolveLineVoiceAdvanceMode({ defaultVoiceAdvanceMode }, line);
  const isVoiceLocked = Boolean(
    !compact && soundEnabled && hasLineVoice && effectiveVoiceMode === 'lock' && voicePlaying,
  );

  const background = useMemo(
    () => backgrounds.find((b) => b.id === scene.backgroundId) ?? backgrounds[0] ?? null,
    [backgrounds, scene.backgroundId],
  );

  const speaker = useMemo(() => {
    if (!line?.speakerId) return null;
    return characters.find((c) => c.id === line.speakerId) ?? null;
  }, [characters, line?.speakerId]);

  const speakerName = line?.speakerAlias?.trim() || speaker?.name || null;

  const customLineBgUrl = line?.customBackgroundUrl?.trim() ?? '';
  const normalizedBgUrl = resolvePlayableImageUrl(customLineBgUrl || background?.imageUrl);
  const [activeBgUrl, setActiveBgUrl] = useState<string>(normalizedBgUrl);

  useEffect(() => {
    setBgFailed(false);
    setActiveBgUrl(normalizedBgUrl);
  }, [normalizedBgUrl]);

  // Reset typewriter and scroll position whenever line ID or text changes
  useEffect(() => {
    if (textScrollRef.current) {
      textScrollRef.current.scrollTop = 0;
    }
    if (fullText.length === 0) {
      setRevealedCount(0);
      return;
    }
    if (textSpeed === 'instant' && !syncWithVoice) {
      setRevealedCount(fullText.length);
      return;
    }
    setRevealedCount(0);
  }, [line?.id, fullText, textSpeed, syncWithVoice]);

  useEffect(() => {
    onTypingStateChange?.(isTyping);
  }, [isTyping, onTypingStateChange]);

  // Play optional opening dialogue sound effect (custom audio takes priority over built-in preset)
  useEffect(() => {
    if (compact || !soundEnabled) return;
    const effectiveSfxVolume = resolveLineSfxVolume({ defaultSfxVolume }, line);
    const customUrl = line?.customSfxUrl?.trim();
    if (customUrl) {
      void vnSound.playCustomSfx(customUrl, false, effectiveSfxVolume);
      return;
    }
    const sfx = line?.soundEffect;
    if (sfx && sfx !== 'none') {
      vnSound.playDialogueSfx(sfx, false, effectiveSfxVolume);
    } else {
      vnSound.stopDialogueSfx();
    }
  }, [line?.id, line?.soundEffect, line?.customSfxUrl, line?.sfxVolume, defaultSfxVolume, soundEnabled, compact]);

  // Play optional dialogue Voice Over MP3 and synchronize duration
  useEffect(() => {
    let cancelled = false;
    setVoiceDurationSec(null);
    if (compact || !soundEnabled) {
      vnSound.stopVoiceOver();
      setVoicePlaying(false);
      return () => {
        cancelled = true;
      };
    }
    const rawVoiceUrl = line?.voiceUrl?.trim();
    if (!rawVoiceUrl) {
      vnSound.stopVoiceOver();
      setVoicePlaying(false);
      return () => {
        cancelled = true;
      };
    }
    const effectiveVoiceVol = resolveLineVoiceVolume({ defaultVoiceVolume }, line);
    const lineTextLength = fullText.length;
    void vnSound.playVoiceOver(rawVoiceUrl, {
      forcePlay: false,
      volumePercent: effectiveVoiceVol,
      onDuration: (dur) => {
        if (!cancelled) {
          setVoiceDurationSec(dur);
        }
      },
      onStateChange: (playing) => {
        if (!cancelled) {
          setVoicePlaying(playing);
        }
      },
      onNaturalEnd: () => {
        if (!cancelled) {
          setRevealedCount((prev) => Math.max(prev, lineTextLength));
        }
      },
    });

    return () => {
      cancelled = true;
      vnSound.stopVoiceOver();
    };
  }, [line?.id, line?.voiceUrl, soundEnabled, compact]);

  // Live update active Voice Over volume if adjusted
  useEffect(() => {
    if (compact || !soundEnabled) return;
    const effectiveVoiceVol = resolveLineVoiceVolume({ defaultVoiceVolume }, line);
    vnSound.setActiveVoiceVolume(effectiveVoiceVol);
  }, [line?.voiceVolume, defaultVoiceVolume, soundEnabled, compact]);

  // Ensure any lingering ambient SFX or Voice Over stops cleanly when leaving stage
  useEffect(() => {
    return () => {
      vnSound.stopDialogueSfx();
      vnSound.stopVoiceOver();
    };
  }, []);

  // Typewriter loop (auto-syncs to Voice Over duration when present)
  useEffect(() => {
    if (revealedCount >= fullText.length) return;
    if (textSpeed === 'instant' && !syncWithVoice) {
      setRevealedCount(fullText.length);
      return;
    }
    const ms =
      syncWithVoice && voiceDurationSec && voiceDurationSec > 0.3 && fullText.length > 0
        ? Math.max(
            12,
            Math.min(110, Math.round((voiceDurationSec * 920) / Math.max(1, fullText.length))),
          )
        : SPEED_MS[textSpeed] || SPEED_MS.normal;
    const timer = window.setTimeout(() => {
      setRevealedCount((prev) => {
        const next = Math.min(fullText.length, prev + 1);
        if (soundEnabled && !voicePlaying && next % 4 === 0 && fullText[next - 1] !== ' ') {
          vnSound.playTick();
        }
        return next;
      });
    }, ms);
    return () => window.clearTimeout(timer);
  }, [
    revealedCount,
    fullText,
    textSpeed,
    soundEnabled,
    syncWithVoice,
    voiceDurationSec,
    voicePlaying,
  ]);

  // Auto-play advance timer after typing and voice finish
  useEffect(() => {
    if (!autoPlay || isTyping || voicePlaying || showChoices || !canGoNext || hideUi) return;
    const readDelay = Math.max(1500, Math.min(4200, fullText.length * 32));
    const timer = window.setTimeout(() => {
      onAdvance();
    }, readDelay);
    return () => window.clearTimeout(timer);
  }, [autoPlay, isTyping, voicePlaying, showChoices, canGoNext, hideUi, fullText.length, onAdvance]);

  const handleStageInteract = () => {
    if (hideUi || showChoices || isVoiceLocked) return;
    if (isTyping) {
      if (effectiveVoiceMode === 'cut' && voicePlaying) {
        vnSound.stopVoiceOver();
        setVoicePlaying(false);
      }
      setRevealedCount(fullText.length);
      return;
    }
    if (canGoNext) {
      if (voicePlaying) {
        vnSound.stopVoiceOver();
        setVoicePlaying(false);
      }
      if (soundEnabled) vnSound.playNext();
      onAdvance();
    }
  };

  useImperativeHandle(ref, () => ({
    triggerNext: handleStageInteract,
  }));

  const activeFilter =
    scene.backgroundFilter !== 'none'
      ? scene.backgroundFilter
      : background?.defaultFilter ?? 'none';

  const stageShake = line?.effect === 'shake';
  const stageDim = line?.effect === 'dim';
  const displayedText = fullText.slice(0, revealedCount);

  return (
    <div
      className={`relative w-full bg-[#0A0D12] select-none flex flex-col md:block md:aspect-video md:overflow-hidden ${
        stageShake ? 'animate-vn-shake' : ''
      }`}
      onClick={handleStageInteract}
      role="region"
      aria-label={`Panggung visual novel: ${scene.title}`}
    >
      {/* VISUAL ARTWORK & CHARACTER CANVAS
          Mobile (< md): dedicated unobstructed aspect-[4/3] canvas on top; text NEVER covers the artwork.
          Desktop (md+): fills the entire 16:9 stage behind the floating bottom dialogue box. */}
      <div className="relative w-full aspect-[4/3] sm:aspect-[16/10] md:aspect-auto md:absolute md:inset-0 overflow-hidden bg-[#0A0D12]">
        {/* Background Layer */}
        <div
          key={`${scene.id}-${customLineBgUrl || background?.id || 'nobg'}`}
          className="absolute inset-0 animate-vn-fade"
        >
          {activeBgUrl && !bgFailed ? (
            <img
              src={activeBgUrl}
              alt={customLineBgUrl ? 'Latar khusus dialog' : background?.name ?? 'Latar'}
              referrerPolicy="no-referrer"
              onError={() => {
                const fallback = getGoogleDriveFallbackUrl(activeBgUrl);
                if (fallback && activeBgUrl !== fallback) {
                  setActiveBgUrl(fallback);
                } else {
                  setBgFailed(true);
                }
              }}
              className={`w-full h-full object-cover transition-all duration-500 ${
                BG_FILTER_CLASSES[activeFilter]
              }`}
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#1A2130] via-[#121620] to-[#0B0E14] flex flex-col items-center justify-center gap-2 text-slate-400">
              <ImageOff className="w-7 h-7 opacity-60" />
              <span className="text-sm">{background?.name ?? 'Latar belum dipilih'}</span>
            </div>
          )}

          {/* Rain atmosphere overlay */}
          {activeFilter === 'rain' && (
            <div
              className="pointer-events-none absolute inset-0 opacity-25"
              style={{
                backgroundImage:
                  'repeating-linear-gradient(108deg, transparent, transparent 18px, rgba(190,215,255,0.28) 18px, rgba(190,215,255,0.28) 19px)',
              }}
            />
          )}

          {/* Warm sunlight subtle tint */}
          {activeFilter === 'warm' && (
            <div className="pointer-events-none absolute inset-0 bg-amber-500/10 mix-blend-soft-light" />
          )}

          {/* Night subtle cool tint */}
          {activeFilter === 'night' && (
            <div className="pointer-events-none absolute inset-0 bg-indigo-950/30" />
          )}

          {/* Line dim effect */}
          {stageDim && (
            <div className="pointer-events-none absolute inset-0 bg-black/45 transition-opacity" />
          )}

          {/* Measured scrim: light bottom edge fade on mobile, cinematic contrast scrim on desktop */}
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[20%] md:h-[55%] bg-gradient-to-t from-[#0D1017]/90 via-[#0D1017]/20 to-transparent md:from-black/85 md:via-black/35 md:to-transparent" />
        </div>

        {/* Character Sprites Layer */}
        {line &&
          line.stageCharacters.map((sc) => {
            const charObj = characters.find((c) => c.id === sc.characterId);
            if (!charObj) return null;
            return (
              <StageSprite
                key={`${sc.characterId}-${sc.position}`}
                stageChar={sc}
                character={charObj}
                isSpeaking={line.speakerId === sc.characterId}
                anySpeakerActive={Boolean(line.speakerId)}
                compact={compact}
              />
            );
          })}

        {/* Large Featured Photo or Interactive YouTube Video Insert */}
        {line?.featuredImageUrl?.trim() && (
          <StageFeaturedMedia
            url={line.featuredImageUrl}
            position={line.featuredImagePosition ?? 'center'}
            compact={compact}
          />
        )}

        {/* Cinematic Stage Effects Overlay (Bokeh, Sparkles, Petals, Rain, Vignette, Flash, Heartbeat) */}
        {line && (
          <StageEffectOverlay effect={line.effect ?? 'none'} lineKey={line.id} />
        )}

        {/* Empty Scene Prompt */}
        {!hideUi && !line && (
          <div className="absolute inset-0 z-20 flex items-center justify-center p-6">
            <div className="bg-[#0E1117]/90 border border-white/10 rounded-lg px-6 py-4 text-center max-w-sm">
              <Sparkles className="w-5 h-5 text-[#E8B86D] mx-auto mb-2" />
              <p className="text-sm text-slate-200 font-medium">Adegan ini belum memiliki dialog.</p>
              <p className="text-xs text-slate-400 mt-1">
                Tambahkan baris dialog di panel editor untuk mulai menyusun cerita.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* BRANCHING CHOICES LAYER
          Mobile (< md): docked cleanly below the artwork in the natural thumb zone so images remain visible!
          Desktop (md+): centered cinematic glass overlay over the 16:9 stage. */}
      {showChoices && scene.choices.length > 0 && !hideUi && (
        <div
          className="relative z-30 bg-[#0D1017] border-t border-white/10 p-4 sm:p-5 md:border-t-0 md:absolute md:inset-0 md:bg-[#080A0F]/65 md:backdrop-blur-[3px] md:flex md:flex-col md:items-center md:justify-center md:p-8 animate-vn-fade"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="w-full max-w-xl mx-auto space-y-2.5">
            <p className="text-left md:text-center text-xs font-medium tracking-wide text-[#E8B86D] md:text-slate-300 mb-2.5">
              Tentukan langkah berikutnya
            </p>
            {scene.choices.map((choice, idx) => (
              <button
                key={choice.id}
                type="button"
                onClick={() => {
                  if (soundEnabled) vnSound.playChoice();
                  onSelectChoice(choice);
                }}
                className="group w-full min-h-[48px] text-left px-4 sm:px-5 py-3.5 rounded-lg bg-[#151B26] md:bg-[#141923]/95 hover:bg-[#1E2534] border border-white/15 hover:border-[#DC4C3E]/80 text-[#F3F4F6] transition-all duration-150 flex items-center gap-3.5 shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC4C3E]"
              >
                <span className="font-mono tabular-nums text-xs text-[#E8B86D] group-hover:text-white shrink-0 w-5 text-center">
                  {idx + 1}
                </span>
                <span className="text-sm sm:text-[15px] font-medium leading-snug">
                  {choice.label}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* DIALOGUE BOX LAYER
          Mobile (< md): docked cleanly below the artwork (relative flow, zero image overlap, smooth scroll for long text).
          Desktop (md+): classic floating bottom dialogue panel over the 16:9 stage. */}
      {!hideUi && line && !(showChoices && scene.choices.length > 0) && (
        <div
          className={`relative z-20 bg-[#0D1017] border-t border-white/10 p-4 md:border-t-0 md:bg-transparent md:absolute md:inset-x-0 md:bottom-0 ${
            compact ? 'md:p-4' : 'md:px-10 md:pb-6 md:pt-0'
          }`}
        >
          <div className="max-w-4xl mx-auto">
            {/* Speaker Nameplate & Voice Status Badge */}
            {(speakerName || (voicePlaying && !compact)) && (
              <div className="mb-2 md:mb-1.5 flex items-center gap-2 flex-wrap">
                {speakerName && (
                  <div className="inline-flex items-center md:px-3.5 md:py-1 md:rounded-t-md md:rounded-b-sm md:bg-[#0E1117]/95 md:border md:border-white/12 md:shadow-lg">
                    <span
                      className="text-sm font-semibold tracking-wide"
                      style={{ color: speaker?.color ?? '#E8B86D' }}
                    >
                      {speakerName}
                    </span>
                  </div>
                )}
                {voicePlaying && !compact && (
                  <div
                    className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-[11px] font-medium border shadow-sm ${
                      isVoiceLocked
                        ? 'bg-amber-500/15 border-amber-400/30 text-amber-200'
                        : 'bg-emerald-500/15 border-emerald-400/30 text-emerald-200'
                    }`}
                  >
                    {isVoiceLocked ? (
                      <>
                        <Lock className="w-3 h-3 text-amber-300" />
                        <span>Suara Aktif · Ditahan</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3 h-3 text-emerald-300 animate-pulse" />
                        <span>Suara Aktif</span>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Main Dialogue Panel */}
            <div
              className={`relative md:rounded-lg md:bg-[#0D1017]/92 md:backdrop-blur-md md:border md:border-white/12 md:shadow-2xl ${
                compact
                  ? 'md:px-4 md:py-3.5 md:min-h-[96px]'
                  : 'md:px-7 md:py-5 md:min-h-[132px]'
              } flex flex-col justify-between gap-3 md:gap-2`}
            >
              {/* Scroll-safe text container so very long narrations never cover the visual stage */}
              <div
                ref={textScrollRef}
                className="min-h-[84px] max-h-[34vh] md:min-h-0 md:max-h-[132px] overflow-y-auto overscroll-contain pr-1"
                onTouchStart={() => {
                  touchMovedRef.current = false;
                }}
                onTouchMove={() => {
                  touchMovedRef.current = true;
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (touchMovedRef.current) {
                    touchMovedRef.current = false;
                    return;
                  }
                  handleStageInteract();
                }}
              >
                <p
                  className={`${
                    compact
                      ? 'text-[14.5px] md:text-sm leading-relaxed'
                      : 'text-[15px] md:text-[17px] leading-[1.68]'
                  } ${
                    speakerName
                      ? 'text-[#F5F6F8] font-normal'
                      : 'text-[#DCE1EA] italic font-normal'
                  }`}
                >
                  {displayedText}
                  {isTyping && (
                    <span className="inline-block w-1.5 h-4 ml-0.5 align-middle bg-[#E8B86D]/80" />
                  )}
                </p>
              </div>

              {/* Bottom bar inside dialogue box: quiet progress & thumb-friendly Next button */}
              <div className="flex items-center justify-between gap-3 pt-2 md:pt-1 border-t border-white/8 md:border-t-0">
                <span className="text-xs font-mono tabular-nums text-slate-400 truncate">
                  {scene.title} · {lineIndex + 1}/{Math.max(1, totalLines)}
                </span>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleStageInteract();
                  }}
                  disabled={isVoiceLocked || (!isTyping && !canGoNext)}
                  className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 px-5 md:px-3.5 py-2 md:py-1.5 rounded-lg md:rounded-md text-xs sm:text-sm md:text-xs font-semibold transition-all duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC4C3E] ${
                    isVoiceLocked
                      ? 'bg-amber-500/15 text-amber-200 border border-amber-400/30 cursor-not-allowed'
                      : isTyping
                        ? 'bg-white/10 text-slate-200 hover:bg-white/15'
                        : canGoNext
                          ? 'bg-[#DC4C3E] text-white hover:bg-[#C93E31] shadow-sm'
                          : 'bg-white/5 text-slate-500 cursor-default'
                  }`}
                >
                  {isVoiceLocked && <Lock className="w-3.5 h-3.5 text-amber-300" />}
                  <span>
                    {isVoiceLocked
                      ? 'Mendengarkan...'
                      : isTyping
                        ? effectiveVoiceMode === 'cut' && voicePlaying
                          ? 'Lewati Suara'
                          : 'Tampilkan'
                        : nextButtonLabel}
                  </span>
                  {!isVoiceLocked && !isTyping && canGoNext && (
                    <ChevronDown className="w-4 h-4 md:w-3.5 md:h-3.5 animate-vn-next" />
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
});
