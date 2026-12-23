'use client';

import { memo, type ReactNode } from 'react';

/**
 * Keeps showing its last content while `frozen`. A page empties its state when a
 * dialog closes, and without this the dialog would leave the screen blank.
 */
const Frozen = memo(
  function Frozen({ children }: { frozen: boolean; children: ReactNode }) {
    return children;
  },
  (_previous, next) => next.frozen
);

export default Frozen;
