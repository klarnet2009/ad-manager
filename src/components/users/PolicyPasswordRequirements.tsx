'use client';

import { useEffect, useState } from 'react';
import { PasswordRequirements } from '@/components/ui';
import { csrfFetch } from '@/lib/utils/csrf-client';

/** The requirements list with the minimum length that the server will check. */
export default function PolicyPasswordRequirements({ password }: { password: string }) {
  const [minLength, setMinLength] = useState<number>();

  useEffect(() => {
    let active = true;
    csrfFetch('/api/domains/local-password-policy')
      .then((response) => (response.ok ? response.json() : null))
      .then((policy) => {
        if (active && typeof policy?.minLength === 'number') setMinLength(policy.minLength);
      })
      // The list then shows the default, and the server still checks the password.
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  return <PasswordRequirements password={password} minLength={minLength} />;
}
