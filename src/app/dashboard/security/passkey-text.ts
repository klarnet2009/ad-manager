import type { Passkey } from '@/lib/query/use-passkeys';

export type PasskeyKind = 'key' | 'phone' | 'synced' | 'device';

export const KIND_LABELS: Record<PasskeyKind, string> = {
  key: 'Security key',
  phone: 'Phone',
  synced: 'Synced between devices',
  device: 'On one device',
};

function transportsOf({ transports }: Pick<Passkey, 'transports'>): string[] {
  try {
    const list: unknown = JSON.parse(transports ?? '[]');
    return Array.isArray(list) ? list.map(String) : [];
  } catch {
    return [];
  }
}

/**
 * Where the passkey lives, as far as the browser told. It never says "this
 * device": nobody records which computer that was. Null is unknown.
 */
export function passkeyKind(passkey: Pick<Passkey, 'transports' | 'deviceType'>): PasskeyKind | null {
  const transports = transportsOf(passkey);
  if (passkey.deviceType === 'multiDevice') return 'synced';
  if (transports.includes('internal')) return 'device';
  if (transports.some((transport) => ['usb', 'nfc', 'ble', 'smart-card'].includes(transport))) return 'key';
  return transports.includes('hybrid') ? 'phone' : null;
}

export function passkeyName(passkey: Passkey): string {
  const kind = passkeyKind(passkey);
  return passkey.providerName || (kind === 'key' || kind === 'phone' ? KIND_LABELS[kind] : 'Passkey');
}

/** Why this browser cannot register a passkey here, or null. */
export function passkeyBlocker(): string | null {
  if (/^[\d.]+$|^\[/.test(window.location.hostname)) {
    return 'Passkeys need a host name. Open AD Manager by its name, not by its IP address.';
  }
  if (!window.isSecureContext) return 'Passkeys need HTTPS. Open AD Manager with an address that starts with https://.';
  return typeof window.PublicKeyCredential === 'undefined' ? 'This browser does not support passkeys. Use a current Chrome or Edge.' : null;
}
