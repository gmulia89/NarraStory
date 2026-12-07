import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { ChevronDown, ImageOff, Sparkles } from 'lucide-react';
import {
  resolveCharacterImage,
  type BackgroundFilter,
  type CharacterExpression,
  type VNBackground,
  type VNCharacter,
  type VNChoice,
  type VNDialogueLine,
  type VNScene,
  type VNStageCharacter,
} from '../types/vn';
import { getCutoutSpriteUrl } from '../utils/spriteCutout';
import { vnSound } from '../utils/soundFx';
import { getGoogleDriveFallbackUrl, resolvePlayableImageUrl } from '../utils/imageUrl';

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
  CharacterExpression,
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

  const expr = EXPRESSION_META[stageChar.expression] ?? EXPRESSION_META.normal;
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
  const textScrollRef = useRef<HTMLDivElement>(null);
  const touchMovedRef = useRef(false);

  const fullText = line?.text ?? '';
  const isTyping = revealedCount < fullText.length;

  const background = useMemo(
    () => backgrounds.find((b) => b.id === scene.backgroundId) ?? backgrounds[0] ?? null,
    [backgrounds, scene.backgroundId],
  );

  const speaker = useMemo(() => {
    if (!line?.speakerId) return null;
    return characters.find((c) => c.id === line.speakerId) ?? null;
  }, [characters, line?.speakerId]);

  const speakerName = line?.speakerAlias?.trim() || speaker?.name || null;

  const normalizedBgUrl = resolvePlayableImageUrl(background?.imageUrl);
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
    if (textSpeed === 'instant' || fullText.length === 0) {
      setRevealedCount(fullText.length);
      return;
    }
    setRevealedCount(0);
  }, [line?.id, fullText, textSpeed]);

  useEffect(() => {
    onTypingStateChange?.(isTyping);
  }, [isTyping, onTypingStateChange]);

  // Typewriter loop
  useEffect(() => {
    if (textSpeed === 'instant' || revealedCount >= fullText.length) return;
    const ms = SPEED_MS[textSpeed];
    const timer = window.setTimeout(() => {
      setRevealedCount((prev) => {
        const next = Math.min(fullText.length, prev + 1);
        if (soundEnabled && next % 4 === 0 && fullText[next - 1] !== ' ') {
          vnSound.playTick();
        }
        return next;
      });
    }, ms);
    return () => window.clearTimeout(timer);
  }, [revealedCount, fullText, textSpeed, soundEnabled]);

  // Auto-play advance timer after typing finishes
  useEffect(() => {
    if (!autoPlay || isTyping || showChoices || !canGoNext || hideUi) return;
    const readDelay = Math.max(1500, Math.min(4200, fullText.length * 32));
    const timer = window.setTimeout(() => {
      onAdvance();
    }, readDelay);
    return () => window.clearTimeout(timer);
  }, [autoPlay, isTyping, showChoices, canGoNext, hideUi, fullText.length, onAdvance]);

  const handleStageInteract = () => {
    if (hideUi || showChoices) return;
    if (isTyping) {
      setRevealedCount(fullText.length);
      return;
    }
    if (canGoNext) {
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
        <div key={`${scene.id}-${background?.id}`} className="absolute inset-0 animate-vn-fade">
          {activeBgUrl && !bgFailed ? (
            <img
              src={activeBgUrl}
              alt={background?.name ?? 'Latar'}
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
            {/* Speaker Nameplate */}
            {speakerName && (
              <div className="mb-2 md:mb-1.5 flex items-center gap-2">
                <div className="inline-flex items-center md:px-3.5 md:py-1 md:rounded-t-md md:rounded-b-sm md:bg-[#0E1117]/95 md:border md:border-white/12 md:shadow-lg">
                  <span
                    className="text-sm font-semibold tracking-wide"
                    style={{ color: speaker?.color ?? '#E8B86D' }}
                  >
                    {speakerName}
                  </span>
                </div>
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
                  disabled={!isTyping && !canGoNext}
                  className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 px-5 md:px-3.5 py-2 md:py-1.5 rounded-lg md:rounded-md text-xs sm:text-sm md:text-xs font-semibold transition-all duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#DC4C3E] ${
                    isTyping
                      ? 'bg-white/10 text-slate-200 hover:bg-white/15'
                      : canGoNext
                        ? 'bg-[#DC4C3E] text-white hover:bg-[#C93E31] shadow-sm'
                        : 'bg-white/5 text-slate-500 cursor-default'
                  }`}
                >
                  <span>{isTyping ? 'Tampilkan' : nextButtonLabel}</span>
                  {!isTyping && canGoNext && (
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
