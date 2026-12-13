import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  getNextMovie,
  swipeMovie,
  discoverMovies,
  getMatches,
  getFilters,
  updateMyFilters,
} from '../api/client';
import MovieCard from './MovieCard';

const POPULAR_GENRES = [
  'Боевик', 'Приключения', 'Мультфильм', 'Комедия', 'Криминал',
  'Драма', 'Фэнтези', 'Ужасы', 'Мелодрама', 'Фантастика', 'Триллер',
];

function sameGenres(a, b) {
  const normA = [...new Set((a || []).map((g) => g.toLowerCase()))].sort();
  const normB = [...new Set((b || []).map((g) => g.toLowerCase()))].sort();
  if (normA.length !== normB.length) return false;
  return normA.every((val, idx) => val === normB[idx]);
}

function makeEffectiveKey(eff) {
  if (!eff) return '';
  const genres = [...new Set((eff.genres || []).map((g) => g.toLowerCase()))].sort();
  return `${eff.max_age ?? ''}|${genres.join(',')}`;
}

function movieMatchesEffective(movieObj, eff) {
  if (!movieObj || !eff) return false;
  const minYear = new Date().getFullYear() - eff.max_age;
  if (movieObj.year != null && movieObj.year < minYear) {
    return false;
  }
  const effGenres = (eff.genres || []).map((g) => g.toLowerCase());
  if (effGenres.length > 0) {
    const movieGenres = (movieObj.genres || []).map((g) => g.toLowerCase());
    if (!effGenres.some((g) => movieGenres.includes(g))) {
      return false;
    }
  }
  return true;
}

function getSeenMatchesKey(roomId, userId) {
  return roomId != null && userId != null ? `seen_matches_${roomId}_${userId}` : null;
}

