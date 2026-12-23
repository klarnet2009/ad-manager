'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import { Search } from 'lucide-react';
import { Button, Input, SkeletonTable, useToast } from '../../../components/ui';
import Checkbox from '../../../components/ui/Checkbox';
import Modal from '../../../components/ui/Modal';
import { csrfFetch } from '@/lib/utils/csrf-client';
import { parentDn } from '@/lib/utils/dn-helpers';

interface OU {
    dn: string;
    name: string;
}

interface OUSettingsModalProps {
    isOpen: boolean;
    onClose: () => void;
    onSave: () => void;
}

/** Parents before their children, siblings by name. An OU without a listed parent is a root. */
function toTreeOrder(ous: OU[]): (OU & { depth: number })[] {
    const known = new Set(ous.map((ou) => ou.dn.toLowerCase()));
    const childrenOf = new Map<string, OU[]>();
    for (const ou of ous) {
        const parent = parentDn(ou.dn).toLowerCase();
        const key = known.has(parent) ? parent : '';
        childrenOf.set(key, [...(childrenOf.get(key) ?? []), ou]);
    }
    const walk = (key: string, depth: number): (OU & { depth: number })[] =>
        (childrenOf.get(key) ?? [])
            .sort((a, b) => a.name.localeCompare(b.name))
            .flatMap((ou) => [{ ...ou, depth }, ...walk(ou.dn.toLowerCase(), depth + 1)]);
    return walk('', 0);
}

export default function OUSettingsModal({ isOpen, onClose, onSave }: OUSettingsModalProps) {
    const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
    const [ous, setOus] = useState<OU[]>([]);
    const [selectedOUs, setSelectedOUs] = useState<string[]>([]);
    const [searchTerm, setSearchTerm] = useState('');
    const { addToast } = useToast();

    const loadData = useCallback(async () => {
        setStatus('loading');
        try {
            const savedSettings = localStorage.getItem('ad-manager-settings');
            setSelectedOUs((savedSettings && JSON.parse(savedSettings).companyOUs) || []);

            const response = await csrfFetch('/api/ous');
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data = await response.json();
            setOus(data.items || []);
            setStatus('ready');
        } catch (error) {
            console.error('Failed to load OUs:', error);
            setStatus('failed');
        }
    }, []);

    useEffect(() => {
        if (!isOpen) return;
        setSearchTerm('');
        loadData();
    }, [isOpen, loadData]);

    const handleSave = () => {
        try {
            localStorage.setItem('ad-manager-settings', JSON.stringify({ companyOUs: selectedOUs }));
        } catch {
            addToast('error', 'The browser refused to store the OU filter. Check its site data settings.');
            return;
        }
        onSave();
        onClose();
    };

    const toggleOU = (dn: string) => {
        setSelectedOUs((prev) => (prev.includes(dn) ? prev.filter((item) => item !== dn) : [...prev, dn]));
    };

    const tree = useMemo(() => toTreeOrder(ous), [ous]);
    const query = searchTerm.trim().toLowerCase();
    const visible = query
        ? tree.filter((ou) => ou.name.toLowerCase().includes(query) || ou.dn.toLowerCase().includes(query))
        : tree;

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title="Choose OUs for the filter"
            size="md"
            footer={
                <>
                    <Button variant="outline" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button onClick={handleSave} disabled={status !== 'ready'}>
                        Save filter
                    </Button>
                </>
            }
        >
            <div className="space-y-3">
                <p className="text-sm text-[var(--color-text-secondary)]">
                    The OUs you choose appear in the filter above the user list, in this browser only.
                </p>

                <Input
                    aria-label="Search OUs"
                    placeholder="Search OUs"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    leftIcon={<Search className="h-4 w-4" />}
                />

                <div className="h-80 overflow-y-auto">
                    {status === 'loading' ? (
                        <SkeletonTable rows={6} columns={1} />
                    ) : status === 'failed' ? (
                        <p role="alert" className="flex items-center gap-3 text-sm text-[var(--color-tint-error-text)]">
                            The OUs could not be loaded.
                            <Button variant="outline" size="sm" onClick={loadData}>
                                Try again
                            </Button>
                        </p>
                    ) : visible.length === 0 ? (
                        <p className="text-sm text-[var(--color-text-secondary)]">
                            {query ? `No OU matches “${searchTerm.trim()}”.` : 'This domain has no OUs.'}
                        </p>
                    ) : (
                        <ul aria-label="Organizational units">
                            {visible.map((ou) => (
                                <li key={ou.dn} title={ou.dn} style={{ paddingInlineStart: query ? 0 : `${ou.depth * 1.5}rem` }}>
                                    <Checkbox
                                        label={ou.name}
                                        checked={selectedOUs.includes(ou.dn)}
                                        onChange={() => toggleOU(ou.dn)}
                                        className="flex min-h-9 w-full rounded-[var(--radius-md)] px-2 hover:bg-[var(--color-bg-hover)] pointer-coarse:min-h-11"
                                    />
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            </div>
        </Modal>
    );
}
