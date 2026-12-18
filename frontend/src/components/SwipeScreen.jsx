import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Check,
  ChevronDown,
  ExternalLink,
  LogOut,
  RotateCcw,
  Share2,
  SlidersHorizontal,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import {
  getNextMovie,
  swipeMovie,
  undoLastSwipe,
  discoverMovies,
  getRoomState,
  updateMyFilters,
  clearUserSwipes,
} from '../api/client';
import MovieCard from './MovieCard';
import MatchesView from './MatchesView';
import FiltersPanel from './FiltersPanel';
import { formatCountries } from '../utils/countries';

const DEFAULT_MAX_AGE = 5;

function sameNormalizedList(a, b, transform) {
  const normA = [...new Set((a || []).map(transform))].sort();
  const normB = [...new Set((b || []).map(transform))].sort();
  if (normA.length !== normB.length) return false;
  return normA.every((val, idx) => val === normB[idx]);
}

function sameGenres(a, b) {
  return sameNormalizedList(a, b, (g) => g.toLowerCase());
}

function sameCodes(a, b) {
  return sameNormalizedList(a, b, (c) => c.toUpperCase());
}

function makeEffectiveKey(eff) {
  if (!eff) return '';
  const genres = [...new Set((eff.genres || []).map((g) => g.toLowerCase()))].sort();
  const countries = [...new Set((eff.countries || []).map((c) => c.toUpperCase()))].sort();
  const excluded = [...new Set((eff.excluded_countries || []).map((c) => c.toUpperCase()))].sort();
  return `${eff.max_age ?? ''}|${eff.min_rating ?? ''}|${genres.join(',')}|${countries.join(',')}|${excluded.join(',')}`;
}

