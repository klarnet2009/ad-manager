import { expect, it } from 'vitest';
import { parseExtensionNames } from '@/lib/config/gpo-cse';

it('names the settings of the default domain policy, and says when a kind is not known', () => {
  const tool = '{53D6AB1B-2488-11D1-A28C-00C04FB94F17}';
  expect(
    parseExtensionNames(
      `[{35378EAC-683F-11D2-A89A-00C04FBBCFA2}${tool}][{827D319E-6EAC-11D2-A4EA-00C04F79F83A}${tool}][{12345678-6EAC-11D2-A4EA-00C04F79F83A}]`
    )
  ).toEqual(['Other (12345678…)', 'Registry (Administrative Templates)', 'Security Settings']);
  expect(parseExtensionNames(null)).toEqual([]);
});
