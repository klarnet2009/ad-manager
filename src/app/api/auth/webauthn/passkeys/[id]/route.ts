import { NextRequest, NextResponse } from 'next/server';
import { deletePasskey, getPasskeyById, renamePasskey } from '@/lib/db/sqlite';
import { withCSRFValidation } from '@/lib/utils/csrf';
import { auditActor, logAuditEvent } from '@/lib/services/audit.service';
import { getSafeErrorMessage } from '@/lib/utils/error-handler';
import { passkeyRenameBodySchema } from '@/lib/utils/input-validator';
import { ownsPasskey, requireSession } from '../../session';

export const DELETE = withCSRFValidation(async (
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) => {
  try {
    const session = await requireSession(request);
    if (session instanceof NextResponse) return session;
    const { user } = session;

    const { id } = await params;

    // A user may delete only their own passkeys. Anyone else's is answered
    // with 404 (not 403), so its existence is unobservable.
    const passkey = getPasskeyById(id);
    if (!passkey || !ownsPasskey(session, passkey)) {
      return NextResponse.json({ error: 'Passkey not found' }, { status: 404 });
    }

    // Delete the passkey
    deletePasskey(id);

    // Passkey deletion is a credential lifecycle event, so audit it.
    // TODO: add a dedicated 'passkey_deleted' AuditAction. Until then, log it
    // as the closest existing action.
    try {
      await logAuditEvent('user_modified', 'user', user.displayName, auditActor(user), {
        details: `Passkey deleted: ${id.substring(0, 12)}…`,
        severity: 'warning',
      });
    } catch (auditErr) {
      console.error('[Passkey DELETE] Audit log failed:', auditErr);
    }

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Delete Passkey Error:', error);
    return NextResponse.json(
      { error: getSafeErrorMessage(error, 'Delete passkey') },
      { status: 500 }
    );
  }
});

export const PATCH = withCSRFValidation(async (
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) => {
  try {
    const session = await requireSession(request);
    if (session instanceof NextResponse) return session;

    const { id } = await params;
    const passkey = getPasskeyById(id);
    if (!passkey || !ownsPasskey(session, passkey)) {
      return NextResponse.json({ error: 'Passkey not found' }, { status: 404 });
    }

    const body = passkeyRenameBodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) {
      return NextResponse.json({ error: 'Enter a name of 1 to 128 characters' }, { status: 400 });
    }

    renamePasskey(id, body.data.name);
    await logAuditEvent('user_modified', 'user', session.user.displayName, auditActor(session.user), {
      details: `Passkey renamed: ${id.substring(0, 12)}…`,
      severity: 'info',
    }).catch((auditErr) => console.error('[Passkey PATCH] Audit log failed:', auditErr));

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Rename Passkey Error:', error);
    return NextResponse.json(
      { error: getSafeErrorMessage(error, 'Rename passkey') },
      { status: 500 }
    );
  }
});
