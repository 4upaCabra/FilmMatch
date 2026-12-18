export const COUNTRIES = [
  { code: 'RU', name: 'Россия', aliases: ['russia', 'рф'] },
  { code: 'US', name: 'США', aliases: ['usa', 'united states', 'америка', 'штаты'] },
  { code: 'GB', name: 'Великобритания', aliases: ['uk', 'england', 'britain', 'англия', 'британия'] },
  { code: 'FR', name: 'Франция', aliases: ['france'] },
  { code: 'KR', name: 'Южная Корея', aliases: ['korea', 'south korea', 'корея'] },
  { code: 'JP', name: 'Япония', aliases: ['japan'] },
  { code: 'DE', name: 'Германия', aliases: ['germany', 'фрг'] },
  { code: 'IT', name: 'Италия', aliases: ['italy'] },
  { code: 'ES', name: 'Испания', aliases: ['spain'] },
  { code: 'CA', name: 'Канада', aliases: ['canada'] },
  { code: 'SU', name: 'СССР', aliases: ['ussr', 'советский союз'] },
  { code: 'IN', name: 'Индия', aliases: ['india'] },
  { code: 'CN', name: 'Китай', aliases: ['china', 'кнр'] },
  { code: 'AU', name: 'Австралия', aliases: ['australia'] },
  { code: 'SE', name: 'Швеция', aliases: ['sweden'] },
  { code: 'DK', name: 'Дания', aliases: ['denmark'] },
  { code: 'NO', name: 'Норвегия', aliases: ['norway'] },
  { code: 'FI', name: 'Финляндия', aliases: ['finland'] },
  { code: 'PL', name: 'Польша', aliases: ['poland'] },
  { code: 'CZ', name: 'Чехия', aliases: ['czech', 'czechia'] },
  { code: 'TR', name: 'Турция', aliases: ['turkey', 'turkiye'] },
  { code: 'BR', name: 'Бразилия', aliases: ['brazil'] },
  { code: 'MX', name: 'Мексика', aliases: ['mexico'] },
  { code: 'AR', name: 'Аргентина', aliases: ['argentina'] },
  { code: 'IE', name: 'Ирландия', aliases: ['ireland'] },
  { code: 'BE', name: 'Бельгия', aliases: ['belgium'] },
  { code: 'NL', name: 'Нидерланды', aliases: ['netherlands', 'holland', 'голландия'] },
  { code: 'CH', name: 'Швейцария', aliases: ['switzerland'] },
  { code: 'AT', name: 'Австрия', aliases: ['austria'] },
  { code: 'HK', name: 'Гонконг', aliases: ['hong kong'] },
  { code: 'TW', name: 'Тайвань', aliases: ['taiwan'] },
  { code: 'NZ', name: 'Новая Зеландия', aliases: ['new zealand'] },
  { code: 'UA', name: 'Украина', aliases: ['ukraine'] },
  { code: 'BY', name: 'Беларусь', aliases: ['belarus', 'белоруссия'] },
  { code: 'KZ', name: 'Казахстан', aliases: ['kazakhstan'] },
  { code: 'GE', name: 'Грузия', aliases: ['georgia'] },
  { code: 'AM', name: 'Армения', aliases: ['armenia'] },
  { code: 'IL', name: 'Израиль', aliases: ['israel'] },
  { code: 'IR', name: 'Иран', aliases: ['iran'] },
  { code: 'TH', name: 'Таиланд', aliases: ['thailand'] },
  { code: 'ID', name: 'Индонезия', aliases: ['indonesia'] },
  { code: 'VN', name: 'Вьетнам', aliases: ['vietnam'] },
  { code: 'PH', name: 'Филиппины', aliases: ['philippines'] },
  { code: 'GR', name: 'Греция', aliases: ['greece'] },
  { code: 'PT', name: 'Португалия', aliases: ['portugal'] },
  { code: 'HU', name: 'Венгрия', aliases: ['hungary'] },
  { code: 'RO', name: 'Румыния', aliases: ['romania'] },
  { code: 'RS', name: 'Сербия', aliases: ['serbia'] },
  { code: 'HR', name: 'Хорватия', aliases: ['croatia'] },
  { code: 'IS', name: 'Исландия', aliases: ['iceland'] },
  { code: 'ZA', name: 'ЮАР', aliases: ['south africa'] },
  { code: 'CL', name: 'Чили', aliases: ['chile'] },
  { code: 'CO', name: 'Колумбия', aliases: ['colombia'] },
  { code: 'AE', name: 'ОАЭ', aliases: ['uae', 'emirates', 'эмираты'] },
  { code: 'EG', name: 'Египет', aliases: ['egypt'] },
  { code: 'MY', name: 'Малайзия', aliases: ['malaysia'] },
  { code: 'SG', name: 'Сингапур', aliases: ['singapore'] },
  { code: 'BG', name: 'Болгария', aliases: ['bulgaria'] },
  { code: 'SK', name: 'Словакия', aliases: ['slovakia'] },
  { code: 'SI', name: 'Словения', aliases: ['slovenia'] },
  { code: 'LT', name: 'Литва', aliases: ['lithuania'] },
  { code: 'LV', name: 'Латвия', aliases: ['latvia'] },
  { code: 'EE', name: 'Эстония', aliases: ['estonia'] },
  { code: 'AZ', name: 'Азербайджан', aliases: ['azerbaijan'] },
  { code: 'UZ', name: 'Узбекистан', aliases: ['uzbekistan'] },
  { code: 'PE', name: 'Перу', aliases: ['peru'] },
  { code: 'UY', name: 'Уругвай', aliases: ['uruguay'] },
  { code: 'MA', name: 'Марокко', aliases: ['morocco'] },
  { code: 'NG', name: 'Нигерия', aliases: ['nigeria'] },
  { code: 'SA', name: 'Саудовская Аравия', aliases: ['saudi arabia'] },
  { code: 'LU', name: 'Люксембург', aliases: ['luxembourg'] },
  { code: 'CY', name: 'Кипр', aliases: ['cyprus'] },
  { code: 'MT', name: 'Мальта', aliases: ['malta'] },
  { code: 'CU', name: 'Куба', aliases: ['cuba'] },
];

