import { useCallback, useEffect, useState } from 'react';
import { Archive, Cloud, FolderOpen, LogOut, Plus, Save, Trash2, X } from 'lucide-react';
import type { QueryDocumentSnapshot } from 'firebase/firestore';
import { useAuth } from '../contexts/FirebaseContext';
import { getQuotaUpgradeUrl, isQuotaExceededError } from '../firebase';
import { formatMoney } from '../data/currencies';
import {
  archiveAuctionInCloud,
  deleteAuctionFromCloud,
  listUserAuctions,
  type CloudAuctionSummary,
} from '../services/auctionCloudService';

interface SavedAuctionsModalProps {
  activeAuctionId: string | null;
  saving: boolean;
  onSaveCurrent: (asNew?: boolean) => Promise<void>;
  onLoadAuction: (auctionId: string) => Promise<void>;
  onClose: () => void;
}

export function SavedAuctionsModal({
  activeAuctionId,
  saving,
  onSaveCurrent,
  onLoadAuction,
  onClose,
}: SavedAuctionsModalProps) {
  const { user, authReady, signingIn, authError, signInWithGoogle, signOutUser } = useAuth();
  const [items, setItems] = useState<CloudAuctionSummary[]>([]);
  const [cursor, setCursor] = useState<QueryDocumentSnapshot | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [quotaHit, setQuotaHit] = useState(false);

  const loadFirstPage = useCallback(async () => {
    if (!authReady || !user) return;
    setLoading(true);
    setError('');
    setQuotaHit(false);
    try {
      const page = await listUserAuctions(user.uid, 20, null);
      setItems(page.items);
      setCursor(page.lastDoc);
      setHasMore(page.hasMore);
    } catch (err) {
      if (isQuotaExceededError(err)) {
        setQuotaHit(true);
        setError('Daily free-tier Firestore quota exceeded. Quota resets at midnight Pacific.');
      } else {
        setError('Could not load saved auctions from Firestore.');
      }
    } finally {
      setLoading(false);
    }
  }, [authReady, user]);

  useEffect(() => {
    void loadFirstPage();
  }, [loadFirstPage]);

  const handleLoadMore = async () => {
    if (!user || !cursor || loadingMore) return;
    setLoadingMore(true);
    setError('');
    try {
      const page = await listUserAuctions(user.uid, 20, cursor);
      setItems((prev) => [...prev, ...page.items]);
      setCursor(page.lastDoc);
      setHasMore(page.hasMore);
    } catch (err) {
      if (isQuotaExceededError(err)) {
        setQuotaHit(true);
        setError('Daily free-tier Firestore quota exceeded.');
      } else {
        setError('Could not load more auctions.');
      }
    } finally {
      setLoadingMore(false);
    }
  };

  const handleSave = async (asNew = false) => {
    setError('');
    setQuotaHit(false);
    try {
      await onSaveCurrent(asNew);
      await loadFirstPage();
    } catch (err) {
      if (isQuotaExceededError(err)) {
        setQuotaHit(true);
        setError('Daily free-tier Firestore quota exceeded. Quota resets at midnight Pacific.');
      } else {
        setError(err instanceof Error ? err.message : 'Failed to save auction.');
      }
    }
  };

  const handleOpen = async (id: string) => {
    setBusyId(id);
    setError('');
    try {
      await onLoadAuction(id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open auction.');
    } finally {
      setBusyId(null);
    }
  };

  const handleArchive = async (id: string) => {
    setBusyId(id);
    setError('');
    try {
      await archiveAuctionInCloud(id);
      setItems((prev) => prev.map((a) => (a.id === id ? { ...a, status: 'archived' } : a)));
    } catch {
      setError('Could not archive auction.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (!user) return;
    setBusyId(id);
    setError('');
    try {
      await deleteAuctionFromCloud(user.uid, id);
      setItems((prev) => prev.filter((a) => a.id !== id));
      setConfirmDeleteId(null);
    } catch {
      setError('Could not delete auction.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cloud-auctions-title"
    >
      <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[88vh] flex flex-col shadow-xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 id="cloud-auctions-title" className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Cloud className="w-4 h-4 text-emerald-700 shrink-0" />
              Cloud Auctions &amp; Account
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Save unlimited auctions across devices using Firebase Auth and Firestore.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {!authReady ? (
            <div className="py-10 text-center text-sm text-slate-500">Checking sign-in status...</div>
          ) : !user ? (
            <div className="py-8 text-center space-y-4 max-w-md mx-auto">
              <h3 className="font-display font-bold text-3xl text-slate-900">
                Sign In to Save &amp; Scale
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Sign in with your Google account to save auctions, rosters, teams, and sold results to Firestore so you can access them from any device. Spectators still join without any login.
              </p>
              {authError && <p className="text-xs text-red-600">{authError}</p>}
              <button
                type="button"
                disabled={signingIn}
                onClick={() => void signInWithGoogle()}
                className="px-6 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                {signingIn ? 'Opening Google Sign-In...' : 'Sign In with Google'}
              </button>
            </div>
          ) : (
            <>
              {/* Account Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-100">
                <div className="flex items-center gap-3 min-w-0">
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt=""
                      className="w-9 h-9 rounded-full object-cover shrink-0 border border-slate-200"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-emerald-700 text-white font-semibold text-sm flex items-center justify-center shrink-0">
                      {(user.displayName || user.email || 'A').slice(0, 1).toUpperCase()}
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-slate-900 truncate">
                      {user.displayName || 'Auctioneer'}
                    </div>
                    <div className="text-xs text-slate-500 truncate">{user.email}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  className="h-8 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-xs font-medium text-slate-600 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </div>

              {/* Save Actions */}
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave(false)}
                  className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Saving...' : activeAuctionId ? 'Sync Current Auction' : 'Save Current Auction'}
                </button>
                {activeAuctionId && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSave(true)}
                    className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Save as New Copy
                  </button>
                )}
              </div>

              {(error || authError) && (
                <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700 space-y-1">
                  <div>{error || authError}</div>
                  {quotaHit && (
                    <a
                      href={getQuotaUpgradeUrl()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold underline inline-block"
                    >
                      View Firestore quota &amp; upgrade options
                    </a>
                  )}
                </div>
              )}

              {/* Saved Auctions List */}
              <div className="space-y-2.5">
                <div className="text-xs font-semibold text-slate-500">
                  Your Saved Auctions ({items.length})
                </div>

                {loading ? (
                  <div className="py-8 text-center text-xs text-slate-500">Loading saved auctions...</div>
                ) : items.length === 0 ? (
                  <div className="py-8 text-center border border-dashed border-slate-200 rounded-lg text-xs text-slate-500">
                    No cloud auctions saved yet. Click Save Current Auction above to back up your draft.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                    {items.map((auc) => {
                      const isCurrent = auc.id === activeAuctionId;
                      const isBusy = busyId === auc.id;
                      const confirmingDelete = confirmDeleteId === auc.id;
                      return (
                        <div key={auc.id} className="p-3.5 flex flex-wrap items-center justify-between gap-3 bg-white">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-sm font-semibold text-slate-900 truncate">
                                {auc.title}
                              </span>
                              {isCurrent && (
                                <span className="text-[11px] font-medium text-emerald-700 shrink-0">
                                  Active
                                </span>
                              )}
                              {auc.status === 'archived' && (
                                <span className="text-[11px] font-medium text-slate-500 shrink-0">
                                  Archived
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5 truncate">
                              {auc.sport} · {auc.playerCount} players · {auc.teamCount} teams · {auc.soldCount} sold
                              {auc.totalSpend > 0 && auc.currency
                                ? ` · ${formatMoney(auc.totalSpend, auc.currency)}`
                                : ''}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {confirmingDelete ? (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleDelete(auc.id)}
                                  className="h-8 px-2.5 rounded-md bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                                >
                                  Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="h-8 px-2.5 rounded-md border border-slate-200 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void handleOpen(auc.id)}
                                  className="h-8 px-3 rounded-md bg-slate-900 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                                >
                                  <FolderOpen className="w-3.5 h-3.5" />
                                  Open
                                </button>
                                {auc.status !== 'archived' && (
                                  <button
                                    type="button"
                                    disabled={isBusy}
                                    onClick={() => void handleArchive(auc.id)}
                                    className="h-8 px-2 rounded-md border border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-50 cursor-pointer"
                                    title="Archive auction"
                                    aria-label="Archive auction"
                                  >
                                    <Archive className="w-3.5 h-3.5" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setConfirmDeleteId(auc.id)}
                                  className="h-8 px-2 rounded-md border border-slate-200 text-slate-500 hover:text-red-600 hover:border-red-200 hover:bg-red-50 cursor-pointer"
                                  title="Delete auction"
                                  aria-label="Delete auction"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {hasMore && (
                  <div className="pt-2 text-center">
                    <button
                      type="button"
                      disabled={loadingMore}
                      onClick={() => void handleLoadMore()}
                      className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      {loadingMore ? 'Loading...' : 'Load More Auctions'}
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
