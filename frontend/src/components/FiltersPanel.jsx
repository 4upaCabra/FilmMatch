import { ChevronLeft, ChevronRight } from 'lucide-react';
import CountryMultiSelect from './CountryMultiSelect';

const POPULAR_GENRES = [
  'Боевик', 'Приключения', 'Мультфильм', 'Комедия', 'Криминал',
  'Драма', 'Фэнтези', 'Ужасы', 'Мелодрама', 'Фантастика', 'Триллер',
];

const RATING_OPTIONS = [
  { label: 'Любой', value: null },
  { label: '6+', value: 6 },
  { label: '7+', value: 7 },
  { label: '8+', value: 8 },
];

function formatYears(n) {
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (abs >= 11 && abs <= 19) return `${n} лет`;
  if (last === 1) return `${n} год`;
  if (last >= 2 && last <= 4) return `${n} года`;
  return `${n} лет`;
}

export default function FiltersPanel({
  pendingMaxAge,
  onChangeMaxAge,
  onAdjustMaxAge,
  pendingMinRating,
  onChangeMinRating,
  pendingGenre,
  onToggleGenre,
  pendingCountries,
  onChangeCountries,
  pendingCountriesMode,
  onChangeCountriesMode,
  effectiveFilters,
  partnerGenres,
  partnerCountries,
  partnerExcludedCountries,
  participants,
  hasPendingChanges,
  hasActiveOverrides,
  onApply,
  onReset,
  className = '',
}) {
  return (
    <div className={`w-full flex flex-col items-center space-y-3 ${className}`}>
      {/* Age Filter */}
      <div className="w-full bg-gray-800 p-4 rounded-xl border border-gray-700 shadow-md">
        <div className="flex items-center justify-between mb-3 text-gray-300">
          <div className="flex flex-col">
            <span className="text-sm font-medium">
              Свежесть <span className="text-purple-400 font-bold">{formatYears(pendingMaxAge)}</span>
            </span>
            {participants > 1 && effectiveFilters.max_age !== pendingMaxAge && (
              <span className="text-[11px] text-pink-300">
                общая: до {formatYears(effectiveFilters.max_age)}
              </span>
            )}
          </div>
          <div className="flex items-center bg-gray-900 rounded-lg p-1 border border-gray-700">
            <button
              type="button"
              onClick={() => onAdjustMaxAge(-1)}
              className="p-1 hover:text-purple-400 transition-colors"
              title="Уменьшить"
              aria-label="Уменьшить свежесть"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <div className="w-8 text-center text-xs font-bold text-gray-400">{pendingMaxAge}</div>
            <button
              type="button"
              onClick={() => onAdjustMaxAge(1)}
              className="p-1 hover:text-purple-400 transition-colors"
              title="Увеличить"
              aria-label="Увеличить свежесть"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
          </div>
        </div>
        <input
          type="range"
          min="1"
          max="40"
          value={pendingMaxAge}
          onChange={(e) => onChangeMaxAge(parseInt(e.target.value, 10))}
          className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-purple-600"
        />
      </div>

      {/* Min Rating Filter */}
      <div className="w-full bg-gray-800 p-3.5 rounded-xl border border-gray-700 shadow-md">
        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-col">
            <span className="text-xs font-medium text-gray-300">Минимальный рейтинг</span>
            {participants > 1 &&
              effectiveFilters.min_rating != null &&
              effectiveFilters.min_rating !== pendingMinRating && (
                <span className="text-[11px] text-pink-300">
                  общий: {effectiveFilters.min_rating}+
                </span>
              )}
          </div>
          <div className="flex items-center gap-1.5">
            {RATING_OPTIONS.map((opt) => {
              const active = pendingMinRating === opt.value;
              return (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => onChangeMinRating(opt.value)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition-all ${
                    active
                      ? 'bg-purple-600 border-purple-500 text-white shadow'
                      : 'bg-gray-900 border-gray-700 text-gray-400 hover:border-gray-500'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Country Filter */}
      <CountryMultiSelect
        selected={pendingCountries}
        mode={pendingCountriesMode}
        onChangeMode={onChangeCountriesMode}
        partnerCountries={partnerCountries}
        partnerExcludedCountries={partnerExcludedCountries}
        onChange={onChangeCountries}
      />

      {/* Genre Filter */}
      <div className="w-full bg-gray-800 p-3.5 rounded-xl border border-gray-700 shadow-md">
        <div className="flex items-center justify-between mb-2.5">
          <span className="text-xs font-medium text-gray-300">Жанры</span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => onToggleGenre('')}
            className={`px-3 py-1.5 rounded-full text-[11px] font-bold border transition-all ${
              pendingGenre.length === 0
                ? 'bg-purple-600 border-purple-500 text-white shadow-lg shadow-purple-500/30'
                : 'bg-gray-900 border-gray-700 text-gray-400 hover:border-gray-500'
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
                type="button"
                onClick={() => onToggleGenre(g)}
                className={`px-3 py-1.5 rounded-full text-[11px] font-bold border transition-all ${
                  isMine
                    ? 'bg-purple-600 border-purple-500 text-white shadow-lg shadow-purple-500/30'
                    : isPartner
                      ? 'bg-pink-600/30 border-pink-500 text-pink-200'
                      : 'bg-gray-900 border-gray-700 text-gray-400 hover:border-gray-500'
                }`}
              >
                {g}
              </button>
            );
          })}
        </div>
        {partnerGenres.length > 0 && (
          <p className="text-[11px] text-pink-300/80 mt-2">
            Розовым отмечены жанры других участников — они объединяются с вашими
          </p>
        )}
      </div>

      {/* Apply / Reset Filters */}
      <div className="w-full flex gap-2">
        <button
          type="button"
          onClick={onApply}
          disabled={!hasPendingChanges}
          className={`flex-1 py-3 rounded-xl font-bold text-sm transition-all ${
            hasPendingChanges
              ? 'bg-gradient-to-r from-purple-600 to-pink-600 text-white shadow-lg hover:shadow-purple-500/50 hover:scale-[1.01]'
              : 'bg-gray-700 text-gray-500 cursor-not-allowed'
          }`}
        >
          Применить фильтры
        </button>
        {hasActiveOverrides && (
          <button
            type="button"
            onClick={onReset}
            className="px-4 py-3 rounded-xl text-xs font-bold bg-gray-800 border border-gray-700 text-gray-300 hover:text-white hover:border-gray-500 transition-colors"
          >
            Сбросить все
          </button>
        )}
      </div>
    </div>
  );
}
