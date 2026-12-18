import { useState, useEffect, useCallback } from 'react';
import SwipeScreen from './components/SwipeScreen';
import LoginScreen from './components/LoginScreen';
import { deleteCurrentUser } from './api/client';

function App() {
  const [user, setUser] = useState(null);

  const handleLogout = useCallback(() => {
    setUser(null);
    localStorage.removeItem('movie_matcher_user');
    localStorage.removeItem('token');
    sessionStorage.removeItem('room_pin');
  }, []);

  useEffect(() => {
    const savedUser = localStorage.getItem('movie_matcher_user');
    const token = localStorage.getItem('token');
    if (savedUser && token) {
      try {
        const parsed = JSON.parse(savedUser);
        if (parsed?.id && parsed?.room_id && parsed?.room_code) {
          setUser(parsed);
        } else {
          handleLogout();
        }
      } catch {
        handleLogout();
      }
    }

    window.addEventListener('auth:unauthorized', handleLogout);
    return () => window.removeEventListener('auth:unauthorized', handleLogout);
  }, [handleLogout]);

  const handleLogin = (newUser) => {
    setUser(newUser);
    localStorage.setItem('movie_matcher_user', JSON.stringify(newUser));
  };

  const handleEndSession = async () => {
    if (!window.confirm(`Завершить сессию пользователя ${user.username}? Вся история ваших оценок будет удалена.`)) {
      return;
    }
    try {
      await deleteCurrentUser();
      localStorage.removeItem(`seen_matches_${user.room_id}_${user.id}`);
      handleLogout();
    } catch (err) {
      console.error('Failed to delete user', err);
      alert('Не удалось завершить сессию');
    }
  };

  if (!user) {
    return <LoginScreen onLogin={handleLogin} />;
  }

  return (
    <SwipeScreen
      user={user}
      onLogout={handleLogout}
      onEndSession={handleEndSession}
    />
  );
}

export default App;
