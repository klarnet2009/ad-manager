import { Monitor, Server, ServerCog } from 'lucide-react';
import type { ComputerRow } from '@/lib/types/dto';
import { isInDomainControllersOu } from '@/lib/utils/dn-scope';
import { isTierZeroUser } from '@/lib/utils/tier0';

export const COMPUTER_ICON = { dc: ServerCog, server: Server, workstation: Monitor };

const NAMES: Record<ComputerRow['kind'], string> = { dc: 'Domain controller', server: 'Server', workstation: 'Workstation' };

/** undefined for an account that has reported no operating system: nobody knows what it is. */
export const computerType = ({ kind, operatingSystem }: ComputerRow): string | undefined =>
  kind === 'workstation' && !operatingSystem ? undefined : NAMES[kind];

export const isDomainController = (computer: ComputerRow) => computer.kind === 'dc';

/** Whoever controls it controls the domain. The server knows more cases, such as delegation, and has the last word. */
export const isTierZeroComputer = (computer: ComputerRow) =>
  isDomainController(computer) || isInDomainControllersOu(computer.dn) || isTierZeroUser(computer);
