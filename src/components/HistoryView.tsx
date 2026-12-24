import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Calendar, Download, RefreshCw, Save, Trash2 } from 'lucide-react';
import {
  deleteAuctionFromCloud,
  listUserAuctions,
  loadAuctionFromCloud,
  type CloudAuctionSummary,
} from '../services/auctionCloudService';
import { formatMoney } from '../data/currencies';
import type { AuctionState } from '../types';
import { isQuotaExceededError } from '../firebase';

interface HistoryViewProps {
  uid: string;
  activeAuctionId: string | null;
  savingCurrent: boolean;
  syncing?: boolean;
  refreshKey?: number;
  onSaveCurrentToHistory: () => Promise<void>;
  onDeletedAuction?: (auctionId: string) => void;
}

function formatDate(ms: number): string {
  try {
    return new Date(ms).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return 'Unknown date';
  }
}

function formatTime(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function HistoryView({
  uid,
  activeAuctionId,
  savingCurrent,
  syncing = false,
  refreshKey = 0,
  onSaveCurrentToHistory,
  onDeletedAuction,
}: HistoryViewProps) {
  const [items, setItems] = useState<CloudAuctionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selectedSummary, setSelectedSummary] = useState<CloudAuctionSummary | null>(null);
  const [selectedState, setSelectedState] = useState<AuctionState | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const page = await listUserAuctions(uid, 50, null);
      setItems(page.items);
    } catch (err) {
      if (isQuotaExceededError(err)) {
        setError('Daily free-tier Firestore quota reached. Try again after midnight Pacific.');
      } else {
        setError('Could not load auction history. Please check your connection and retry.');
      }
    } finally {
      setLoading(false);
    }
  }, [uid]);

  useEffect(() => {
    if (syncing) return;
    void loadList();
  }, [loadList, syncing, refreshKey]);

  const handleOpenResult = async (summary: CloudAuctionSummary) => {
    setSelectedSummary(summary);
    setSelectedState(null);
    setLoadingDetail(true);
    setError('');
    try {
      const loaded = await loadAuctionFromCloud(uid, summary.id);
      setSelectedState(loaded.state);
    } catch (err) {
      if (isQuotaExceededError(err)) {
        setError('Daily free-tier Firestore quota reached. Try again later.');
      } else {
        setError('Could not load the results for this auction.');
      }
      setSelectedSummary(null);
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleSaveSnapshot = async () => {
    setError('');
    try {
      await onSaveCurrentToHistory();
      await loadList();
    } catch (err) {
      if (isQuotaExceededError(err)) {
        setError('Daily free-tier Firestore quota reached. Try again later.');
      } else {
        setError('Could not save current auction results right now.');
      }
    }
  };

  const handleDelete = async (auctionId: string) => {
    setError('');
    try {
      await deleteAuctionFromCloud(uid, auctionId);
      setItems((prev) => prev.filter((item) => item.id !== auctionId));
      setPendingDeleteId(null);
      if (selectedSummary?.id === auctionId) {
        setSelectedSummary(null);
        setSelectedState(null);
      }
      onDeletedAuction?.(auctionId);
    } catch {
      setError('Could not delete this history entry.');
    }
  };

  const handleExportSelectedCsv = () => {
    if (!selectedSummary || !selectedState) return;
    const headers = ['Lot', 'Player', 'Role', 'Status', 'Base Price', 'Sold Price', 'Currency', 'Winning Team'];
    const rows = selectedState.players
      .filter((p) => p.status !== 'available')
      .sort((a, b) => (a.lotNumber ?? 999) - (b.lotNumber ?? 999))
      .map((p) => {
        const team = selectedState.teams.find((t) => t.id === p.soldToTeamId);
        return [
          p.lotNumber ?? '',
          p.name,
          p.role,
          p.status.toUpperCase(),
          p.basePrice,
          p.status === 'sold' ? p.soldPrice ?? 0 : '',
          selectedState.settings.currency.code,
          team?.name ?? '',
        ]
          .map(escapeCsvCell)
          .join(',');
      });
    const csv = [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    const safeTitle = (selectedSummary.title || 'auction-results').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    link.download = `${safeTitle}-results.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // --- READ-ONLY RESULTS DETAIL VIEW (Strictly results only!) ---
  if (selectedSummary) {
    const currency = selectedState?.settings.currency ?? selectedSummary.currency;
    const soldPlayers = selectedState
      ? selectedState.players
          .filter((p) => p.status === 'sold')
          .sort((a, b) => (a.lotNumber ?? 999) - (b.lotNumber ?? 999))
      : [];
    const unsoldPlayers = selectedState
      ? selectedState.players
          .filter((p) => p.status === 'unsold')
          .sort((a, b) => (a.lotNumber ?? 999) - (b.lotNumber ?? 999))
      : [];
    const totalSpend = soldPlayers.reduce((sum, p) => sum + (p.soldPrice ?? 0), 0);

    return (
      <div className="max-w-[1160px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-6">
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => {
                setSelectedSummary(null);
                setSelectedState(null);
              }}
              className="text-xs font-semibold text-slate-600 hover:text-slate-900 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to History
            </button>
            <h1 className="font-display font-bold text-4xl sm:text-5xl text-slate-900 leading-[1.05]">
              {selectedSummary.title}
            </h1>
            <p className="text-xs text-slate-500 font-medium">
              {formatDate(selectedSummary.updatedAtMs)} · {selectedSummary.sport} · Read-only results
            </p>
          </div>

          {selectedState && (
            <button
              type="button"
              onClick={handleExportSelectedCsv}
              className="h-10 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer inline-flex items-center gap-2 whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              Export CSV
            </button>
          )}
        </div>

        {loadingDetail ? (
          <div className="py-16 text-center text-sm text-slate-500">Loading auction results...</div>
        ) : !selectedState ? (
          <div className="py-16 text-center text-sm text-slate-500">No result records found.</div>
        ) : (
          <>
            {/* Summary Metrics Strip */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-6 border-b border-slate-200 pb-6">
              <div>
                <div className="text-xs text-slate-500 font-medium">Total Spend</div>
                <div className="font-mono font-semibold text-2xl text-slate-900 tabular-nums mt-1">
                  {formatMoney(totalSpend, currency)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 font-medium">Players Sold</div>
                <div className="font-mono font-semibold text-2xl text-emerald-700 tabular-nums mt-1">
                  {soldPlayers.length}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 font-medium">Unsold</div>
                <div className="font-mono font-semibold text-2xl text-amber-700 tabular-nums mt-1">
                  {unsoldPlayers.length}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-500 font-medium">Teams</div>
                <div className="font-mono font-semibold text-2xl text-slate-900 tabular-nums mt-1">
                  {selectedState.teams.length}
                </div>
              </div>
            </div>

            {/* Sold Players Ledger */}
            <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-baseline justify-between">
                <h2 className="text-base font-semibold text-slate-900">Sold Players</h2>
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  {soldPlayers.length} records
                </span>
              </div>

              {soldPlayers.length === 0 ? (
                <p className="text-sm text-slate-500 py-8 text-center">
                  No players were marked sold in this auction.
                </p>
              ) : (
                <div className="overflow-x-auto -mx-6 px-6">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-left text-xs font-medium text-slate-500">
                        <th className="py-2.5 pr-3">Lot</th>
                        <th className="py-2.5 px-3">Player</th>
                        <th className="py-2.5 px-3">Role</th>
                        <th className="py-2.5 px-3">Winning Team</th>
                        <th className="py-2.5 pl-3 text-right">Sold Price</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {soldPlayers.map((p) => {
                        const team = selectedState.teams.find((t) => t.id === p.soldToTeamId);
                        return (
                          <tr key={p.id}>
                            <td className="py-2.5 pr-3 font-mono text-xs text-slate-500 tabular-nums">
                              {p.lotNumber ? String(p.lotNumber).padStart(2, '0') : '—'}
                            </td>
                            <td className="py-2.5 px-3 font-semibold text-slate-900">{p.name}</td>
                            <td className="py-2.5 px-3 text-xs text-slate-500">{p.role}</td>
                            <td className="py-2.5 px-3">
                              {team ? (
                                <span className="inline-flex items-center gap-2 text-slate-800">
                                  <span
                                    className="w-2.5 h-2.5 rounded-xs shrink-0"
                                    style={{ backgroundColor: team.color }}
                                  />
                                  {team.name}
                                </span>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="py-2.5 pl-3 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                              {formatMoney(p.soldPrice ?? 0, currency)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Unsold Players */}
            {unsoldPlayers.length > 0 && (
              <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
                <div className="flex items-baseline justify-between">
                  <h2 className="text-base font-semibold text-slate-900">Unsold Players</h2>
                  <span className="text-xs font-mono text-slate-500 tabular-nums">
                    {unsoldPlayers.length} players
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2 text-sm">
                  {unsoldPlayers.map((p) => (
                    <div
                      key={p.id}
                      className="py-2 border-b border-slate-100 flex items-baseline justify-between gap-2"
                    >
                      <span className="font-medium text-slate-900 truncate">{p.name}</span>
                      <span className="text-xs text-slate-500 shrink-0">{p.role}</span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    );
  }

  // --- DATED HISTORY LIST ---
  return (
    <div className="max-w-[1160px] mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-6">
        <div>
          <h1 className="font-display font-bold text-4xl sm:text-5xl text-slate-900 leading-[1.05]">
            Auction History
          </h1>
          <p className="text-sm text-slate-600 mt-2">
            Select any dated auction below to view its final results only.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadList()}
            disabled={loading}
            className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => void handleSaveSnapshot()}
            disabled={savingCurrent}
            className="h-9 px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            {savingCurrent ? 'Saving...' : 'Save Current Results'}
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700">
          {error}
        </div>
      )}

      {loading || syncing ? (
        <div className="py-16 text-center text-sm text-slate-500">
          {syncing ? 'Syncing your latest auction...' : 'Loading your auction history...'}
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center space-y-3">
          <Calendar className="w-6 h-6 text-slate-400 mx-auto" />
          <h2 className="text-base font-semibold text-slate-900">No saved auction history yet</h2>
          <p className="text-sm text-slate-500 max-w-md mx-auto">
            Click Save Current Results above whenever you want to store a dated snapshot of an auction in your account.
          </p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100 overflow-hidden">
          {items.map((item) => (
            <div
              key={item.id}
              className="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
            >
              <button
                type="button"
                onClick={() => void handleOpenResult(item)}
                className="flex-1 text-left cursor-pointer min-w-0"
              >
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <span className="text-base font-semibold text-slate-900 truncate">
                    {item.title}
                  </span>
                  {item.id === activeAuctionId && (
                    <span className="text-xs font-medium text-emerald-700">Active</span>
                  )}
                </div>
                <div className="text-xs text-slate-500 mt-1 tabular-nums">
                  {formatDate(item.updatedAtMs)} at {formatTime(item.updatedAtMs)} · {item.sport} ·{' '}
                  {item.soldCount} sold · {item.unsoldCount} unsold ·{' '}
                  <span className="font-mono font-medium text-slate-700">
                    {formatMoney(item.totalSpend, item.currency)}
                  </span>
                </div>
              </button>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleOpenResult(item)}
                  className="h-9 px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 cursor-pointer whitespace-nowrap"
                >
                  View Results
                </button>
                {pendingDeleteId === item.id ? (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleDelete(item.id)}
                      className="h-9 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingDeleteId(null)}
                      className="h-9 px-2.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-600 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setPendingDeleteId(item.id)}
                    className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                    aria-label={`Delete ${item.title}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
