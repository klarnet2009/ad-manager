'use client';

import { useState, useEffect, useRef } from 'react';
import { Search } from 'lucide-react';
import { Alert, Button, Input } from '../../../components/ui';
import Modal from '../../../components/ui/Modal';
import { csrfFetch, parseErrorResponse } from '@/lib/utils/csrf-client';
import { extractCN } from '@/lib/utils/dn-helpers';

interface SourceUser {
    samAccountName: string;
    displayName: string;
    department: string;
    title: string;
    memberOf: string[];
}

interface CloneGroupsModalProps {
    isOpen: boolean;
    onClose: () => void;
    targetUser: {
        samAccountName: string;
        displayName: string;
        memberOf: string[];
    } | null;
    onSuccess: () => void;
}

const plural = (count: number) => `${count} group${count === 1 ? '' : 's'}`;

const LIST =
  'divide-y divide-[var(--color-border-primary)] overflow-y-auto rounded-[var(--radius-lg)] border border-[var(--color-border-primary)]';

type Phase = 'search' | 'preview' | 'result';

export default function CloneGroupsModal({
    isOpen,
    onClose,
    targetUser,
    onSuccess,
}: CloneGroupsModalProps) {
    const [phase, setPhase] = useState<Phase>('search');
    const [searchTerm, setSearchTerm] = useState('');
    const [searchResults, setSearchResults] = useState<SourceUser[]>([]);
    const [isSearching, setIsSearching] = useState(false);
    const [searchFailed, setSearchFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const searchRef = useRef<HTMLInputElement>(null);
    const [selectedSource, setSelectedSource] = useState<SourceUser | null>(null);
    const [isCloning, setIsCloning] = useState(false);
    const [result, setResult] = useState<{
        added: string[];
        skipped: string[];
        failed: { dn: string; error: string }[];
    } | null>(null);
    const [error, setError] = useState('');

    // Reset state when modal opens/closes
    useEffect(() => {
        if (isOpen) {
            setPhase('search');
            setSearchTerm('');
            setSearchResults([]);
            setSelectedSource(null);
            setIsCloning(false);
            setResult(null);
            setError('');
        }
    }, [isOpen]);

    // The dialog stays mounted, so autoFocus cannot do this.
    useEffect(() => {
        if (isOpen && phase === 'search') searchRef.current?.focus();
    }, [isOpen, phase]);

    // Search users with debounce
    useEffect(() => {
        setSearchFailed(false);
        if (searchTerm.length < 2) {
            setSearchResults([]);
            setIsSearching(false);
            return;
        }

        let stale = false;
        setIsSearching(true);
        const timer = setTimeout(async () => {
            try {
                const res = await csrfFetch(
                    `/api/users?search=${encodeURIComponent(searchTerm)}&pageSize=10`
                );
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const data = await res.json();
                if (stale) return;
                setSearchResults(
                    (data.items || [])
                        .filter((u: any) => u.samAccountName !== targetUser?.samAccountName)
                        .map((u: any) => ({
                            samAccountName: u.samAccountName || '',
                            displayName: u.displayName || u.cn || '',
                            department: u.department || '',
                            title: u.title || '',
                            memberOf: u.memberOf || [],
                        }))
                );
            } catch (err) {
                if (stale) return;
                console.error('Failed to search users:', err);
                setSearchResults([]);
                setSearchFailed(true);
            } finally {
                if (!stale) setIsSearching(false);
            }
        }, 300);

        return () => {
            stale = true;
            clearTimeout(timer);
        };
    }, [searchTerm, attempt, targetUser?.samAccountName]);

    const handleSelectSource = (user: SourceUser) => {
        setSelectedSource(user);
        setPhase('preview');
    };

    // Compute diff
    const targetGroupSet = new Set(targetUser?.memberOf || []);
    const groupsToAdd =
        selectedSource?.memberOf.filter((g) => !targetGroupSet.has(g)) || [];
    const sharedGroups =
        selectedSource?.memberOf.filter((g) => targetGroupSet.has(g)) || [];

    const handleClone = async () => {
        if (!targetUser || !selectedSource) return;

        setIsCloning(true);
        setError('');

        try {
            const res = await csrfFetch(
                `/api/users/${encodeURIComponent(targetUser.samAccountName)}/clone-groups`,
                {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        sourceUserSamAccountName: selectedSource.samAccountName,
                    }),
                }
            );

            if (!res.ok) {
                const errorMsg = await parseErrorResponse(res, 'Unable to clone groups. Try again.');
                throw new Error(errorMsg);
            }

            const data = await res.json();
            setResult(data);
            setPhase('result');
            onSuccess();
        } catch (err: any) {
            setError(err.message || 'An unexpected error occurred');
        } finally {
            setIsCloning(false);
        }
    };

    const renderSearch = () => (
        <div className="space-y-3">
            <p className="text-sm text-[var(--color-text-secondary)]">
                Whose groups should <strong>{targetUser?.displayName}</strong> get? Existing groups are kept.
            </p>

            <Input
                ref={searchRef}
                aria-label="Search source user"
                placeholder="Search source user by name or username"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                leftIcon={<Search className="h-4 w-4" />}
                isLoading={isSearching}
            />

            <div className="min-h-56">
                {searchFailed ? (
                    <p role="alert" className="flex items-center gap-3 text-sm text-[var(--color-tint-error-text)]">
                        Users could not be searched.
                        <Button variant="outline" size="sm" onClick={() => setAttempt((n) => n + 1)}>
                            Try again
                        </Button>
                    </p>
                ) : searchResults.length > 0 ? (
                    <ul className={`${LIST} max-h-72`}>
                        {searchResults.map((user) => (
                            <li key={user.samAccountName}>
                                <button
                                    type="button"
                                    onClick={() => handleSelectSource(user)}
                                    className="flex min-h-11 w-full items-center gap-3 px-3 py-2 text-left hover:bg-[var(--color-bg-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-border-focus)]"
                                >
                                    <span className="min-w-0 flex-1">
                                        <span className="block truncate text-sm font-medium text-[var(--color-text-primary)]">
                                            {user.displayName}
                                        </span>
                                        <span className="block truncate text-xs text-[var(--color-text-secondary)]">
                                            <span className="font-mono">{user.samAccountName}</span>
                                            {user.department && ` · ${user.department}`}
                                        </span>
                                    </span>
                                    <span className="shrink-0 text-xs tabular-nums text-[var(--color-text-secondary)]">
                                        {plural(user.memberOf.length)}
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                ) : searchTerm.length >= 2 && !isSearching ? (
                    <p className="text-sm text-[var(--color-text-secondary)]">
                        No other user matches “{searchTerm}”.
                    </p>
                ) : null}
            </div>
        </div>
    );

    const renderPreview = () => (
        <div className="space-y-5">
            <p className="text-sm text-[var(--color-text-secondary)]">
                From <strong className="text-[var(--color-text-primary)]">{selectedSource?.displayName}</strong>{' '}
                (<span className="font-mono">{selectedSource?.samAccountName}</span>) to{' '}
                <strong className="text-[var(--color-text-primary)]">{targetUser?.displayName}</strong>{' '}
                (<span className="font-mono">{targetUser?.samAccountName}</span>)
            </p>

            {error && <Alert variant="error">{error}</Alert>}

            {groupsToAdd.length > 0 ? (
                <GroupList title={`Groups to add (${groupsToAdd.length})`} dns={groupsToAdd} />
            ) : (
                <p className="text-sm text-[var(--color-text-secondary)]">
                    Nothing to add: {targetUser?.displayName} is already in every group of {selectedSource?.displayName}.
                </p>
            )}

            {sharedGroups.length > 0 && (
                <GroupList title={`Already a member (${sharedGroups.length})`} dns={sharedGroups} />
            )}
        </div>
    );

    const addedCount = result?.added.length ?? 0;
    const skippedCount = result?.skipped.length ?? 0;
    const failedCount = result?.failed.length ?? 0;

    const renderResult = () => (
        <div className="space-y-4">
            <Alert
                variant={failedCount === 0 ? 'success' : addedCount > 0 ? 'warning' : 'error'}
                title={
                    failedCount === 0
                        ? `${plural(addedCount)} added to ${targetUser?.displayName}`
                        : `${plural(addedCount)} added, ${failedCount} failed`
                }
                description={skippedCount > 0 ? `${plural(skippedCount)} skipped: already a member.` : undefined}
            />
            {result && failedCount > 0 && (
                <ul className={LIST}>
                    {result.failed.map((f) => (
                        <li key={f.dn} className="px-3 py-2 text-sm">
                            <span className="block font-medium text-[var(--color-text-primary)]">{extractCN(f.dn) || f.dn}</span>
                            <span className="block text-[var(--color-tint-error-text)]">{f.error}</span>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );

    const getFooter = () => {
        if (phase === 'search') {
            return (
                <Button variant="outline" onClick={onClose}>
                    Cancel
                </Button>
            );
        }

        if (phase === 'preview') {
            return (
                <>
                    <Button
                        variant="outline"
                        disabled={isCloning}
                        onClick={() => {
                            setPhase('search');
                            setSelectedSource(null);
                            setError('');
                        }}
                    >
                        Back
                    </Button>
                    <Button
                        onClick={handleClone}
                        disabled={groupsToAdd.length === 0}
                        isLoading={isCloning}
                    >
                        Clone {plural(groupsToAdd.length)}
                    </Button>
                </>
            );
        }

        return (
            <Button onClick={onClose}>
                Done
            </Button>
        );
    };

    return (
        <Modal
            isOpen={isOpen}
            // Closing in flight would lose the result.
            onClose={() => {
                if (!isCloning) onClose();
            }}
            title={
                phase === 'result'
                    ? 'Clone result'
                    : `Clone groups → ${targetUser?.displayName || ''}`
            }
            size="lg"
            footer={getFooter()}
        >
            {phase === 'search' && renderSearch()}
            {phase === 'preview' && renderPreview()}
            {phase === 'result' && renderResult()}
        </Modal>
    );
}

function GroupList({ title, dns }: { title: string; dns: string[] }) {
    return (
        <div>
            <h3 className="mb-2 text-sm font-semibold text-[var(--color-text-primary)]">{title}</h3>
            <ul className={`${LIST} max-h-48`}>
                {dns.map((dn) => (
                    <li key={dn} title={dn} className="truncate px-3 py-2 text-sm text-[var(--color-text-primary)]">
                        {extractCN(dn) || dn}
                    </li>
                ))}
            </ul>
        </div>
    );
}