function loadSeenMatchIds(roomId, userId) {
  const key = getSeenMatchesKey(roomId, userId);
  if (!key) return new Set();
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

export default function SwipeScreen({ user, onLogout, onEndSession }) {
  const [movie, setMovie] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [matchQueue, setMatchQueue] = useState([]);

  const [myMaxAge, setMyMaxAge] = useState(null);
  const [myGenres, setMyGenres] = useState([]);
  const [effectiveFilters, setEffectiveFilters] = useState({ max_age: 1, genres: [] });
  const [partnerGenres, setPartnerGenres] = useState([]);
  const [participants, setParticipants] = useState(1);

  // Pending filters (применяются по кнопке)
  const [pendingMaxAge, setPendingMaxAge] = useState(1);
  const [pendingGenre, setPendingGenre] = useState([]);

  const seenMatchIdsRef = useRef(loadSeenMatchIds(user?.room_id, user?.id));
  const effectiveKeyRef = useRef('');
  const movieRef = useRef(null);
  const dirtyAgeRef = useRef(false);

  useEffect(() => {
    movieRef.current = movie;
  }, [movie]);

  const hasPendingChanges =
    pendingMaxAge !== (myMaxAge ?? effectiveFilters.max_age) ||
    !sameGenres(pendingGenre, myGenres) ||
    (myMaxAge === null && dirtyAgeRef.current);

  const currentMatch = matchQueue[0] || null;

  const markMatchSeen = useCallback(
    (movieId) => {
      if (movieId == null) return;
      seenMatchIdsRef.current.add(movieId);
      const key = getSeenMatchesKey(user?.room_id, user?.id);
      if (key) {
        try {
          localStorage.setItem(key, JSON.stringify([...seenMatchIdsRef.current]));
        } catch {
          // ignore storage quota errors
        }
      }
    },
    [user?.room_id, user?.id]
  );

  const fetchMovie = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const nextMovie = await getNextMovie();
      setMovie(nextMovie);
    } catch (err) {
      if (err.response?.status === 404) {
        setError('Попробуйте расширить фильтры.');
      } else {
        setError('Не удалось загрузить следующий фильм.');
      }
      setMovie(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const applyFilterResponse = useCallback((data, syncPending = false) => {
    const nextMyMaxAge = data?.my?.max_age ?? null;
    const nextMyGenres = (data?.my?.genres || []).map((g) => g.toLowerCase());
    const nextEffective = data?.effective || { max_age: 1, genres: [] };
    const nextPartnerGenres = (data?.partner_genres || []).map((g) => g.toLowerCase());
    const nextParticipants = data?.participants ?? 1;

    setMyMaxAge(nextMyMaxAge);
    setMyGenres(nextMyGenres);
    setEffectiveFilters(nextEffective);
    setPartnerGenres(nextPartnerGenres);
    setParticipants(nextParticipants);
    effectiveKeyRef.current = makeEffectiveKey(nextEffective);

    if (syncPending) {
      setPendingMaxAge(nextMyMaxAge ?? nextEffective.max_age);
      setPendingGenre(nextMyGenres);
      dirtyAgeRef.current = false;
    }
  }, []);

  useEffect(() => {
    seenMatchIdsRef.current = loadSeenMatchIds(user?.room_id, user?.id);
    setMatchQueue([]);
    dirtyAgeRef.current = false;
  }, [user?.room_id, user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;

    const init = async () => {
      try {
        const data = await getFilters();
        if (!cancelled) {
          applyFilterResponse(data, true);
        }
      } catch (err) {
        console.error('Failed to load filters', err);
      }
      if (!cancelled) {
        fetchMovie();
      }
    };

    init();
    return () => {
      cancelled = true;
    };
  }, [user?.id, applyFilterResponse, fetchMovie]);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;

    const pollUpdates = async () => {
      if (document.hidden) return;
      try {
        const [matches, filtersData] = await Promise.all([
          getMatches(),
          getFilters(),
        ]);
        if (cancelled) return;

        if (Array.isArray(matches)) {
          const unseen = [];
          for (const m of matches) {
            const movieId = m?.movie?.id;
            if (movieId != null && !seenMatchIdsRef.current.has(movieId)) {
              markMatchSeen(movieId);
              unseen.push({
                movie: m.movie,
                matchedWith: Array.isArray(m.matched_with) ? m.matched_with : [],
              });
            }
          }

          if (unseen.length > 0) {
            setMatchQueue((prev) => {
              const existingIds = new Set(prev.map((item) => item.movie.id));
              const additions = unseen.filter((item) => !existingIds.has(item.movie.id));
              return additions.length > 0 ? [...prev, ...additions] : prev;
            });
          }
        }

        if (filtersData?.effective) {
          const newKey = makeEffectiveKey(filtersData.effective);
          const hadKey = effectiveKeyRef.current !== '';
          if (newKey !== effectiveKeyRef.current) {
            setEffectiveFilters(filtersData.effective);
            setPartnerGenres((filtersData.partner_genres || []).map((g) => g.toLowerCase()));
            setParticipants(filtersData.participants ?? 1);
            effectiveKeyRef.current = newKey;

            if (!dirtyAgeRef.current && filtersData.my?.max_age == null) {
              setPendingMaxAge(filtersData.effective.max_age);
            }

            if (hadKey || !movieMatchesEffective(movieRef.current, filtersData.effective)) {
              fetchMovie();
            }
          } else {
            setPartnerGenres((filtersData.partner_genres || []).map((g) => g.toLowerCase()));
            setParticipants(filtersData.participants ?? 1);
          }
        }
      } catch (err) {
        console.error('Failed to poll updates', err);
      }
    };

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        pollUpdates();
      }
    };

    pollUpdates();
    const intervalId = setInterval(pollUpdates, 3000);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [user?.id, markMatchSeen, fetchMovie]);

  const applyFilters = async () => {
    try {
      const data = await updateMyFilters(pendingMaxAge, pendingGenre);
      applyFilterResponse(data, true);
      fetchMovie();
    } catch (err) {
      console.error('Failed to update filters', err);
      setError('Не удалось сохранить фильтры.');
    }
  };

  const resetFilters = async () => {
    try {
      const data = await updateMyFilters(5, []);
      applyFilterResponse(data, true);
      fetchMovie();
    } catch (err) {
      console.error('Failed to reset filters', err);
      setError('Не удалось сбросить фильтры.');
    }
  };

  const handleDiscoverMore = async () => {
    setError('');
    setLoading(true);
    try {
      await discoverMovies({ pages: 3 });
      await fetchMovie();
    } catch (err) {
      if (err.response?.status === 429) {
        setError('Слишком частая загрузка. Подождите минуту или расширьте фильтры.');
      } else {
        setError('Попробуйте расширить фильтры.');
      }
      setLoading(false);
    }
  };

  const handleSwipe = async (isLiked) => {
    if (!movie) return;

    const currentMovieId = movie.id;
    setMovie(null);

    try {
      const res = await swipeMovie(currentMovieId, isLiked);
      if (res.is_match && res.movie) {
        markMatchSeen(res.movie.id);
        setMatchQueue((prev) =>
          prev.some((item) => item.movie.id === res.movie.id)
            ? prev
            : [...prev, { movie: res.movie, matchedWith: [] }]
        );
      }
      fetchMovie();
    } catch (err) {
      console.error('Failed to save choice', err);
      setError('Ошибка подключения при сохранении выбора.');
      fetchMovie();
    }
  };

  const adjustMaxAge = (delta) => {
    dirtyAgeRef.current = true;
    setPendingMaxAge((prev) => Math.max(1, Math.min(40, prev + delta)));
  };

  const toggleGenre = (g) => {
    if (g === '') {
      setPendingGenre([]);
    } else {
      const lower = g.toLowerCase();
      setPendingGenre((prev) =>
        prev.includes(lower) ? prev.filter((item) => item !== lower) : [...prev, lower]
      );
    }
  };

  return (
    <div className="min-h-screen bg-gray-900 flex flex-col items-center pt-4 px-4 pb-8 relative overflow-x-hidden">
      {/* Match Overlay */}
      {currentMatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-md p-6">
          <div className="bg-gray-800 border border-purple-500/50 rounded-3xl p-8 max-w-sm w-full shadow-[0_0_50px_rgba(168,85,247,0.4)] text-center">
            <div className="text-5xl mb-4 animate-bounce">🔥</div>
            <h2 className="text-4xl font-black text-white mb-2 tracking-tighter uppercase italic">
              Это матч!
            </h2>
            <p className="text-purple-400 font-medium mb-6">
              {currentMatch.matchedWith.length > 0
                ? `Совпадение с: ${currentMatch.matchedWith.join(', ')}`
                : 'Вы оба выбрали этот фильм'}
            </p>

            <div className="aspect-[2/3] w-48 mx-auto mb-6 rounded-2xl overflow-hidden shadow-2xl border-2 border-purple-500 bg-gray-900 flex items-center justify-center">
              {currentMatch.movie.poster_url ? (
                <img
                  src={currentMatch.movie.poster_url}
                  alt={currentMatch.movie.title}
                  className="w-full h-full object-cover"
                />
              ) : (
                <span className="text-gray-400 text-sm px-4">Постер недоступен</span>
              )}
            </div>

            <h3 className="text-xl font-bold text-white mb-8">{currentMatch.movie.title}</h3>

            <button
              onClick={() => setMatchQueue((prev) => prev.slice(1))}
              className="w-full py-4 bg-gradient-to-r from-purple-600 to-pink-600 text-white font-black rounded-2xl shadow-lg hover:shadow-purple-500/50 transition-all transform hover:scale-105 active:scale-95"
            >
              ПРОДОЛЖИТЬ
            </button>
          </div>
        </div>
      )}

      {/* Main card area */}
      <div className="flex-1 flex flex-col items-center justify-center w-full max-w-sm mb-6">
        {loading && !movie && (
          <div className="flex items-center space-x-2 animate-pulse text-purple-400">
            <div className="w-4 h-4 rounded-full bg-purple-400"></div>
            <div className="w-4 h-4 rounded-full bg-purple-400"></div>
            <div className="w-4 h-4 rounded-full bg-purple-400"></div>
          </div>
        )}

        {error && !loading && !movie && (
          <div className="text-gray-400 text-center bg-gray-800 p-8 rounded-2xl w-full border border-gray-700 shadow-xl">
            <div className="text-4xl mb-4">🎬</div>
            <p>{error}</p>
            <div className="flex flex-col gap-3 mt-6">
              <button
                onClick={handleDiscoverMore}
                className="px-6 py-3 bg-gradient-to-r from-purple-600 to-pink-600 text-white font-bold rounded-xl shadow-lg hover:shadow-purple-500/50 transition-all"
              >
                Загрузить ещё фильмов
              </button>
              <button
                onClick={resetFilters}
                className="text-purple-400 hover:text-purple-300 font-medium underline"
              >
                Сбросить фильтры
              </button>
            </div>
          </div>
        )}

        {!loading && movie && <MovieCard movie={movie} onSwipe={handleSwipe} />}
      </div>

      {/* Bottom controls */}
      <div className="w-full max-w-sm flex flex-col items-center px-2 space-y-3 mt-4">
        {/* Age Filter */}
        <div className="w-full bg-gray-800 p-4 rounded-xl border border-gray-700 shadow-md">
          <div className="flex items-center justify-between mb-3 text-gray-300">
            <div className="flex flex-col">
              <span className="text-sm font-medium">
                свежесть <span className="text-purple-400 font-bold">{pendingMaxAge}</span> лет
              </span>
              {participants > 1 && effectiveFilters.max_age !== pendingMaxAge && (
                <span className="text-[11px] text-pink-300">
                  общая: до {effectiveFilters.max_age} лет
                </span>
              )}
            </div>
            <div className="flex items-center bg-gray-900 rounded-lg p-1 border border-gray-700">
              <button
                onClick={() => adjustMaxAge(-1)}
                className="p-1 hover:text-purple-400 transition-colors"
                title="Уменьшить"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M15 19l-7-7 7-7"></path>
                </svg>
              </button>
              <div className="w-8 text-center text-xs font-bold text-gray-400">{pendingMaxAge}</div>
              <button
                onClick={() => adjustMaxAge(1)}
                className="p-1 hover:text-purple-400 transition-colors"
                title="Увеличить"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M9 5l7 7-7 7"></path>
                </svg>
              </button>
            </div>
          </div>
          <input
            type="range"
            min="1"
            max="40"
            value={pendingMaxAge}
            onChange={(e) => {
              dirtyAgeRef.current = true;
              setPendingMaxAge(parseInt(e.target.value, 10));
            }}
            className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-purple-600"
          />
        </div>

        {/* Genre Filter */}
        <div className="w-full">
          <div className="flex flex-wrap gap-2 justify-center">
            <button
              onClick={() => toggleGenre('')}
              className={`px-3 py-1.5 rounded-full text-[11px] font-bold border transition-all ${
                pendingGenre.length === 0
                  ? 'bg-purple-600 border-purple-500 text-white shadow-lg shadow-purple-500/30'
                  : 'bg-gray-800 border-gray-700 text-gray-400 hover:border-gray-500'
              }`}
            >
              Все жанры
            </button>
            {POPULAR_GENRES.map((g) => {
              const lower = g.toLowerCase();
              const isMine = pendingGenre.includes(lower);
              const isPartner = !isMine && partnerGenres.includes(lower);
              return (
                <button
                  key={g}
                  onClick={() => toggleGenre(g)}
                  className={`px-3 py-1.5 rounded-full text-[11px] font-bold border transition-all ${
                    isMine
                      ? 'bg-purple-600 border-purple-500 text-white shadow-lg shadow-purple-500/30'
                      : isPartner
                        ? 'bg-pink-600/30 border-pink-500 text-pink-200'
                        : 'bg-gray-800 border-gray-700 text-gray-400 hover:border-gray-500'
                  }`}
                >
                  {g}
                </button>
              );
            })}
          </div>
          {partnerGenres.length > 0 && (
            <p className="text-[11px] text-pink-300/80 text-center mt-2">
              Розовым отмечены жанры других участников — они объединяются с вашими
            </p>
          )}
        </div>

        {/* Apply Filters Button */}
        <button
          onClick={applyFilters}
          disabled={!hasPendingChanges}
          className={`w-full py-3 rounded-xl font-bold transition-all ${
            hasPendingChanges
              ? 'bg-gradient-to-r from-purple-600 to-pink-600 text-white shadow-lg hover:shadow-purple-500/50 hover:scale-105'
              : 'bg-gray-700 text-gray-500 cursor-not-allowed'
          }`}
        >
          ПРИМЕНИТЬ ФИЛЬТРЫ
        </button>
      </div>

      {/* Footer room & session controls */}
      <div className="w-full max-w-sm mt-8 pt-4 border-t border-gray-800 flex flex-col items-center gap-3 text-xs">
        <div className="text-gray-400">
          Участников в комнате: <span className="text-purple-300 font-semibold">{participants}</span>
        </div>

        <div className="flex items-center justify-center gap-4">
          <button
            onClick={onLogout}
            className="text-gray-400 hover:text-white underline transition-colors"
          >
            Сменить пользователя ({user?.username})
          </button>
          <button
            onClick={onEndSession}
            className="text-red-400 hover:text-red-300 underline transition-colors"
          >
            Завершить сессию
          </button>
        </div>
      </div>
    </div>
  );
}
