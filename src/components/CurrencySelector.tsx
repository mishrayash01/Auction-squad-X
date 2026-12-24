import { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { CurrencyConfig } from '../types';
import { CUSTOM_CURRENCY_PRESETS, WORLD_CURRENCIES, formatMoney } from '../data/currencies';

interface CurrencySelectorProps {
  currency: CurrencyConfig;
  onChange: (next: CurrencyConfig) => void;
}

export function CurrencySelector({ currency, onChange }: CurrencySelectorProps) {
  const [search, setSearch] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const filteredCurrencies = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return WORLD_CURRENCIES;
    return WORLD_CURRENCIES.filter(
      (c) =>
        c.code.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.symbol.toLowerCase().includes(q),
    );
  }, [search]);

  const setMode = (mode: 'world' | 'custom') => {
    if (mode === currency.mode) return;
    if (mode === 'world') {
      onChange({
        mode: 'world',
        code: 'USD',
        name: 'US Dollar',
        symbol: '$',
        position: 'prefix',
        decimals: 0,
        compact: currency.compact,
      });
    } else {
      onChange({
        ...CUSTOM_CURRENCY_PRESETS[0],
        compact: currency.compact,
      });
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
          <button
            type="button"
            onClick={() => setMode('world')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              currency.mode === 'world'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            World Currency
          </button>
          <button
            type="button"
            onClick={() => setMode('custom')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              currency.mode === 'custom'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Custom Credit
          </button>
        </div>

        <div className="text-xs text-slate-500">
          Preview:{' '}
          <span className="font-mono font-semibold text-slate-900 tabular-nums">
            {formatMoney(5000, currency)}
          </span>
        </div>
      </div>

      {currency.mode === 'world' ? (
        <div className="relative">
          <button
            type="button"
            onClick={() => setDropdownOpen((open) => !open)}
            className="w-full h-11 px-3.5 rounded-lg border border-slate-300 bg-white hover:border-slate-400 flex items-center justify-between gap-2 text-sm text-slate-900 transition-colors cursor-pointer"
          >
            <span className="truncate">
              <span className="font-mono font-semibold mr-2">{currency.code}</span>
              <span className="text-slate-600">{currency.name}</span>
              <span className="text-slate-400 ml-2">({currency.symbol.trim()})</span>
            </span>
            <span className="text-xs text-slate-500 shrink-0">
              {dropdownOpen ? 'Close' : 'Change'}
            </span>
          </button>

          {dropdownOpen && (
            <div className="absolute z-30 mt-2 w-full rounded-lg border border-slate-200 bg-white shadow-lg overflow-hidden">
              <div className="p-2.5 border-b border-slate-100 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search 140+ currencies (INR, USD, EUR, AED...)"
                  className="w-full h-9 pl-9 pr-3 text-sm rounded-md border border-slate-200 focus:outline-none focus:border-emerald-700"
                  autoFocus
                />
              </div>
              <div className="max-h-60 overflow-y-auto divide-y divide-slate-100">
                {filteredCurrencies.length === 0 ? (
                  <div className="px-4 py-6 text-sm text-slate-500 text-center">
                    No matching currency found.
                  </div>
                ) : (
                  filteredCurrencies.map((c) => {
                    const selected = c.code === currency.code;
                    return (
                      <button
                        key={c.code}
                        type="button"
                        onClick={() => {
                          onChange({
                            mode: 'world',
                            code: c.code,
                            name: c.name,
                            symbol: c.symbol,
                            position: 'prefix',
                            decimals: c.decimals,
                            compact: currency.compact,
                          });
                          setDropdownOpen(false);
                          setSearch('');
                        }}
                        className={`w-full px-3.5 py-2.5 flex items-center justify-between text-left text-sm transition-colors cursor-pointer ${
                          selected
                            ? 'bg-emerald-50 text-emerald-900 font-semibold'
                            : 'hover:bg-slate-50 text-slate-800'
                        }`}
                      >
                        <span className="truncate">
                          <span className="font-mono w-12 inline-block">{c.code}</span>
                          <span>{c.name}</span>
                        </span>
                        <span className="font-mono text-xs text-slate-500 ml-2 shrink-0">
                          {c.symbol.trim()}
                        </span>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {CUSTOM_CURRENCY_PRESETS.map((preset) => (
              <button
                key={preset.code}
                type="button"
                onClick={() => onChange({ ...preset, compact: currency.compact })}
                className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                  currency.name === preset.name && currency.symbol === preset.symbol
                    ? 'border-emerald-700 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                }`}
              >
                {preset.name} ({preset.symbol})
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-600 block mb-1">
                Credit / Currency Name
              </span>
              <input
                type="text"
                value={currency.name}
                onChange={(e) =>
                  onChange({
                    ...currency,
                    name: e.target.value,
                    code: e.target.value.trim().toUpperCase().slice(0, 8) || 'CREDIT',
                  })
                }
                placeholder="e.g. Credits"
                className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 block mb-1">
                Symbol / Label
              </span>
              <input
                type="text"
                value={currency.symbol}
                maxLength={6}
                onChange={(e) => onChange({ ...currency, symbol: e.target.value })}
                placeholder="e.g. CR"
                className="w-full h-10 px-3 text-sm font-mono rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
              />
            </label>

            <label className="block">
              <span className="text-xs font-medium text-slate-600 block mb-1">
                Symbol Position
              </span>
              <select
                value={currency.position}
                onChange={(e) =>
                  onChange({
                    ...currency,
                    position: e.target.value === 'prefix' ? 'prefix' : 'suffix',
                  })
                }
                className="w-full h-10 px-3 text-sm rounded-lg border border-slate-300 bg-white focus:outline-none focus:border-emerald-700"
              >
                <option value="suffix">After number (500 CR)</option>
                <option value="prefix">Before number (★500)</option>
              </select>
            </label>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-5 pt-1 text-xs text-slate-600">
        <label className="inline-flex items-center gap-2 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={currency.compact}
            onChange={(e) => onChange({ ...currency, compact: e.target.checked })}
            className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
          />
          <span>Compact large numbers (10K, 1.5M)</span>
        </label>

        <label className="inline-flex items-center gap-2 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={currency.decimals > 0}
            onChange={(e) => onChange({ ...currency, decimals: e.target.checked ? 2 : 0 })}
            className="rounded border-slate-300 text-emerald-700 focus:ring-emerald-600"
          />
          <span>Show decimals (.00)</span>
        </label>
      </div>
    </div>
  );
}
