import { useState, useEffect, useRef } from 'react';
import { createRoom, joinRoom } from '../api/client';

function extractInvitePin() {
  const hash = window.location.hash || '';
  const hashMatch = hash.match(/pin=(\d{4,8})/);
  if (hashMatch) {
    return hashMatch[1];
  }
  const params = new URLSearchParams(window.location.search);
  const queryPin = (params.get('pin') || '').trim();
  if (/^\d{4,8}$/.test(queryPin)) {
    return queryPin;
  }
  return '';
}

export default function LoginScreen({ onLogin }) {
  const inputRef = useRef(null);
  const [mode, setMode] = useState('create');
  const [pin, setPin] = useState('');
  const [username, setUsername] = useState('');
  const [inviteDetected, setInviteDetected] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const invitePin = extractInvitePin();
    if (invitePin) {
      setMode('join');
      setPin(invitePin);
      setInviteDetected(true);
      window.history.replaceState(null, '', window.location.pathname);
    }
    if (inputRef.current) {
      inputRef.current.focus();
    }
  }, []);

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setError('');
    if (nextMode === 'create') {
      setInviteDetected(false);
    }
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
      sessionStorage.setItem('room_pin', trimmedPin);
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
    <div className="min-h-screen bg-gray-950 bg-[radial-gradient(ellipse_at_top,_rgba(147,51,234,0.16),_transparent_55%),radial-gradient(ellipse_at_bottom_right,_rgba(219,39,119,0.10),_transparent_50%)] flex flex-col items-center justify-center px-4 py-10">
      <div className="bg-gray-900/90 backdrop-blur-sm p-8 rounded-3xl shadow-2xl max-w-sm w-full border border-white/10 text-center">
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

        {inviteDetected && mode === 'join' && (
          <div className="mb-4 px-3 py-2 rounded-xl bg-purple-500/15 border border-purple-500/30 text-purple-200 text-xs">
            ПИН-код подставлен из приглашения — введите имя
          </div>
        )}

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
                ? 'Создать и войти'
                : 'Войти в комнату'}
          </button>
        </form>
      </div>
    </div>
  );
}
