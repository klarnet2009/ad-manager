import { describe, it, expect } from 'vitest';
import { confirmationSchema, needsTypedName, strictConfirmationSchema, validateConfirmation } from '@/lib/utils/confirmation';

describe('Confirmation Utilities', () => {
  describe('confirmationSchema', () => {
    it('does not invent a confirmation for an empty object', () => {
      const result = confirmationSchema.safeParse({});
      expect(result.success).toBe(true);
      expect(result.data?.confirm).toBeUndefined();
    });

    it('accepts explicit confirm: true with reason', () => {
      const result = confirmationSchema.safeParse({
        confirm: true,
        reason: 'Authorized emergency password reset',
      });
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.reason).toBe('Authorized emergency password reset');
      }
    });

    it('rejects overly long reasons (>500 chars)', () => {
      const result = confirmationSchema.safeParse({
        confirm: true,
        reason: 'a'.repeat(501),
      });
      expect(result.success).toBe(false);
    });
  });

  describe('strictConfirmationSchema', () => {
    it('requires explicit confirm: true and min 5-char reason', () => {
      const valid = strictConfirmationSchema.safeParse({
        confirm: true,
        reason: 'Decommissioning inactive user',
      });
      expect(valid.success).toBe(true);

      const missingReason = strictConfirmationSchema.safeParse({
        confirm: true,
      });
      expect(missingReason.success).toBe(false);

      const shortReason = strictConfirmationSchema.safeParse({
        confirm: true,
        reason: 'abc',
      });
      expect(shortReason.success).toBe(false);
    });
  });

  describe('validateConfirmation helper', () => {
    it('returns default reason when omitted', () => {
      const result = validateConfirmation({ confirmed: true }, 'Default action reason');
      expect(result.confirmed).toBe(true);
      expect(result.reason).toBe('Default action reason');
    });

    it('returns custom reason when provided', () => {
      const result = validateConfirmation({ confirm: true, reason: 'Employee offboarding' }, 'Default');
      expect(result.confirmed).toBe(true);
      expect(result.reason).toBe('Employee offboarding');
    });

    it('throws when confirm or confirmed is explicitly false', () => {
      expect(() => validateConfirmation({ confirm: false })).toThrow('explicit confirmation');
      expect(() => validateConfirmation({ confirmed: false })).toThrow('explicit confirmation');
      expect(() => validateConfirmation({ confirm: true, confirmed: false })).toThrow('explicit confirmation');
      expect(() => validateConfirmation({ confirm: 'false' })).toThrow();
    });

    it.each([[undefined], [null], [{}], [{ reason: 'Cleanup' }], ['confirm']])('throws for a missing confirmation: %j', (body) => {
      expect(() => validateConfirmation(body)).toThrow();
    });

    it('requires one of the typed names when names are given', () => {
      const names = ['krbtgt', 'Key account'];
      expect(() => validateConfirmation({ confirm: true }, 'x', names)).toThrow('krbtgt');
      expect(() => validateConfirmation({ confirm: true, confirmName: 'other' }, 'x', names)).toThrow('krbtgt');
      expect(() => validateConfirmation({ confirm: true, confirmName: '' }, 'x', ['', ''])).toThrow();
      expect(validateConfirmation({ confirm: true, confirmName: ' KRBTGT ' }, 'x', names).confirmed).toBe(true);
    });

    it('lets the pages recognise the request for a typed name', () => {
      const messageOf = (names?: string[]) => {
        try {
          validateConfirmation(names ? { confirm: true } : {}, 'x', names);
        } catch (error) {
          return (error as Error).message;
        }
      };
      expect(needsTypedName(messageOf(['krbtgt']))).toBe(true);
      expect(needsTypedName(messageOf())).toBe(false);
      expect(needsTypedName(undefined)).toBe(false);
    });
  });
});
