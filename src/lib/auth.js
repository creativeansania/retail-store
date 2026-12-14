import jwt from 'jsonwebtoken';
import { supabaseServer } from './supabaseServer';

export const COOKIE_NAME = 'kss_pos_token';
const JWT_EXPIRY = '14d';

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

  const { data: user, error } = await supabaseServer
    .from('users')
    .select('id, name, email, role, outlet_id, token_version, is_active, outlet:outlets(*)')
    .eq('id', decoded.id)
    .single();

  if (error || !user || !user.is_active) {
    return { error: 'Akun tidak aktif atau tidak ditemukan.', status: 401 };
  }
  if ((user.token_version || 0) !== (decoded.token_version || 0)) {
    return { error: 'Password telah diubah. Silakan login ulang.', status: 401 };
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return { error: 'Anda tidak memiliki akses untuk fitur ini.', status: 403 };
  }

  return { user };
}
