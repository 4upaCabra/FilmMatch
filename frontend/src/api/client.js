import axios from 'axios';

const api = axios.create({
  baseURL: '/api',
});

// Добавляем токен к запросам
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Сбрасываем протухшую сессию при 401 (например, после пересоздания БД)
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401 && !error.config?.url?.startsWith('/rooms')) {
      localStorage.removeItem('token');
      localStorage.removeItem('movie_matcher_user');
      sessionStorage.removeItem('room_pin');
      window.dispatchEvent(new Event('auth:unauthorized'));
    }
    return Promise.reject(error);
  }
);

export const createRoom = async (username, pin) => {
  const response = await api.post('/rooms', { username, pin });
  return response.data;
};

export const joinRoom = async (pin, username) => {
  const response = await api.post('/rooms/join', {
    pin,
    username,
  });
  return response.data;
};

export const getNextMovie = async (maxAge, genre, minRating, country, excludeCountry) => {
  const params = {};
  if (maxAge != null) params.max_age = maxAge;
  if (Array.isArray(genre) ? genre.length > 0 : genre != null) {
    params.genre = genre;
  }
  if (minRating != null) params.min_rating = minRating;
  if (Array.isArray(country) ? country.length > 0 : country != null) {
    params.country = country;
  }
  if (Array.isArray(excludeCountry) ? excludeCountry.length > 0 : excludeCountry != null) {
    params.exclude_country = excludeCountry;
  }
  const response = await api.get('/movies/next', {
    params,
    paramsSerializer: {
      indexes: null,
    },
  });
  return response.data;
};

export const swipeMovie = async (movieId, isLiked) => {
  const response = await api.post('/swipe', {
    movie_id: movieId,
    is_liked: isLiked,
  });
  return response.data;
};

export const undoLastSwipe = async () => {
  const response = await api.delete('/swipes/last');
  return response.data;
};

export const getMatches = async () => {
  const response = await api.get('/matches');
  return response.data;
};

export const getRoomState = async () => {
  const response = await api.get('/room/state');
  return response.data;
};

export const getFilters = async () => {
  const response = await api.get('/filters');
  return response.data;
};

export const updateMyFilters = async (
  maxAge,
  genres,
  minRating = null,
  countries = [],
  countriesMode = 'include'
) => {
  const response = await api.put('/users/me/filters', {
    max_age: maxAge,
    genres,
    min_rating: minRating ?? null,
    countries: countries ?? [],
    countries_mode: countriesMode === 'exclude' ? 'exclude' : 'include',
  });
  return response.data;
};

export const clearUserSwipes = async () => {
  const response = await api.delete('/users/me/swipes');
  return response.data;
};

export const discoverMovies = async (options = {}) => {
  const params = {};
  if (typeof options === 'number') {
    params.page = options;
  } else {
    if (options.page != null) params.page = options.page;
    if (options.pages != null) params.pages = options.pages;
    const maxAge = options.maxAge ?? options.max_age;
    if (maxAge != null) params.max_age = maxAge;
    if (options.genre != null) params.genre = options.genre;
    const minRating = options.minRating ?? options.min_rating;
    if (minRating != null) params.min_rating = minRating;
    if (options.country != null) params.country = options.country;
  }
  const response = await api.post('/movies/discover', null, {
    params,
    paramsSerializer: {
      indexes: null,
    },
  });
  return response.data;
};

export const getActiveUsers = async () => {
  const response = await api.get('/users/active');
  return response.data;
};

export const deleteCurrentUser = async () => {
  const response = await api.delete('/users/me');
  return response.data;
};

export default api;
