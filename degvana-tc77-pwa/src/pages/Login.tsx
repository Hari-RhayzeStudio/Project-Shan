import React, { useState } from 'react';

interface LoginProps {
  onLogin: (operatorId: string) => void;
}

const VALID_USERNAME = 'Kamraann';
const VALID_PASSWORD = 'Future2027';

export const Login: React.FC<LoginProps> = ({ onLogin }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (username.trim() !== VALID_USERNAME || password !== VALID_PASSWORD) {
      setError('Invalid username or password.');
      return;
    }

    onLogin(VALID_USERNAME);
  };

  return (
    <div className="card">
      <h2>Operator Login</h2>
      <p className="muted">Assignment 001 — Zebra TC77 Capture PWA</p>

      <form onSubmit={handleSubmit} className="stack">
        <label className="field">
          <span>Username</span>
          <input
            type="text"
            placeholder="Enter username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            required
          />
        </label>

        <label className="field">
          <span>Password</span>
          <input
            type="password"
            placeholder="Enter password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            required
          />
        </label>

        {error && <div className="alert error">{error}</div>}

        <button type="submit" className="btn primary">
          Login
        </button>
      </form>
    </div>
  );
};