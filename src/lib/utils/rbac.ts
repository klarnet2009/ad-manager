/**
 * RBAC (Role-Based Access Control) Utilities
 * Provides permission checking for API routes
 */

import { NextRequest, NextResponse } from 'next/server';
import { validateSession, extractTokenFromCookieValue } from '../services/auth.service';
import { RolePermissions, SessionConfig } from '../config';
import type { SessionUser } from '../types';

export type Permission = keyof typeof RolePermissions.admin;

/**
 * Get current user from request
 * Returns null if not authenticated
 *
 * The service account carries out the writes, so AD does not check the user's
 * own rights. A request that changes something therefore reads the account
 * again; a POST that only reads passes `checkAccount: false`.
 */
export async function getCurrentUser(
    request: NextRequest,
    { checkAccount = request.method !== 'GET' }: { checkAccount?: boolean } = {}
): Promise<SessionUser | null> {
    const sessionCookie = request.cookies.get(SessionConfig.cookieName);
    if (!sessionCookie) {
        return null;
    }

    // The cookie stores the raw JWT string; a JSON `{token,...}` wrapper is
    // accepted too. `extractTokenFromCookieValue` handles both shapes; trust
    // is established by the JWT signature check inside validateSession.
    const token = extractTokenFromCookieValue(sessionCookie.value);
    if (!token) {
        console.warn('[AUTH] Session cookie present but empty/unparseable — treating as unauthenticated');
        return null;
    }
    return validateSession(token, { checkAccount });
}

/**
 * Check if user has a specific permission
 */
export function hasPermission(user: SessionUser, permission: Permission): boolean {
    const rolePermissions = RolePermissions[user.role];
    return rolePermissions?.[permission] ?? false;
}

/**
 * Check if user has any of the specified permissions
 */
export function hasAnyPermission(user: SessionUser, permissions: Permission[]): boolean {
    return permissions.some(p => hasPermission(user, p));
}

/**
 * Check if user has all of the specified permissions
 */
export function hasAllPermissions(user: SessionUser, permissions: Permission[]): boolean {
    return permissions.every(p => hasPermission(user, p));
}

/**
 * Create a 403 Forbidden response
 */
export function forbiddenResponse(message = 'You do not have permission to perform this action'): NextResponse {
    return NextResponse.json({ error: message }, { status: 403 });
}

/**
 * Create a 401 Unauthorized response
 */
export function unauthorizedResponse(message = 'Authentication required'): NextResponse {
    return NextResponse.json({ error: message }, { status: 401 });
}

/**
 * Higher-order function to wrap API handlers with permission checks
 * Usage: export const POST = withPermission('canCreateUsers', handler)
 */
export function withPermission(
    permission: Permission,
    handler: (request: NextRequest, user: SessionUser, ...args: any[]) => Promise<NextResponse>
) {
    return async (request: NextRequest, ...args: any[]): Promise<NextResponse> => {
        const user = await getCurrentUser(request);

        if (!user) {
            return unauthorizedResponse();
        }

        if (!hasPermission(user, permission)) {
            console.warn(`[RBAC] User ${user.samAccountName} denied: missing ${permission}`);
            return forbiddenResponse();
        }

        return handler(request, user, ...args);
    };
}

/**
 * Require authentication without specific permission
 * Usage: export const GET = withAuth(handler)
 */
export function withAuth(
    handler: (request: NextRequest, user: SessionUser, ...args: any[]) => Promise<NextResponse>
) {
    return async (request: NextRequest, ...args: any[]): Promise<NextResponse> => {
        const user = await getCurrentUser(request);

        if (!user) {
            return unauthorizedResponse();
        }

        return handler(request, user, ...args);
    };
}
