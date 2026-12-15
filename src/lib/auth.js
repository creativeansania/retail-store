import jwt from 'jsonwebtoken';
import { supabaseServer } from './supabaseServer';

export const COOKIE_NAME = 'kss_pos_token';
const JWT_EXPIRY = '14d';

// Short-TTL in-memory cache so parallel API calls on the same page don't hit Supabase `users` 4x per click
const AUTH_CACHE_TTL_MS = 30_000;
const userCache = new Map();

export function invalidateUserCache(userId = null) {
  if (userId) {
    userCache.delete(Number(userId));
  } else {
    userCache.clear();
  }
}

function getSecret() {
  const s = process.env.JWT_SECRET;
  if (!s) throw new Error('JWT_SECRET belum dikonfigurasi.');
  return s;
}

export function signToken(user) {
  return jwt.sign(
    {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      outlet_id: user.outlet_id || null,
      token_version: user.token_version || 0
    },
    getSecret(),
    { expiresIn: JWT_EXPIRY }
  );
}

export function verifyToken(token) {
  try {
    return jwt.verify(token, getSecret());
  } catch {
    return null;
  }
}

export function canViewCost(user) {
  return user?.role === 'super_admin';
}

export function resolveOutletId(user, requestedOutletId) {
  if (user?.role === 'super_admin' && requestedOutletId) {
    return Number(requestedOutletId);
  }
  return user?.outlet_id ? Number(user.outlet_id) : null;
}

export async function authenticateRequest(req, allowedRoles = null) {
  const token = req.cookies.get(COOKIE_NAME)?.value;
  if (!token) {
    return { error: 'Sesi tidak ditemukan. Silakan login kembali.', status: 401 };
  }
  const decoded = verifyToken(token);
  if (!decoded) {
    return { error: 'Sesi sudah berakhir. Silakan login kembali.', status: 401 };
  }

  const uid = Number(decoded.id);
  const now = Date.now();
  const cached = userCache.get(uid);
  let user = null;

  if (cached && cached.expiresAt > now) {
    user = cached.user;
  } else {
    const { data, error } = await supabaseServer
      .from('users')
      .select('id, name, email, role, outlet_id, token_version, is_active, outlet:outlets(*)')
      .eq('id', uid)
      .single();

    if (error || !data) {
      userCache.delete(uid);
      return { error: 'Akun tidak aktif atau tidak ditemukan.', status: 401 };
    }
    user = data;
    userCache.set(uid, { user, expiresAt: now + AUTH_CACHE_TTL_MS });
  }

  if (!user || !user.is_active) {
    userCache.delete(uid);
    return { error: 'Akun tidak aktif atau tidak ditemukan.', status: 401 };
  }
  if ((user.token_version || 0) !== (decoded.token_version || 0)) {
    userCache.delete(uid);
    return { error: 'Password telah diubah. Silakan login ulang.', status: 401 };
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return { error: 'Anda tidak memiliki akses untuk fitur ini.', status: 403 };
  }

  return { user };
}