const COUNTRY_NAME_MAP = new Map(COUNTRIES.map((c) => [c.code, c.name]));

let regionDisplayNames = null;
try {
  if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
    regionDisplayNames = new Intl.DisplayNames(['ru'], { type: 'region' });
  }
} catch {
  regionDisplayNames = null;
}

export function getCountryName(code) {
  if (!code) return '';
  const upper = String(code).trim().toUpperCase();
  const mapped = COUNTRY_NAME_MAP.get(upper);
  if (mapped) return mapped;
  if (regionDisplayNames) {
    try {
      const intlName = regionDisplayNames.of(upper);
      if (intlName && intlName !== upper) return intlName;
    } catch {
      // ignore invalid region code
    }
  }
  return upper;
}

export function formatCountries(codes, limit = 3) {
  if (!Array.isArray(codes) || codes.length === 0) return '';
  const names = [];
  const seen = new Set();
  for (const code of codes) {
    const name = getCountryName(code);
    if (name && !seen.has(name)) {
      seen.add(name);
      names.push(name);
    }
  }
  if (names.length === 0) return '';
  const shown = names.slice(0, limit);
  const extra = names.length - shown.length;
  return extra > 0 ? `${shown.join(', ')} +${extra}` : shown.join(', ');
}

export function searchCountries(query) {
  const q = (query || '').trim().toLowerCase();
  if (!q) return COUNTRIES;

  const prefixMatches = [];
  const substringMatches = [];

  for (const country of COUNTRIES) {
    const nameLower = country.name.toLowerCase();
    const codeLower = country.code.toLowerCase();
    const aliases = country.aliases || [];

    const isPrefix =
      nameLower.startsWith(q) ||
      codeLower.startsWith(q) ||
      aliases.some((a) => a.startsWith(q));

    if (isPrefix) {
      prefixMatches.push(country);
    } else if (
      nameLower.includes(q) ||
      codeLower.includes(q) ||
      aliases.some((a) => a.includes(q))
    ) {
      substringMatches.push(country);
    }
  }

  return [...prefixMatches, ...substringMatches];
}
