// Authentication API client.
const BASE = '/api/auth';

export const authService = {
  // Authenticates user with username/password.
  login: (username: string, password: string) =>
    fetch(`${BASE}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ username, password }),
    }).then((res) => {
      if (!res.ok) throw new Error('Login credentials not valid');
      return res.json();
    }),

  // Clears authentication cookie.
  logout: () =>
    fetch(`${BASE}/logout`, {
      method: 'POST',
      credentials: 'include',
    }).then((res) => res.json()),
  
};