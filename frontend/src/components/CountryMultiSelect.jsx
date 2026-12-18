import { useState, useEffect, useRef } from 'react';
import { Check, ChevronDown, Globe, Search, X } from 'lucide-react';
import { getCountryName, searchCountries } from '../utils/countries';

export default function CountryMultiSelect({
  selected = [],
  mode = 'include',
  onChangeMode,
  partnerCountries = [],
  partnerExcludedCountries = [],
  onChange,
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    const handleOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, []);

  const isExclude = mode === 'exclude';
  const normalizedSelected = selected.map((c) => c.toUpperCase());

  const visiblePartnerInclude = partnerCountries
    .map((c) => c.toUpperCase())
    .filter((c) => isExclude || !normalizedSelected.includes(c));

  const visiblePartnerExclude = partnerExcludedCountries
    .map((c) => c.toUpperCase())
    .filter((c) => !isExclude || !normalizedSelected.includes(c));

  const filtered = searchCountries(query);

  const toggleCode = (code) => {
    const upper = code.toUpperCase();
    const next = normalizedSelected.includes(upper)
      ? normalizedSelected.filter((item) => item !== upper)
      : [...normalizedSelected, upper];
    onChange(next);
    if (query.trim()) {
      setQuery('');
    }
    inputRef.current?.focus();
  };

  const removeCode = (code) => {
    const upper = code.toUpperCase();
    onChange(normalizedSelected.filter((item) => item !== upper));
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      setOpen(false);
      inputRef.current?.blur();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (!open) {
        setOpen(true);
      } else if (filtered.length > 0) {
        toggleCode(filtered[0].code);
      }
    }
  };

  const hasChips =
    normalizedSelected.length > 0 ||
    visiblePartnerInclude.length > 0 ||
    visiblePartnerExclude.length > 0;

  return (
    <div
      ref={containerRef}
      className="w-full bg-gray-800 p-3.5 rounded-xl border border-gray-700 shadow-md relative"
    >
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-300">
          <Globe className={`w-3.5 h-3.5 ${isExclude ? 'text-red-400' : 'text-purple-400'}`} />
          Страна
        </span>

        <div className="flex items-center gap-1.5">
          {normalizedSelected.length > 0 && (
            <button
              type="button"
              onClick={() => onChange([])}
              className="text-[11px] font-semibold text-gray-400 hover:text-white transition-colors mr-1"
            >
              Очистить
            </button>
          )}
          <div className="inline-flex bg-gray-900 p-0.5 rounded-lg border border-gray-700">
            <button
              type="button"
              onClick={() => onChangeMode?.('include')}
              className={`px-2 py-0.5 rounded-md text-[11px] font-bold transition-colors ${
                !isExclude
                  ? 'bg-purple-600 text-white shadow'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              Включить
            </button>
            <button
              type="button"
              onClick={() => onChangeMode?.('exclude')}
              className={`px-2 py-0.5 rounded-md text-[11px] font-bold transition-colors ${
                isExclude
                  ? 'bg-red-600/80 text-white shadow'
                  : 'text-gray-400 hover:text-white'
              }`}
            >
              Исключить
            </button>
          </div>
        </div>
      </div>

      {hasChips && (
        <div className="flex flex-wrap gap-1.5 mb-2.5">
          {normalizedSelected.map((code) => (
            <span
              key={code}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                isExclude
                  ? 'bg-red-500/20 border-red-500/60 text-red-200'
                  : 'bg-purple-600/30 border-purple-500 text-purple-100'
              }`}
            >
              {isExclude ? `− ${getCountryName(code)}` : getCountryName(code)}
              <button
                type="button"
                onClick={() => removeCode(code)}
                aria-label={`Убрать ${getCountryName(code)}`}
                className={
                  isExclude
                    ? 'text-red-200 hover:text-white transition-colors'
                    : 'text-purple-200 hover:text-white transition-colors'
                }
              >
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
          {visiblePartnerInclude.map((code) => (
            <span
              key={`partner-inc-${code}`}
              className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold bg-pink-600/30 border border-pink-500 text-pink-200"
              title="Включено участником комнаты"
            >
              {getCountryName(code)}
            </span>
          ))}
          {visiblePartnerExclude.map((code) => (
            <span
              key={`partner-exc-${code}`}
              className="inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold bg-red-950/50 border border-dashed border-red-500/50 text-red-200"
              title="Исключено участником комнаты"
            >
              кроме: {getCountryName(code)}
            </span>
          ))}
        </div>
      )}

      <div
        className={`relative flex items-center bg-gray-900 border border-gray-700 rounded-xl transition-colors ${
          isExclude ? 'focus-within:border-red-500/80' : 'focus-within:border-purple-500'
        }`}
      >
        <Search className="w-4 h-4 text-gray-400 ml-3 shrink-0 pointer-events-none" />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
          }}
          onKeyDown={handleKeyDown}
          placeholder={
            isExclude ? 'Выберите страны для исключения...' : 'Выберите или введите страну...'
          }
          aria-label="Поиск страны"
          autoComplete="off"
          className="w-full bg-transparent py-2.5 pl-2 pr-14 text-xs text-white placeholder-gray-500 focus:outline-none"
        />
        <div className="absolute right-2 flex items-center gap-1">
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              aria-label="Очистить поиск"
              className="p-1 text-gray-400 hover:text-white transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setOpen((prev) => !prev);
              if (!open) inputRef.current?.focus();
            }}
            aria-label={open ? 'Скрыть список стран' : 'Показать список стран'}
            className="p-1 text-gray-400 hover:text-white transition-colors"
          >
            <ChevronDown
              className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`}
            />
          </button>
        </div>
      </div>

      {(visiblePartnerInclude.length > 0 || visiblePartnerExclude.length > 0) && (
        <p className="text-[11px] text-pink-300/80 mt-1.5">
          {visiblePartnerExclude.length > 0
            ? 'Учитываются страны и исключения других участников'
            : 'Розовым отмечены страны других участников'}
        </p>
      )}

      {open && (
        <div className="absolute left-0 right-0 mt-1.5 z-30 bg-gray-900 border border-gray-700 rounded-xl shadow-2xl max-h-56 overflow-y-auto py-1">
          {filtered.length === 0 ? (
            <div className="px-3 py-3 text-xs text-gray-400 text-center">
              Страна не найдена
            </div>
          ) : (
            filtered.map((country) => {
              const isSelected = normalizedSelected.includes(country.code);
              return (
                <button
                  key={country.code}
                  type="button"
                  onClick={() => toggleCode(country.code)}
                  className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors ${
                    isSelected
                      ? isExclude
                        ? 'bg-red-600/20 text-red-200 font-semibold'
                        : 'bg-purple-600/20 text-purple-200 font-semibold'
                      : 'text-gray-200 hover:bg-gray-800'
                  }`}
                >
                  <span className="truncate">{country.name}</span>
                  <span className="flex items-center gap-2 shrink-0">
                    <span className="text-[10px] font-mono text-gray-500">
                      {country.code}
                    </span>
                    {isSelected && (
                      <Check
                        className={`w-3.5 h-3.5 ${
                          isExclude ? 'text-red-400' : 'text-purple-400'
                        }`}
                      />
                    )}
                  </span>
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
