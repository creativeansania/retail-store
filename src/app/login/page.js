'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { LogIn, Store } from 'lucide-react';
import { useSession } from '@/components/SessionProvider';

export default function LoginPage() {
  const router = useRouter();
  const { refreshSession } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password })
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Login gagal.');
        setLoading(false);
        return;
      }
      await refreshSession();
      router.replace('/');
      router.refresh();
    } catch {
      setError('Gagal terhubung ke server.');
      setLoading(false);
    }
  }

  return (
    <div className="pos-login-shell">
      <div className="pos-login-card">
        <div style={{ textAlign: 'center', marginBottom: 22 }}>
          <div
            style={{
              width: 54,
              height: 54,
              borderRadius: 14,
              background: '#714B67',
              color: '#FFF',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              marginBottom: 10
            }}
          >
            <Store size={28} />
          </div>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>KSS RETAIL STORE</h1>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748B' }}>
            Fabric Point of Sale &amp; Inventory
          </p>
        </div>

        {error && (
          <div style={{ background: '#FEE2E2', color: '#B91C1C', padding: '9px 12px', borderRadius: 8, fontSize: 13, fontWeight: 600, marginBottom: 14 }}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
          <div>
            <label className="pos-label">Email Akun</label>
            <input
              type="email"
              className="pos-input"
              placeholder="admin@kssretail.id"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoFocus
            />
          </div>
          <div>
            <label className="pos-label">Password</label>
            <input
              type="password"
              className="pos-input"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
          <button type="submit" disabled={loading} className="pos-btn pos-btn-primary" style={{ height: 42, fontSize: 14 }}>
            <LogIn size={16} />
            {loading ? 'Memproses...' : 'Masuk ke Kasir'}
          </button>
        </form>
      </div>
    </div>
  );
}
