import React, { useState, useEffect, useRef } from 'react';
import { createRoom, joinRoom } from '../api/client';

export default function LoginScreen({ onLogin }) {
  const inputRef = useRef(null);
  const [mode, setMode] = useState('create');
  const [pin, setPin] = useState('');
  const [username, setUsername] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.focus();
    }
  }, []);

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setError('');
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmedName = username.trim();
    const trimmedPin = pin.trim();

    if (!trimmedName) return;
    if (!/^\d{4,8}$/.test(trimmedPin)) {
      setError('ПИН-код должен состоять из 4–8 цифр.');
      return;
    }

    setLoading(true);
    setError('');
    try {
      const data =
        mode === 'create'
          ? await createRoom(trimmedName, trimmedPin)
          : await joinRoom(trimmedPin, trimmedName);

      localStorage.setItem('token', data.access_token);
      onLogin({
        id: data.user_id,
        username: data.username,
        room_id: data.room_id,
        room_code: data.room_code,
      });
    } catch (err) {
      const detail = err.response?.data?.detail;
      if (typeof detail === 'string' && detail) {
        setError(detail);
      } else {
        setError('Не удалось войти. Проверьте имя (до 10 символов) и ПИН-код (4–8 цифр).');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-gray-900 flex flex-col items-center justify-center px-4 py-10">
      <div className="bg-gray-800 p-8 rounded-3xl shadow-2xl max-w-sm w-full border border-gray-700 text-center">
        <h1 className="text-4xl font-black text-transparent bg-clip-text bg-gradient-to-r from-purple-400 to-pink-600 mb-2">
          FilmMatch
        </h1>
        <p className="text-gray-400 mb-6 font-medium">Кто сегодня выбирает кино?</p>

        <div className="grid grid-cols-2 gap-2 bg-gray-900 p-1 rounded-2xl border border-gray-700 mb-6">
          <button
            type="button"
            onClick={() => switchMode('create')}
            className={`py-2.5 px-3 rounded-xl text-xs font-bold transition-all ${
              mode === 'create'
                ? 'bg-gradient-to-r from-purple-600 to-pink-600 text-white shadow'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            Создать комнату
          </button>
          <button
            type="button"
            onClick={() => switchMode('join')}
            className={`py-2.5 px-3 rounded-xl text-xs font-bold transition-all ${
              mode === 'join'
                ? 'bg-gradient-to-r from-purple-600 to-pink-600 text-white shadow'
                : 'text-gray-400 hover:text-white'
            }`}
          >
            Войти по ПИН
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <input
            ref={inputRef}
            type="text"
            placeholder="Ваше имя (до 10 символов)"
            maxLength={10}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="w-full bg-gray-900 border border-gray-700 rounded-2xl py-3.5 px-5 text-white text-base focus:outline-none focus:border-purple-500 transition-colors"
            required
            autoComplete="off"
            autoCorrect="off"
            spellCheck="false"
          />

          <input
            type="password"
            inputMode="numeric"
            placeholder="ПИН-код (4–8 цифр)"
            maxLength={8}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            className="w-full bg-gray-900 border border-gray-700 rounded-2xl py-3.5 px-5 text-white text-base tracking-widest focus:outline-none focus:border-purple-500 transition-colors"
            required
            autoComplete="off"
          />

          {error && <p className="text-red-400 text-sm">{error}</p>}

          <button
            type="submit"
            disabled={loading || !username.trim() || !pin.trim()}
            className="w-full py-4 bg-gradient-to-r from-purple-600 to-pink-600 text-white font-bold rounded-2xl shadow-lg hover:shadow-purple-500/50 transition-all transform hover:scale-[1.02] active:scale-[0.98] disabled:opacity-50"
          >
            {loading
              ? 'Подключение...'
              : mode === 'create'
                ? 'СОЗДАТЬ И ВОЙТИ'
                : 'ВОЙТИ В КОМНАТУ'}
          </button>
        </form>
      </div>
    </div>
  );
}
