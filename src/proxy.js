import { NextResponse } from 'next/server';
import { COOKIE_NAME, verifyToken } from '@/lib/auth';

export function proxy(request) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith('/api/') || pathname.startsWith('/_next/') || pathname.startsWith('/favicon')) {
    return NextResponse.next();
  }

  const token = request.cookies.get(COOKIE_NAME)?.value;
  const decoded = token ? verifyToken(token) : null;

  if (pathname === '/login') {
    if (decoded) return NextResponse.redirect(new URL('/', request.url));
    const res = NextResponse.next();
    if (token && !decoded) res.cookies.delete(COOKIE_NAME);
    return res;
  }

  if (!decoded) {
    const res = NextResponse.redirect(new URL('/login', request.url));
    if (token) res.cookies.delete(COOKIE_NAME);
    return res;
  }

  if (pathname.startsWith('/admin') && decoded.role !== 'super_admin') {
    return NextResponse.redirect(new URL('/', request.url));
  }

  const managerOnlyPaths = ['/inventory', '/purchases', '/transfers', '/reports'];
  if (
    decoded.role === 'cashier' &&
    managerOnlyPaths.some((p) => pathname === p || pathname.startsWith(`${p}/`))
  ) {
    return NextResponse.redirect(new URL('/', request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/', '/login', '/inventory/:path*', '/purchases/:path*', '/orders/:path*', '/customers/:path*', '/cash/:path*', '/transfers/:path*', '/reports/:path*', '/admin/:path*']
};
