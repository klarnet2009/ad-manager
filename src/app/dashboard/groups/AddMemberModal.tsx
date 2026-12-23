'use client';

import { useState, useEffect } from 'react';
import { Search, X, Check, Loader2, User, UserPlus, Users, Monitor } from 'lucide-react';
import { Button, Input, ErrorState } from '../../../components/ui';
import Modal from '../../../components/ui/Modal';
import { csrfFetch } from '@/lib/utils/csrf-client';

interface SimpleUser {
    dn: string;
    cn: string;
    samAccountName: string;
    displayName: string;
    mail?: string;
    type?: 'user' | 'computer' | 'group';
}

interface AddMemberModalProps {
    isOpen: boolean;
    onClose: () => void;
    onAdd: (users: string[]) => void;
    existingMembers: string[];
}

export default function AddMemberModal({
    isOpen,
    onClose,
    onAdd,
    existingMembers
}: AddMemberModalProps) {
    const [searchTerm, setSearchTerm] = useState('');
    const [users, setUsers] = useState<SimpleUser[]>([]);
    const [selectedUsers, setSelectedUsers] = useState<SimpleUser[]>([]);
    const [categories, setCategories] = useState<('user' | 'computer' | 'group')[]>(['user', 'computer', 'group']);
    const [isLoading, setIsLoading] = useState(false);
    const [searchFailed, setSearchFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);

    // Reset state when modal opens
    useEffect(() => {
        if (isOpen) {
            setSearchTerm('');
            setUsers([]);
            setSelectedUsers([]);
            setSearchFailed(false);
            setCategories(['user', 'computer', 'group']);
        }
    }, [isOpen]);

    // Search users with debounce
    useEffect(() => {
        setSearchFailed(false);
        if (searchTerm.length < 2 || categories.length === 0) {
            setUsers([]);
            setIsLoading(false);
            return;
        }
        // An older search that answers late must not replace a newer one.
        let cancelled = false;
        setIsLoading(true);

        const timer = setTimeout(async () => {
            try {
                const fetchPromises: Promise<Response>[] = [];
                const activeCats: ('user' | 'computer' | 'group')[] = [];

                if (categories.includes('user')) {
                    fetchPromises.push(csrfFetch(`/api/users?search=${encodeURIComponent(searchTerm)}&pageSize=50`));
                    activeCats.push('user');
                }
                if (categories.includes('computer')) {
                    fetchPromises.push(csrfFetch(`/api/computers?search=${encodeURIComponent(searchTerm)}&pageSize=50`));
                    activeCats.push('computer');
                }
                if (categories.includes('group')) {
                    fetchPromises.push(csrfFetch(`/api/groups?search=${encodeURIComponent(searchTerm)}&pageSize=50`));
                    activeCats.push('group');
                }

                const responses = await Promise.all(fetchPromises);
                if (responses.some((res) => !res.ok)) throw new Error('Directory search failed');
                let allItems: SimpleUser[] = [];
                
                for (let i = 0; i < responses.length; i++) {
                    const res = responses[i];
                    const cat = activeCats[i];
                    
                    if (res.ok) {
                        const data = await res.json();
                        const items = data.items || [];
                        
                        if (cat === 'user') {
                            const users = items.map((u: any) => ({ ...u, type: 'user' as const }));
                            allItems = [...allItems, ...users];
                        } else if (cat === 'computer') {
                            const computers = items.map((c: any) => ({
                                ...c,
                                displayName: c.displayName || c.name || c.cn,
                                samAccountName: c.samAccountName || c.cn,
                                type: 'computer' as const
                            }));
                            allItems = [...allItems, ...computers];
                        } else if (cat === 'group') {
                            const groups = items.map((g: any) => ({
                                ...g,
                                displayName: g.displayName || g.cn,
                                samAccountName: g.samAccountName || g.cn,
                                type: 'group' as const
                            }));
                            allItems = [...allItems, ...groups];
                        }
                    }
                }
                
                // Sort combined results alphabetically by display name or SAM account name
                allItems.sort((a, b) => {
                    const aName = a.displayName || a.samAccountName || '';
                    const bName = b.displayName || b.samAccountName || '';
                    return aName.localeCompare(bName);
                });
                
                if (!cancelled) setUsers(allItems);
            } catch (error) {
                console.error('Failed to search directory objects:', error);
                if (!cancelled) {
                    setUsers([]);
                    setSearchFailed(true);
                }
            } finally {
                if (!cancelled) setIsLoading(false);
            }
        }, 300);

        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [searchTerm, categories, attempt]);

    const toggleUserSelection = (user: SimpleUser) => {
        setSelectedUsers(prev => {
            const isSelected = prev.some(u => u.dn.toLowerCase() === user.dn.toLowerCase());
            if (isSelected) {
                return prev.filter(u => u.dn.toLowerCase() !== user.dn.toLowerCase());
            } else {
                return [...prev, user];
            }
        });
    };

    const isUserSelected = (dn: string) => selectedUsers.some(u => u.dn.toLowerCase() === dn.toLowerCase());
    const isUserAlreadyMember = (dn: string) => existingMembers.some(m => m.toLowerCase() === dn.toLowerCase());

    // Stage the selection and return to the group editor immediately. No
    // "Added to group" success screen here: nothing has been written to AD
    // yet, and such a message would suggest the member is saved. The selections
    // appear as green pending rows in the members list and are only committed
    // when the user clicks Save on the group modal.
    const handleAdd = () => {
        if (selectedUsers.length === 0) return;

        onAdd(selectedUsers.map(u => u.dn));
        onClose();
    };

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title="Add members to group"
            size="lg"
            footer={
                <>
                    <Button variant="outline" onClick={onClose}>
                        Cancel
                    </Button>
                    <Button
                        onClick={handleAdd}
                        disabled={selectedUsers.length === 0}
                    >
                        <UserPlus className="h-4 w-4 me-2" aria-hidden="true" />
                        Add selected ({selectedUsers.length})
                    </Button>
                </>
            }
        >
            <div className="space-y-4">
                <div className="relative">
                    <Input
                        aria-label="Search directory"
                        data-autofocus
                        placeholder="Search directory"
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        leftIcon={<Search className="h-4 w-4" aria-hidden="true" />}
                        rightIcon={isLoading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : undefined}
                    />
                </div>

                {/* Categories Toggle Filter UI */}
                <div className="flex flex-wrap gap-2">
                    {(['user', 'computer', 'group'] as const).map(cat => {
                        const isActive = categories.includes(cat);
                        return (
                            <button
                                key={cat}
                                type="button"
                                aria-pressed={isActive}
                                onClick={() => {
                                    if (isActive) {
                                        if (categories.length > 1) {
                                            setCategories(categories.filter(c => c !== cat));
                                        }
                                    } else {
                                        setCategories([...categories, cat]);
                                    }
                                }}
                                className={`min-h-8 max-sm:min-h-11 px-3 rounded-full text-xs font-medium border cursor-pointer transition-colors ${
                                    isActive
                                        ? 'bg-[var(--color-tint-primary-bg)] text-[var(--color-tint-primary-text)] border-[var(--color-text-link)]'
                                        : 'bg-[var(--color-bg-secondary)] text-[var(--color-text-secondary)] border-[var(--color-border-control)] hover:bg-[var(--color-bg-hover)]'
                                }`}
                            >
                                {cat === 'user' ? 'Users' : cat === 'computer' ? 'Computers' : 'Groups'}
                            </button>
                        );
                    })}
                </div>

                {selectedUsers.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-medium text-[var(--color-text-secondary)]">Selected:</span>
                        {selectedUsers.map(user => (
                            <span
                                key={user.dn}
                                className="inline-flex items-center gap-1 rounded-[var(--radius-md)] bg-[var(--color-tint-primary-bg)] ps-2 pe-1 text-sm text-[var(--color-tint-primary-text)]"
                            >
                                {user.displayName || user.samAccountName}
                                <button
                                    type="button"
                                    onClick={() => toggleUserSelection(user)}
                                    aria-label={`Remove ${user.displayName || user.samAccountName} from selection`}
                                    className="inline-flex h-7 w-7 items-center justify-center rounded max-sm:h-11 max-sm:w-11"
                                >
                                    <X className="h-3 w-3" aria-hidden="true" />
                                </button>
                            </span>
                        ))}
                    </div>
                )}

                <div className="border border-[var(--color-border-primary)] rounded-lg max-h-80 overflow-y-auto">
                    {users.length > 0 ? (
                        <div className="divide-y divide-[var(--color-border-primary)]">
                            {users.map(user => {
                                const isSelected = isUserSelected(user.dn);
                                const isMember = isUserAlreadyMember(user.dn);

                                return (
                                    <button
                                        key={user.dn}
                                        type="button"
                                        aria-pressed={isMember ? undefined : isSelected}
                                        onClick={() => !isMember && toggleUserSelection(user)}
                                        disabled={isMember}
                                        className={`w-full px-4 py-3 flex items-center gap-3 text-left transition-colors ${isMember
                                                ? 'bg-[var(--color-bg-secondary)] cursor-not-allowed opacity-60'
                                                : isSelected
                                                    ? 'bg-[var(--color-tint-primary-bg)]'
                                                    : 'hover:bg-[var(--color-bg-hover)]'
                                            }`}
                                    >
                                        <div className={`flex-shrink-0 w-4 h-4 rounded border flex items-center justify-center ${isMember
                                                ? 'border-[var(--color-border-secondary)] bg-[var(--color-bg-tertiary)]'
                                                : isSelected
                                                    ? 'border-[var(--color-primary-600)] bg-[var(--color-primary-600)]'
                                                    : 'border-[var(--color-border-secondary)]'
                                            }`}>
                                            {(isSelected || isMember) && (
                                                <Check className={`h-3 w-3 ${isMember ? 'text-[var(--color-text-tertiary)]' : 'text-white'}`} />
                                            )}
                                        </div>

                                        {user.type === 'computer' ? (
                                            <Monitor className="h-4 w-4 flex-shrink-0 text-[var(--color-text-tertiary)]" aria-hidden="true" />
                                        ) : user.type === 'group' ? (
                                            <Users className="h-4 w-4 flex-shrink-0 text-[var(--color-text-tertiary)]" aria-hidden="true" />
                                        ) : (
                                            <User className="h-4 w-4 flex-shrink-0 text-[var(--color-text-tertiary)]" aria-hidden="true" />
                                        )}

                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm font-medium text-[var(--color-text-primary)] truncate">
                                                {user.displayName}
                                            </p>
                                            <p className="text-xs text-[var(--color-text-secondary)] truncate">
                                                {user.samAccountName} {user.mail ? `• ${user.mail}` : ''}
                                            </p>
                                        </div>

                                        {isMember && (
                                            <span className="text-xs text-[var(--color-text-tertiary)] font-medium">
                                                Already a member
                                            </span>
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    ) : searchFailed ? (
                        <ErrorState message="The directory search failed." onRetry={() => setAttempt((n) => n + 1)} />
                    ) : (
                        <p className="px-4 py-8 text-center text-sm text-[var(--color-text-secondary)]">
                            {isLoading
                                ? 'Searching…'
                                : searchTerm.length >= 2
                                    ? 'No results found'
                                    : 'Type at least 2 characters to find users, computers or groups.'}
                        </p>
                    )}
                </div>
            </div>
        </Modal>
    );
}
