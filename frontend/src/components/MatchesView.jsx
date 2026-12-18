import { ExternalLink, Film, Star, Users } from 'lucide-react';
import { formatCountries } from '../utils/countries';

export default function MatchesView({ matches, onBackToSwipe }) {
  if (!matches || matches.length === 0) {
    return (
      <div className="w-full max-w-sm bg-gray-800 border border-gray-700 rounded-2xl p-8 text-center shadow-xl">
        <div className="w-14 h-14 mx-auto mb-4 rounded-2xl bg-purple-500/15 text-purple-300 flex items-center justify-center">
          <Film className="w-7 h-7" />
        </div>
        <h2 className="text-lg font-bold text-white mb-2">Пока нет совпадений</h2>
        <p className="text-sm text-gray-400 mb-6">
          Продолжайте оценивать фильмы — взаимные лайки появятся здесь.
        </p>
        <button
          type="button"
          onClick={onBackToSwipe}
          className="px-6 py-3 bg-gradient-to-r from-purple-600 to-pink-600 text-white font-bold rounded-xl shadow-lg hover:shadow-purple-500/40 transition-all"
        >
          К подбору фильмов
        </button>
      </div>
    );
  }

  return (
    <div className="w-full max-w-sm lg:max-w-3xl grid grid-cols-1 lg:grid-cols-2 gap-3">
      {matches.map((item) => {
        const movie = item.movie;
        if (!movie) return null;
        const matchedWith = Array.isArray(item.matched_with) ? item.matched_with : [];
        const tmdbUrl = movie.tmdb_id
          ? `https://www.themoviedb.org/movie/${movie.tmdb_id}`
          : null;
        const kpQuery = movie.year ? `${movie.title} ${movie.year}` : movie.title;
        const kinopoiskUrl = `https://www.kinopoisk.ru/index.php?kp_query=${encodeURIComponent(kpQuery)}`;
        const countriesText = formatCountries(movie.countries, 2);

        return (
          <div
            key={movie.id}
            className="bg-gray-800 border border-gray-700 rounded-2xl p-3 flex gap-3 shadow-lg"
          >
            <div className="w-20 h-28 shrink-0 rounded-xl overflow-hidden bg-gray-900 flex items-center justify-center">
              {movie.poster_url ? (
                <img
                  src={movie.poster_url}
                  alt={movie.title}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Film className="w-6 h-6 text-gray-600" />
              )}
            </div>

            <div className="flex-1 min-w-0 flex flex-col justify-between">
              <div>
                <h3 className="font-bold text-white text-sm leading-snug line-clamp-2">
                  {movie.title}
                </h3>
                <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-gray-400">
                  {movie.year && <span>{movie.year}</span>}
                  {countriesText && <span className="truncate">{countriesText}</span>}
                  {movie.rating != null && movie.rating > 0 && (
                    <span className="inline-flex items-center gap-1 text-yellow-300 font-medium">
                      <Star className="w-3 h-3 fill-yellow-300 text-yellow-300" />
                      {Number(movie.rating).toFixed(1)}
                    </span>
                  )}
                </div>
                {movie.genres?.length > 0 && (
                  <p className="text-[11px] text-purple-300 mt-1 truncate">
                    {movie.genres.slice(0, 3).join(' • ')}
                  </p>
                )}
              </div>

              <div className="mt-2 pt-2 border-t border-gray-700/70 flex items-center justify-between gap-2 text-[11px]">
                <span className="inline-flex items-center gap-1 text-pink-300 truncate">
                  <Users className="w-3 h-3 shrink-0" />
                  {matchedWith.length > 0 ? matchedWith.join(', ') : 'Совпадение'}
                </span>

                <div className="flex items-center gap-2.5 shrink-0 text-gray-400">
                  {tmdbUrl && (
                    <a
                      href={tmdbUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 hover:text-purple-300 transition-colors"
                    >
                      TMDB <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  <a
                    href={kinopoiskUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 hover:text-purple-300 transition-colors"
                  >
                    КП <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
