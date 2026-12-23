import { describe, expect, it } from 'vitest';
import { beginAccountReset } from '@/app/dashboard/users/editor-commits';

describe('beginAccountReset', () => {
  it('closes the editor before opening reset', () => {
    const order: string[] = [];
    beginAccountReset(
      () => {
        order.push('close-editor');
      },
      () => {
        order.push('open-reset');
      }
    );
    expect(order).toEqual(['close-editor', 'open-reset']);
  });
});