function movieMatchesEffective(movieObj, eff) {
  if (!movieObj || !eff) return false;
  const minYear = new Date().getFullYear() - eff.max_age;
  if (movieObj.year != null && movieObj.year < minYear) {
    return false;
  }
  if (eff.min_rating != null && (movieObj.rating == null || movieObj.rating < eff.min_rating)) {
    return false;
  }
  const effGenres = (eff.genres || []).map((g) => g.toLowerCase());
  if (effGenres.length > 0) {
    const movieGenres = (movieObj.genres || []).map((g) => g.toLowerCase());
    if (!effGenres.some((g) => movieGenres.includes(g))) {
      return false;
    }
  }
  const effCountries = (eff.countries || []).map((c) => c.toUpperCase());
  if (effCountries.length > 0) {
    const movieCountries = (movieObj.countries || []).map((c) => c.toUpperCase());
    if (!effCountries.some((c) => movieCountries.includes(c))) {
      return false;
    }
  }
  const effExcluded = (eff.excluded_countries || []).map((c) => c.toUpperCase());
  if (effExcluded.length > 0) {
    if (!Array.isArray(movieObj.countries)) {
      return false;
    }
    const movieCountries = movieObj.countries.map((c) => c.toUpperCase());
    if (effExcluded.some((c) => movieCountries.includes(c))) {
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
  const [activeTab, setActiveTab] = useState('swipe');
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [movie, setMovie] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [isSwiping, setIsSwiping] = useState(false);
  const [canUndo, setCanUndo] = useState(false);
  const [undoMessage, setUndoMessage] = useState('');

  const [matches, setMatches] = useState([]);
  const [users, setUsers] = useState([]);
  const [matchQueue, setMatchQueue] = useState([]);
  const [copiedInvite, setCopiedInvite] = useState(false);

  const [myMaxAge, setMyMaxAge] = useState(null);
  const [myMinRating, setMyMinRating] = useState(null);
  const [myGenres, setMyGenres] = useState([]);
  const [myCountries, setMyCountries] = useState([]);
  const [myCountriesMode, setMyCountriesMode] = useState('include');
  const [effectiveFilters, setEffectiveFilters] = useState({
    max_age: DEFAULT_MAX_AGE,
    genres: [],
    min_rating: null,
    countries: [],
    excluded_countries: [],
  });
  const [partnerGenres, setPartnerGenres] = useState([]);
  const [partnerCountries, setPartnerCountries] = useState([]);
  const [partnerExcludedCountries, setPartnerExcludedCountries] = useState([]);
  const [participants, setParticipants] = useState(1);

  // Pending filters (применяются по кнопке)
  const [pendingMaxAge, setPendingMaxAge] = useState(DEFAULT_MAX_AGE);
  const [pendingMinRating, setPendingMinRating] = useState(null);
  const [pendingGenre, setPendingGenre] = useState([]);
  const [pendingCountries, setPendingCountries] = useState([]);
  const [pendingCountriesMode, setPendingCountriesMode] = useState('include');

  const seenMatchIdsRef = useRef(loadSeenMatchIds(user?.room_id, user?.id));
  const effectiveKeyRef = useRef('');
  const movieRef = useRef(null);
  const dirtyAgeRef = useRef(false);
  const dirtyRatingRef = useRef(false);
  const fetchSeqRef = useRef(0);
  const isSwipingRef = useRef(false);
  const profileMenuRef = useRef(null);

  useEffect(() => {
    movieRef.current = movie;
  }, [movie]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target)) {
        setIsProfileMenuOpen(false);
      }
    };
    const handleEscape = (e) => {
      if (e.key === 'Escape') {
        setIsProfileMenuOpen(false);
        setIsFiltersOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, []);

  useEffect(() => {
    if (!isFiltersOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isFiltersOpen]);

  const hasPendingChanges =
    pendingMaxAge !== (myMaxAge ?? effectiveFilters.max_age) ||
    pendingMinRating !== (myMinRating ?? effectiveFilters.min_rating ?? null) ||
    !sameGenres(pendingGenre, myGenres) ||
    !sameCodes(pendingCountries, myCountries) ||
    ((pendingCountries.length > 0 || myCountries.length > 0) &&
      pendingCountriesMode !== myCountriesMode) ||
    (myMaxAge === null && dirtyAgeRef.current) ||
    (myMinRating === null && dirtyRatingRef.current);

  const hasActiveOverrides =
    myMaxAge !== null ||
    myMinRating !== null ||
    myGenres.length > 0 ||
    myCountries.length > 0;

  const activeFilterCount =
    (effectiveFilters.max_age !== DEFAULT_MAX_AGE ? 1 : 0) +
    (effectiveFilters.min_rating != null ? 1 : 0) +
    ((effectiveFilters.countries?.length || 0) > 0 ? 1 : 0) +
    ((effectiveFilters.excluded_countries?.length || 0) > 0 ? 1 : 0) +
    ((effectiveFilters.genres?.length || 0) > 0 ? 1 : 0);

  const currentMatch = matchQueue[0] || null;

  const saveSeenMatchIds = useCallback(() => {
    const key = getSeenMatchesKey(user?.room_id, user?.id);
    if (!key) return;
    try {
      localStorage.setItem(key, JSON.stringify([...seenMatchIdsRef.current]));
    } catch {
      // ignore storage quota errors
    }
  }, [user?.room_id, user?.id]);

  const markMatchSeen = useCallback(
    (movieId) => {
      if (movieId == null) return;
      seenMatchIdsRef.current.add(movieId);
      saveSeenMatchIds();
    },
    [saveSeenMatchIds]
  );

  const fetchMovie = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError('');
    try {
      const nextMovie = await getNextMovie();
      if (seq !== fetchSeqRef.current) return;
      setMovie(nextMovie);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      if (err.response?.status === 404) {
        setError('Попробуйте расширить фильтры.');
      } else {
        setError('Не удалось загрузить следующий фильм.');
      }
      setMovie(null);
    } finally {
      if (seq === fetchSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  const applyFilterResponse = useCallback((data, syncPending = false) => {
    const nextMyMaxAge = data?.my?.max_age ?? null;
    const nextMyMinRating = data?.my?.min_rating ?? null;
    const nextMyGenres = (data?.my?.genres || []).map((g) => g.toLowerCase());
    const nextMyCountries = (data?.my?.countries || []).map((c) => c.toUpperCase());
    const nextMyCountriesMode = data?.my?.countries_mode === 'exclude' ? 'exclude' : 'include';
    const nextEffective = data?.effective || {
      max_age: DEFAULT_MAX_AGE,
      genres: [],
      min_rating: null,
      countries: [],
      excluded_countries: [],
    };
    const nextPartnerGenres = (data?.partner_genres || []).map((g) => g.toLowerCase());
    const nextPartnerCountries = (data?.partner_countries || []).map((c) => c.toUpperCase());
    const nextPartnerExcludedCountries = (data?.partner_excluded_countries || []).map((c) =>
      c.toUpperCase()
    );
    const nextParticipants = data?.participants ?? 1;

    setMyMaxAge(nextMyMaxAge);
    setMyMinRating(nextMyMinRating);
    setMyGenres(nextMyGenres);
    setMyCountries(nextMyCountries);
    setMyCountriesMode(nextMyCountriesMode);
    setEffectiveFilters(nextEffective);
    setPartnerGenres(nextPartnerGenres);
    setPartnerCountries(nextPartnerCountries);
    setPartnerExcludedCountries(nextPartnerExcludedCountries);
    setParticipants(nextParticipants);
    effectiveKeyRef.current = makeEffectiveKey(nextEffective);

    if (syncPending) {
      setPendingMaxAge(nextMyMaxAge ?? nextEffective.max_age);
      setPendingMinRating(nextMyMinRating ?? nextEffective.min_rating ?? null);
      setPendingGenre(nextMyGenres);
      setPendingCountries(nextMyCountries);
      setPendingCountriesMode(nextMyCountriesMode);
      dirtyAgeRef.current = false;
      dirtyRatingRef.current = false;
    }
  }, []);

  const processMatchesPayload = useCallback(
    (incomingMatches) => {
      const list = Array.isArray(incomingMatches) ? incomingMatches : [];
      setMatches(list);

      const unseen = [];
      for (const m of list) {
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
    },
    [markMatchSeen]
  );

  const syncRoomState = useCallback(
    async ({ syncPending = false, checkMovieMatch = true } = {}) => {
      const state = await getRoomState();
      if (Array.isArray(state?.users)) {
        setUsers(state.users);
      }
      processMatchesPayload(state?.matches);

      const filtersData = state?.filters;
      if (filtersData?.effective) {
        if (syncPending) {
          applyFilterResponse(filtersData, true);
          return;
        }

        const newKey = makeEffectiveKey(filtersData.effective);
        const hadKey = effectiveKeyRef.current !== '';
        if (newKey !== effectiveKeyRef.current) {
          setEffectiveFilters(filtersData.effective);
          setPartnerGenres((filtersData.partner_genres || []).map((g) => g.toLowerCase()));
          setPartnerCountries((filtersData.partner_countries || []).map((c) => c.toUpperCase()));
          setPartnerExcludedCountries(
            (filtersData.partner_excluded_countries || []).map((c) => c.toUpperCase())
          );
          setParticipants(filtersData.participants ?? 1);
          effectiveKeyRef.current = newKey;

          if (!dirtyAgeRef.current && filtersData.my?.max_age == null) {
            setPendingMaxAge(filtersData.effective.max_age);
          }
          if (!dirtyRatingRef.current && filtersData.my?.min_rating == null) {
            setPendingMinRating(filtersData.effective.min_rating ?? null);
          }

          if (
            checkMovieMatch &&
            (hadKey || !movieMatchesEffective(movieRef.current, filtersData.effective))
          ) {
            fetchMovie();
          }
        } else {
          setPartnerGenres((filtersData.partner_genres || []).map((g) => g.toLowerCase()));
          setPartnerCountries((filtersData.partner_countries || []).map((c) => c.toUpperCase()));
          setPartnerExcludedCountries(
            (filtersData.partner_excluded_countries || []).map((c) => c.toUpperCase())
          );
          setParticipants(filtersData.participants ?? 1);
        }
      }
    },
    [applyFilterResponse, fetchMovie, processMatchesPayload]
  );

  useEffect(() => {
    seenMatchIdsRef.current = loadSeenMatchIds(user?.room_id, user?.id);
    setMatchQueue([]);
    setMatches([]);
    setUsers([]);
    setCanUndo(false);
    setActionError('');
    setUndoMessage('');
    setIsFiltersOpen(false);
    setIsProfileMenuOpen(false);
    dirtyAgeRef.current = false;
    dirtyRatingRef.current = false;
  }, [user?.room_id, user?.id]);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;

    const pollUpdates = async () => {
      if (document.hidden) return;
      try {
        await syncRoomState();
      } catch (err) {
        if (!cancelled) {
          console.error('Failed to poll room state', err);
        }
      }
    };

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        pollUpdates();
      }
    };

    let intervalId = null;

    const init = async () => {
      try {
        await syncRoomState({ syncPending: true, checkMovieMatch: false });
      } catch (err) {
        console.error('Failed to load room state', err);
      }
      if (!cancelled) {
        await fetchMovie();
      }
      if (!cancelled) {
        intervalId = setInterval(pollUpdates, 3500);
        document.addEventListener('visibilitychange', handleVisibilityChange);
      }
    };

    init();

    return () => {
      cancelled = true;
      if (intervalId !== null) {
        clearInterval(intervalId);
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [user?.id, syncRoomState, fetchMovie]);

  useEffect(() => {
    if (!undoMessage) return;
    const timer = setTimeout(() => setUndoMessage(''), 2500);
    return () => clearTimeout(timer);
  }, [undoMessage]);

  useEffect(() => {
    if (!copiedInvite) return;
    const timer = setTimeout(() => setCopiedInvite(false), 2000);
    return () => clearTimeout(timer);
  }, [copiedInvite]);

  const applyFilters = async () => {
    setActionError('');
    try {
      const data = await updateMyFilters(
        pendingMaxAge,
        pendingGenre,
        pendingMinRating,
        pendingCountries,
        pendingCountriesMode
      );
      applyFilterResponse(data, true);
      setIsFiltersOpen(false);
      fetchMovie();
    } catch (err) {
      console.error('Failed to update filters', err);
      setActionError('Не удалось сохранить фильтры.');
    }
  };

  const resetFilters = async () => {
    setActionError('');
    try {
      const data = await updateMyFilters(null, [], null, [], 'include');
      applyFilterResponse(data, true);
      setIsFiltersOpen(false);
      fetchMovie();
    } catch (err) {
      console.error('Failed to reset filters', err);
      setActionError('Не удалось сбросить фильтры.');
    }
  };

  const handleDiscoverMore = async () => {
    setError('');
    setActionError('');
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

  const handleSwipe = useCallback(
    async (isLiked) => {
      const prevMovie = movieRef.current;
      if (!prevMovie || isSwipingRef.current) return;

      isSwipingRef.current = true;
      setIsSwiping(true);
      setActionError('');
      setUndoMessage('');
      setMovie(null);

      try {
        const res = await swipeMovie(prevMovie.id, isLiked);
        setCanUndo(true);
        if (res.is_match && res.movie) {
          markMatchSeen(res.movie.id);
          setMatchQueue((prev) =>
            prev.some((item) => item.movie.id === res.movie.id)
              ? prev
              : [...prev, { movie: res.movie, matchedWith: [] }]
          );
          syncRoomState({ checkMovieMatch: false }).catch(() => {});
        }
        await fetchMovie();
      } catch (err) {
        console.error('Failed to save choice', err);
        setMovie(prevMovie);
        setActionError('Не удалось сохранить оценку. Попробуйте ещё раз.');
      } finally {
        isSwipingRef.current = false;
        setIsSwiping(false);
      }
    },
    [fetchMovie, markMatchSeen, syncRoomState]
  );

  const handleUndo = useCallback(async () => {
    if (isSwipingRef.current) return;
    isSwipingRef.current = true;
    setIsSwiping(true);
    setActionError('');
    try {
      const res = await undoLastSwipe();
      if (res?.movie) {
        seenMatchIdsRef.current.delete(res.movie.id);
        saveSeenMatchIds();
        setMatches((prev) => prev.filter((item) => item?.movie?.id !== res.movie.id));
        setMatchQueue((prev) => prev.filter((item) => item?.movie?.id !== res.movie.id));
        setMovie(res.movie);
        setError('');
        setLoading(false);
        setUndoMessage(`Отменена оценка: ${res.movie.title}`);
      }
    } catch (err) {
      if (err.response?.status === 404) {
        setCanUndo(false);
        setUndoMessage('Нет оценок для отмены');
      } else {
        setActionError('Не удалось отменить последний свайп.');
      }
    } finally {
      isSwipingRef.current = false;
      setIsSwiping(false);
    }
  }, [saveSeenMatchIds]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (
        activeTab !== 'swipe' ||
        isFiltersOpen ||
        isProfileMenuOpen ||
        currentMatch ||
        !movieRef.current ||
        loading ||
        isSwipingRef.current
      ) {
        return;
      }
      const tag = e.target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable) {
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleSwipe(false);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleSwipe(true);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTab, isFiltersOpen, isProfileMenuOpen, currentMatch, loading, handleSwipe]);

  const handleCopyInvite = async () => {
    const pin = sessionStorage.getItem('room_pin');
    const url = pin
      ? `${window.location.origin}/#pin=${pin}`
      : window.location.origin;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInvite(true);
    } catch {
      window.prompt('Скопируйте ссылку для приглашения:', url);
    }
  };

  const handleClearSwipes = async () => {
    setIsProfileMenuOpen(false);
    if (!window.confirm('Очистить всю вашу историю оценок? Фильмы снова появятся в подборе.')) {
      return;
    }
    setActionError('');
    try {
      await clearUserSwipes();
      seenMatchIdsRef.current.clear();
      saveSeenMatchIds();
      setMatchQueue([]);
      setCanUndo(false);
      setUndoMessage('История оценок очищена');
      await syncRoomState({ checkMovieMatch: false });
      await fetchMovie();
    } catch (err) {
      console.error('Failed to clear swipes', err);
      setActionError('Не удалось очистить историю оценок.');
    }
  };

  const adjustMaxAge = (delta) => {
    dirtyAgeRef.current = true;
    setPendingMaxAge((prev) => Math.max(1, Math.min(40, prev + delta)));
  };

  const handleChangeMaxAge = (val) => {
    dirtyAgeRef.current = true;
    setPendingMaxAge(val);
  };

  const handleChangeMinRating = (val) => {
    dirtyRatingRef.current = true;
    setPendingMinRating(val);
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

  const filterPanelProps = {
    pendingMaxAge,
    onChangeMaxAge: handleChangeMaxAge,
    onAdjustMaxAge: adjustMaxAge,
    pendingMinRating,
    onChangeMinRating: handleChangeMinRating,
    pendingGenre,
    onToggleGenre: toggleGenre,
    pendingCountries,
    onChangeCountries: setPendingCountries,
    pendingCountriesMode,
    onChangeCountriesMode: setPendingCountriesMode,
    effectiveFilters,
    partnerGenres,
    partnerCountries,
    partnerExcludedCountries,
    participants,
    hasPendingChanges,
    hasActiveOverrides,
    onApply: applyFilters,
    onReset: resetFilters,
  };

  const summaryChips = [];
  summaryChips.push({
    key: 'age',
    label: `до ${effectiveFilters.max_age} л.`,
    tone: 'neutral',
  });
  if (effectiveFilters.min_rating != null) {
    summaryChips.push({
      key: 'rating',
      label: `★ ${effectiveFilters.min_rating}+`,
      tone: 'neutral',
    });
  }
  if (effectiveFilters.countries?.length > 0) {
    summaryChips.push({
      key: 'countries',
      label: formatCountries(effectiveFilters.countries, 2),
      tone: 'purple',
    });
  }
  if (effectiveFilters.excluded_countries?.length > 0) {
    summaryChips.push({
      key: 'excluded',
      label: `кроме: ${formatCountries(effectiveFilters.excluded_countries, 2)}`,
      tone: 'red',
    });
  }
  if (effectiveFilters.genres?.length > 0) {
    const shownGenres = effectiveFilters.genres.slice(0, 2).join(', ');
    const extraGenres = effectiveFilters.genres.length - 2;
    summaryChips.push({
      key: 'genres',
      label: extraGenres > 0 ? `${shownGenres} +${extraGenres}` : shownGenres,
      tone: 'purple',
    });
  }

  const currentMatchKpUrl = currentMatch?.movie
    ? `https://www.kinopoisk.ru/index.php?kp_query=${encodeURIComponent(
        currentMatch.movie.year
          ? `${currentMatch.movie.title} ${currentMatch.movie.year}`
          : currentMatch.movie.title
      )}`
    : null;

  return (
    <div className="min-h-screen bg-gray-950 bg-[radial-gradient(ellipse_at_top,_rgba(147,51,234,0.16),_transparent_55%),radial-gradient(ellipse_at_bottom_right,_rgba(219,39,119,0.10),_transparent_50%)] flex flex-col items-center pt-3 px-4 pb-8 relative overflow-x-hidden">
      {/* Match Overlay */}
      {currentMatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 backdrop-blur-md p-6">
          <div className="bg-gray-900 border border-purple-500/50 rounded-3xl p-7 max-w-sm w-full shadow-[0_0_50px_rgba(168,85,247,0.4)] text-center">
            <div className="text-5xl mb-3 animate-bounce">🔥</div>
            <h2 className="text-3xl font-black text-white mb-1.5 tracking-tight italic">
              Это матч!
            </h2>
            <p className="text-purple-300 font-medium text-sm mb-5">
              {currentMatch.matchedWith.length > 0
                ? `Совпадение с: ${currentMatch.matchedWith.join(', ')}`
                : 'Вы оба выбрали этот фильм'}
            </p>

            <div className="aspect-[2/3] w-44 mx-auto mb-5 rounded-2xl overflow-hidden shadow-2xl border-2 border-purple-500 bg-gray-950 flex items-center justify-center">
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

            <h3 className="text-xl font-bold text-white mb-1">{currentMatch.movie.title}</h3>
            {(currentMatch.movie.year || currentMatch.movie.countries?.length > 0) && (
              <p className="text-xs text-gray-400 mb-6">
                {[
                  currentMatch.movie.year ? String(currentMatch.movie.year) : '',
                  formatCountries(currentMatch.movie.countries, 2),
                ]
                  .filter(Boolean)
                  .join(' • ')}
              </p>
            )}
            {!(currentMatch.movie.year || currentMatch.movie.countries?.length > 0) && (
              <div className="mb-6" />
            )}

            <button
              type="button"
              onClick={() => setMatchQueue((prev) => prev.slice(1))}
              className="w-full py-3.5 bg-gradient-to-r from-purple-600 to-pink-600 text-white font-bold rounded-2xl shadow-lg hover:shadow-purple-500/50 transition-all transform hover:scale-[1.02] active:scale-[0.98]"
            >
              Продолжить
            </button>

            <div className="flex items-center justify-center gap-4 mt-4 text-xs text-gray-400">
              {currentMatchKpUrl && (
                <a
                  href={currentMatchKpUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 hover:text-purple-300 transition-colors"
                >
                  Кинопоиск <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  setMatchQueue((prev) => prev.slice(1));
                  setActiveTab('matches');
                }}
                className="text-purple-300 hover:text-white font-medium transition-colors"
              >
                К матчам
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Filters Bottom Sheet */}
      {isFiltersOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex flex-col justify-end">
          <div
            onClick={() => setIsFiltersOpen(false)}
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
          />
          <div className="relative z-50 w-full max-w-md mx-auto max-h-[85vh] flex flex-col bg-gray-900 border-t border-white/15 rounded-t-3xl shadow-2xl">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/10 shrink-0">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-purple-400" />
                <h2 className="text-sm font-bold text-white">Фильтры комнаты</h2>
              </div>
              <button
                type="button"
                onClick={() => setIsFiltersOpen(false)}
                aria-label="Закрыть фильтры"
                className="p-1.5 rounded-full text-gray-400 hover:text-white hover:bg-gray-800 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto px-4 pt-4 pb-12">
              <FiltersPanel {...filterPanelProps} />
            </div>
          </div>
        </div>
      )}

      {/* Top Navigation & Room Header */}
      <div className="w-full max-w-sm lg:max-w-4xl mb-3 space-y-2">
        <div className="flex items-center gap-2">
          <div className="flex-1 grid grid-cols-2 gap-1 bg-gray-900/90 p-1 rounded-2xl border border-white/10">
            <button
              type="button"
              onClick={() => setActiveTab('swipe')}
              className={`py-2 px-3 rounded-xl text-xs font-bold transition-all ${
                activeTab === 'swipe'
                  ? 'bg-gradient-to-r from-purple-600 to-pink-600 text-white shadow'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              Подбор
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('matches')}
              className={`py-2 px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 ${
                activeTab === 'matches'
                  ? 'bg-gradient-to-r from-purple-600 to-pink-600 text-white shadow'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              <span>Матчи</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[10px] leading-none ${
                  activeTab === 'matches'
                    ? 'bg-white/20 text-white'
                    : 'bg-purple-500/20 text-purple-300'
                }`}
              >
                {matches.length}
              </span>
            </button>
          </div>

          {activeTab === 'swipe' && (
            <button
              type="button"
              onClick={() => setIsFiltersOpen(true)}
              aria-label="Открыть фильтры"
              className="lg:hidden relative shrink-0 inline-flex items-center gap-1.5 px-3 py-2.5 rounded-2xl bg-gray-900/90 border border-white/10 text-xs font-bold text-gray-200 hover:text-white hover:border-purple-500/50 transition-colors"
            >
              <SlidersHorizontal className="w-4 h-4 text-purple-400" />
              {activeFilterCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full text-[10px] leading-none bg-purple-600 text-white">
                  {activeFilterCount}
                </span>
              )}
              {hasPendingChanges && (
                <span className="w-2 h-2 rounded-full bg-pink-500 animate-pulse" />
              )}
            </button>
          )}

          {/* Profile Menu */}
          <div ref={profileMenuRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setIsProfileMenuOpen((prev) => !prev)}
              aria-label="Меню пользователя"
              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-2xl bg-gray-900/90 border border-white/10 text-xs font-semibold text-gray-200 hover:text-white hover:border-purple-500/50 transition-colors"
            >
              <User className="w-4 h-4 text-purple-400" />
              <span className="hidden sm:inline max-w-[80px] truncate">{user?.username}</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-gray-400 transition-transform ${
                  isProfileMenuOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {isProfileMenuOpen && (
              <div className="absolute right-0 mt-2 w-56 z-30 bg-gray-900 border border-white/15 rounded-2xl shadow-2xl py-1.5 text-xs">
                <div className="px-3.5 py-2 border-b border-white/10 text-gray-400">
                  Вы вошли как <span className="text-white font-semibold">{user?.username}</span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setIsProfileMenuOpen(false);
                    handleCopyInvite();
                  }}
                  className="w-full px-3.5 py-2.5 text-left text-gray-200 hover:bg-gray-800 flex items-center gap-2.5 transition-colors"
                >
                  <Share2 className="w-4 h-4 text-purple-400" />
                  <span>Скопировать приглашение</span>
                </button>

                <button
                  type="button"
                  onClick={handleClearSwipes}
                  className="w-full px-3.5 py-2.5 text-left text-gray-200 hover:bg-gray-800 flex items-center gap-2.5 transition-colors"
                >
                  <RotateCcw className="w-4 h-4 text-gray-400" />
                  <span>Очистить оценки</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsProfileMenuOpen(false);
                    onLogout();
                  }}
                  className="w-full px-3.5 py-2.5 text-left text-gray-200 hover:bg-gray-800 flex items-center gap-2.5 transition-colors"
                >
                  <LogOut className="w-4 h-4 text-gray-400" />
                  <span>Сменить пользователя</span>
                </button>

                <div className="my-1 border-t border-white/10" />

                <button
                  type="button"
                  onClick={() => {
                    setIsProfileMenuOpen(false);
                    onEndSession();
                  }}
                  className="w-full px-3.5 py-2.5 text-left text-red-400 hover:bg-red-500/10 flex items-center gap-2.5 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Завершить сессию</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Participants & Quick Invite */}
        <div className="flex items-center justify-between gap-2 px-1 text-xs">
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            <Users className="w-3.5 h-3.5 text-purple-400 shrink-0" />
            {users.length > 0 ? (
              users.map((u) => (
                <span
                  key={u.id}
                  className={`px-2 py-0.5 rounded-full border text-[11px] truncate max-w-[90px] ${
                    u.id === user?.id
                      ? 'bg-purple-500/20 border-purple-500/40 text-purple-200 font-semibold'
                      : 'bg-gray-900/80 border-white/10 text-gray-300'
                  }`}
                >
                  {u.username}
                </span>
              ))
            ) : (
              <span className="text-gray-400">Участников: {participants}</span>
            )}
          </div>

          <button
            type="button"
            onClick={handleCopyInvite}
            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-gray-900/80 border border-white/10 text-gray-300 hover:text-white hover:border-purple-500/60 transition-colors text-[11px] font-medium"
          >
            {copiedInvite ? (
              <>
                <Check className="w-3 h-3 text-green-400" />
                <span className="text-green-300">Скопировано</span>
              </>
            ) : (
              <>
                <Share2 className="w-3 h-3" />
                <span>Пригласить</span>
              </>
            )}
          </button>
        </div>

        {/* Mobile Active Filters Summary Strip */}
        {activeTab === 'swipe' && (
          <button
            type="button"
            onClick={() => setIsFiltersOpen(true)}
            className="lg:hidden w-full flex items-center gap-1.5 overflow-x-auto px-1 py-0.5 text-left"
          >
            {summaryChips.map((chip) => (
              <span
                key={chip.key}
                className={`shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-medium border ${
                  chip.tone === 'red'
                    ? 'bg-red-500/15 border-red-500/40 text-red-200'
                    : chip.tone === 'purple'
                      ? 'bg-purple-500/15 border-purple-500/35 text-purple-200'
                      : 'bg-gray-900/80 border-white/10 text-gray-300'
                }`}
              >
                {chip.label}
              </span>
            ))}
          </button>
        )}
      </div>

      {/* Inline Status Banners */}
      {actionError && (
        <div className="w-full max-w-sm lg:max-w-4xl mb-3 px-4 py-2.5 rounded-xl bg-red-500/15 border border-red-500/40 text-red-300 text-xs text-center">
          {actionError}
        </div>
      )}
      {undoMessage && (
        <div className="w-full max-w-sm lg:max-w-4xl mb-3 px-4 py-2 rounded-xl bg-purple-500/15 border border-purple-500/40 text-purple-200 text-xs text-center">
          {undoMessage}
        </div>
      )}

      {/* Main Content */}
      {activeTab === 'matches' ? (
        <div className="flex-1 w-full flex flex-col items-center">
          <MatchesView
            matches={matches}
            onBackToSwipe={() => setActiveTab('swipe')}
          />
        </div>
      ) : (
        <div className="flex-1 w-full max-w-sm lg:max-w-4xl lg:grid lg:grid-cols-[minmax(0,384px)_minmax(0,380px)] lg:gap-8 lg:items-start lg:justify-center">
          {/* Left Column: Movie Card / Fixed-height Skeleton / Empty State */}
          <div className="w-full flex flex-col items-center">
            {loading && !movie && (
              <div className="bg-gray-900/95 rounded-3xl shadow-2xl overflow-hidden max-w-sm w-full border border-white/10 animate-pulse">
                <div className="w-full aspect-[2/3] max-h-[48vh] sm:max-h-[460px] bg-gray-800/80" />
                <div className="p-4 space-y-3">
                  <div className="flex gap-2">
                    <div className="h-5 w-16 rounded-full bg-gray-800" />
                    <div className="h-5 w-20 rounded-full bg-gray-800" />
                  </div>
                  <div className="space-y-2">
                    <div className="h-3.5 w-full rounded bg-gray-800" />
                    <div className="h-3.5 w-5/6 rounded bg-gray-800" />
                    <div className="h-3.5 w-2/3 rounded bg-gray-800" />
                  </div>
                  <div className="flex items-center justify-center gap-4 pt-3 border-t border-white/10">
                    <div className="w-14 h-14 rounded-full bg-gray-800" />
                    <div className="w-11 h-11 rounded-full bg-gray-800" />
                    <div className="w-14 h-14 rounded-full bg-gray-800" />
                  </div>
                </div>
              </div>
            )}

            {error && !loading && !movie && (
              <div className="text-gray-400 text-center bg-gray-900/90 p-8 rounded-3xl w-full border border-white/10 shadow-xl">
                <div className="text-4xl mb-4">🎬</div>
                <p>{error}</p>
                <div className="flex flex-col gap-3 mt-6">
                  <button
                    type="button"
                    onClick={handleDiscoverMore}
                    className="px-6 py-3 bg-gradient-to-r from-purple-600 to-pink-600 text-white font-bold rounded-xl shadow-lg hover:shadow-purple-500/50 transition-all"
                  >
                    Загрузить ещё фильмов
                  </button>
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="text-purple-400 hover:text-purple-300 font-medium underline"
                  >
                    Сбросить фильтры
                  </button>
                </div>
              </div>
            )}

            {!loading && movie && (
              <MovieCard
                movie={movie}
                onSwipe={handleSwipe}
                onUndo={handleUndo}
                canUndo={canUndo}
                disabled={isSwiping}
              />
            )}
          </div>

          {/* Right Column (Desktop Only): Sticky Filters Panel */}
          <div className="hidden lg:block lg:sticky lg:top-4">
            <FiltersPanel {...filterPanelProps} />
          </div>
        </div>
      )}
    </div>
  );
}
