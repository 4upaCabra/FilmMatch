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
  const startXRef = useRef(0);
  const startYRef = useRef(0);
  const pointerIdRef = useRef(null);
  const gestureAxisRef = useRef(null);

  useEffect(() => {
    setExpanded(false);
    setDragX(0);
    setIsDragging(false);
    pointerIdRef.current = null;
    gestureAxisRef.current = null;
  }, [movie?.id]);

  if (!movie) return null;

  const description = movie.description || '';
  const isLongDescription = description.length > 180;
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

  const handlePointerDown = (e) => {
    if (disabled) return;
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

    if (wasHorizontal && Math.abs(finalX) >= SWIPE_THRESHOLD && !disabled) {
      onSwipe(finalX > 0);
    }
  };

  const likeOpacity = dragX > 15 ? Math.min(1, dragX / SWIPE_THRESHOLD) : 0;
  const skipOpacity = dragX < -15 ? Math.min(1, Math.abs(dragX) / SWIPE_THRESHOLD) : 0;

  return (
    <div
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={cancelDrag}
      style={{
        transform: `translateX(${dragX}px) rotate(${dragX * 0.04}deg)`,
        transition: isDragging ? 'none' : 'transform 200ms ease-out',
      }}
      className="bg-gray-800 rounded-2xl shadow-2xl overflow-hidden max-w-sm w-full relative border border-gray-700/70 select-none touch-pan-y cursor-grab active:cursor-grabbing"
    >
      {/* Drag Badges */}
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

      <div className="w-full aspect-[3/4] max-h-[430px] bg-gray-900/60 flex items-center justify-center overflow-hidden">
        {movie.poster_url ? (
          <img
            src={movie.poster_url}
            alt={movie.title}
            draggable={false}
            className="w-full h-full object-cover object-center pointer-events-none"
          />
        ) : (
          <span className="text-gray-400 font-medium text-xl text-center px-4">
            Постер недоступен
          </span>
        )}
      </div>

      <div className="p-4">
        {(movie.rating > 0 || movie.genres?.length > 0) && (
          <div className="flex flex-wrap gap-2">
            {movie.rating != null && movie.rating > 0 && (
              <span className="inline-flex items-center gap-1 bg-yellow-500/20 text-yellow-300 px-3 py-1 rounded-full text-xs font-medium">
                <Star className="w-3.5 h-3.5 fill-yellow-300 text-yellow-300" />
                {Number(movie.rating).toFixed(1)}
              </span>
            )}
            {movie.genres?.slice(0, 3).map((g) => (
              <span
                key={g}
                className="bg-purple-500/20 text-purple-300 px-3 py-1 rounded-full text-xs font-medium"
              >
                {g}
              </span>
            ))}
          </div>
        )}

        <div className="text-center mt-3 pt-3 border-t border-gray-700">
          <h2 className="text-xl leading-tight font-bold bg-clip-text text-transparent bg-gradient-to-r from-purple-400 to-pink-600">
            {movie.title}
          </h2>
          <p className="text-gray-400 text-sm mt-0.5">{metaLine}</p>
        </div>

        {description && (
          <div className="mt-3">
            <p
              className={`text-gray-300 text-sm leading-relaxed ${
                expanded ? '' : 'line-clamp-4'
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

        <div className="flex items-center justify-center gap-4 mt-4 pt-3 border-t border-gray-700/70">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onSwipe(false)}
            aria-label="Пропустить фильм"
            title="Пропустить (←)"
            className="p-3.5 rounded-full bg-red-500/10 text-red-500 hover:bg-red-500 hover:text-white transition-all transform hover:scale-110 active:scale-95 shadow-[0_0_15px_rgba(239,68,68,0.2)] hover:shadow-[0_0_25px_rgba(239,68,68,0.5)] disabled:opacity-40 disabled:pointer-events-none"
          >
            <X className="w-7 h-7" />
          </button>

          <button
            type="button"
            disabled={disabled || !canUndo}
            onClick={onUndo}
            aria-label="Отменить последний свайп"
            title="Отменить последний свайп"
            className="p-3 rounded-full bg-gray-700/60 text-gray-300 hover:bg-gray-600 hover:text-white transition-all transform hover:scale-105 active:scale-95 disabled:opacity-30 disabled:pointer-events-none"
          >
            <RotateCcw className="w-5 h-5" />
          </button>

          <button
            type="button"
            disabled={disabled}
            onClick={() => onSwipe(true)}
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
