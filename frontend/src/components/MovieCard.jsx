import { useState, useEffect, useRef } from 'react';
import {
  Heart,
  X,
  RotateCcw,
  ExternalLink,
  Star,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { formatCountries } from '../utils/countries';

const SWIPE_THRESHOLD = 110;
const LOCK_THRESHOLD = 14;
const HORIZONTAL_RATIO = 1.35;

export default function MovieCard({
  movie,
  onSwipe,
  onUndo,
  canUndo = false,
  disabled = false,
}) {
  const [expanded, setExpanded] = useState(false);
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [exitDir, setExitDir] = useState(null);
  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const pointerIdRef = useRef(null);
  const gestureAxisRef = useRef(null);
  const exitTimerRef = useRef(null);

  useEffect(() => {
    setExpanded(false);
    setDragX(0);
    setIsDragging(false);
    setExitDir(null);
    pointerIdRef.current = null;
    gestureAxisRef.current = null;
    if (exitTimerRef.current) {
      clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
  }, [movie?.id]);

  useEffect(() => {
    return () => {
      if (exitTimerRef.current) {
        clearTimeout(exitTimerRef.current);
      }
    };
  }, []);

  if (!movie) return null;

  const description = movie.description || '';
  const isLongDescription = description.length > 140;
  const formattedCountries = formatCountries(movie.countries, 3);
  const metaParts = [
    movie.year ? String(movie.year) : '',
    formattedCountries,
  ].filter(Boolean);
  const metaLine = metaParts.length > 0 ? metaParts.join(' • ') : 'Год неизвестен';
  const tmdbUrl = movie.tmdb_id
    ? `https://www.themoviedb.org/movie/${movie.tmdb_id}`
    : null;
  const kpQuery = movie.year ? `${movie.title} ${movie.year}` : movie.title;
  const kinopoiskUrl = `https://www.kinopoisk.ru/index.php?kp_query=${encodeURIComponent(kpQuery)}`;

  const triggerSwipe = (isLiked) => {
    if (disabled || exitDir) return;
    setExitDir(isLiked ? 'right' : 'left');
    exitTimerRef.current = setTimeout(() => {
      exitTimerRef.current = null;
      onSwipe(isLiked);
    }, 160);
  };

  const handlePointerDown = (e) => {
    if (disabled || exitDir) return;
    if (e.target.closest('button, a')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    pointerIdRef.current = e.pointerId;
    startXRef.current = e.clientX;
    startYRef.current = e.clientY;
    gestureAxisRef.current = null;
  };

  const handlePointerMove = (e) => {
    if (pointerIdRef.current !== e.pointerId) return;

    const dx = e.clientX - startXRef.current;
    const dy = e.clientY - startYRef.current;

    if (gestureAxisRef.current === 'vertical') return;

    if (gestureAxisRef.current === null) {
      if (Math.abs(dx) < LOCK_THRESHOLD && Math.abs(dy) < LOCK_THRESHOLD) {
        return;
      }
      if (Math.abs(dx) >= Math.abs(dy) * HORIZONTAL_RATIO) {
        gestureAxisRef.current = 'horizontal';
        setIsDragging(true);
        e.currentTarget.setPointerCapture?.(e.pointerId);
      } else {
        gestureAxisRef.current = 'vertical';
        return;
      }
    }

    if (gestureAxisRef.current === 'horizontal') {
      setDragX(dx);
    }
  };

  const resetGesture = (e) => {
    pointerIdRef.current = null;
    gestureAxisRef.current = null;
    setIsDragging(false);
    setDragX(0);
    if (e?.currentTarget?.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  const cancelDrag = (e) => {
    if (pointerIdRef.current !== e.pointerId) return;
    resetGesture(e);
  };

  const handlePointerUp = (e) => {
    if (pointerIdRef.current !== e.pointerId) return;
    const wasHorizontal = gestureAxisRef.current === 'horizontal';
    const finalX = e.clientX - startXRef.current;
    resetGesture(e);

    if (wasHorizontal && Math.abs(finalX) >= SWIPE_THRESHOLD && !disabled && !exitDir) {
      triggerSwipe(finalX > 0);
    }
  };

  const likeOpacity =
    exitDir === 'right' ? 1 : dragX > 15 ? Math.min(1, dragX / SWIPE_THRESHOLD) : 0;
  const skipOpacity =
    exitDir === 'left' ? 1 : dragX < -15 ? Math.min(1, Math.abs(dragX) / SWIPE_THRESHOLD) : 0;

  const cardStyle = exitDir
    ? {
        transform: `translateX(${exitDir === 'right' ? 320 : -320}px) rotate(${
          exitDir === 'right' ? 12 : -12
        }deg)`,
        opacity: 0,
        transition: 'transform 180ms ease-in, opacity 180ms ease-in',
      }
    : {
        transform: `translateX(${dragX}px) rotate(${dragX * 0.04}deg)`,
        transition: isDragging ? 'none' : 'transform 200ms ease-out',
      };

  const isBusy = disabled || Boolean(exitDir);

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={cancelDrag}
      style={cardStyle}
      className="bg-gray-900/95 rounded-3xl shadow-2xl overflow-hidden max-w-sm w-full relative border border-white/10 select-none touch-pan-y cursor-grab active:cursor-grabbing"
    >
      {/* Drag / Exit Badges */}
      {likeOpacity > 0 && (
        <div
          style={{ opacity: likeOpacity }}
          className="absolute top-5 left-5 z-20 px-3 py-1.5 rounded-xl border-2 border-green-400 bg-green-950/80 text-green-300 font-black tracking-wider text-sm -rotate-12 pointer-events-none"
        >
          ЛАЙК
        </div>
      )}
      {skipOpacity > 0 && (
        <div
          style={{ opacity: skipOpacity }}
          className="absolute top-5 right-5 z-20 px-3 py-1.5 rounded-xl border-2 border-red-400 bg-red-950/80 text-red-300 font-black tracking-wider text-sm rotate-12 pointer-events-none"
        >
          ПРОПУСК
        </div>
      )}

      {/* Poster + Overlay Rating & Title */}
      <div className="relative w-full aspect-[2/3] max-h-[48vh] sm:max-h-[460px] bg-gray-900 flex items-center justify-center overflow-hidden">
        {movie.poster_url ? (
          <img
            src={movie.poster_url}
            alt={movie.title}
            draggable={false}
            className="w-full h-full object-cover object-center pointer-events-none"
          />
        ) : (
          <span className="text-gray-400 font-medium text-lg text-center px-4">
            Постер недоступен
          </span>
        )}

        {movie.rating != null && movie.rating > 0 && (
          <span className="absolute top-3 right-3 z-10 inline-flex items-center gap-1 bg-black/65 backdrop-blur-md border border-white/10 text-yellow-300 px-2.5 py-1 rounded-full text-xs font-bold shadow-lg pointer-events-none">
            <Star className="w-3.5 h-3.5 fill-yellow-300 text-yellow-300" />
            {Number(movie.rating).toFixed(1)}
          </span>
        )}

        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-gray-900 via-gray-900/75 to-transparent px-4 pt-12 pb-3 pointer-events-none">
          <h2 className="text-xl leading-tight font-bold text-white drop-shadow-sm">
            {movie.title}
          </h2>
          <p className="text-xs text-gray-300 mt-1">{metaLine}</p>
        </div>
      </div>

      {/* Card Body */}
      <div className="p-4 bg-gray-900/95">
        {movie.genres?.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {movie.genres.slice(0, 3).map((g) => (
              <span
                key={g}
                className="bg-purple-500/15 border border-purple-500/25 text-purple-200 px-2.5 py-0.5 rounded-full text-[11px] font-medium"
              >
                {g}
              </span>
            ))}
          </div>
        )}

        {description && (
          <div className={movie.genres?.length > 0 ? 'mt-2.5' : ''}>
            <p
              className={`text-gray-300 text-sm leading-relaxed ${
                expanded ? '' : 'line-clamp-3'
              }`}
            >
              {description}
            </p>
            {isLongDescription && (
              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-purple-400 hover:text-purple-300 transition-colors"
              >
                {expanded ? (
                  <>
                    Свернуть <ChevronUp className="w-3.5 h-3.5" />
                  </>
                ) : (
                  <>
                    Подробнее <ChevronDown className="w-3.5 h-3.5" />
                  </>
                )}
              </button>
            )}
          </div>
        )}

        <div className="flex items-center justify-center gap-4 mt-4 pt-3 border-t border-white/10">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => triggerSwipe(false)}
            aria-label="Пропустить фильм"
            title="Пропустить (←)"
            className="p-3.5 rounded-full bg-red-500/10 text-red-500 hover:bg-red-500 hover:text-white transition-all transform hover:scale-110 active:scale-95 shadow-[0_0_15px_rgba(239,68,68,0.2)] hover:shadow-[0_0_25px_rgba(239,68,68,0.5)] disabled:opacity-40 disabled:pointer-events-none"
          >
            <X className="w-7 h-7" />
          </button>

          <button
            type="button"
            disabled={isBusy || !canUndo}
            onClick={onUndo}
            aria-label="Отменить последний свайп"
            title="Отменить последний свайп"
            className="p-3 rounded-full bg-gray-800 border border-white/10 text-gray-300 hover:bg-gray-700 hover:text-white transition-all transform hover:scale-105 active:scale-95 disabled:opacity-30 disabled:pointer-events-none"
          >
            <RotateCcw className="w-5 h-5" />
          </button>

          <button
            type="button"
            disabled={isBusy}
            onClick={() => triggerSwipe(true)}
            aria-label="Лайкнуть фильм"
            title="Лайк (→)"
            className="p-3.5 rounded-full bg-green-500/10 text-green-500 hover:bg-green-500 hover:text-white transition-all transform hover:scale-110 active:scale-95 shadow-[0_0_15px_rgba(34,197,94,0.2)] hover:shadow-[0_0_25px_rgba(34,197,94,0.5)] disabled:opacity-40 disabled:pointer-events-none"
          >
            <Heart className="w-7 h-7" />
          </button>
        </div>

        <div className="flex items-center justify-center gap-4 mt-3 text-xs text-gray-400">
          {tmdbUrl && (
            <a
              href={tmdbUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 hover:text-purple-300 transition-colors"
            >
              TMDB <ExternalLink className="w-3 h-3" />
            </a>
          )}
          <a
            href={kinopoiskUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 hover:text-purple-300 transition-colors"
          >
            Кинопоиск <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>
    </div>
  );
}
