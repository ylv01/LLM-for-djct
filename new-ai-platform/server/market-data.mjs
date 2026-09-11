import { loadCompany } from './company.mjs';
import { WATCHLIST } from '../lib/market-engine.mjs';
import { loadAkshareSeries } from './akshare.mjs';
import {
  supplementSymbols,
  supplementFutures,
} from '../lib/futures-supplement.mjs';

export async function loadMarket(cutoff, force = false, historyDays = 180) {
  const company = await loadCompany(cutoff, WATCHLIST, historyDays);
  if (company.errors.length) {
    await new Promise((resolve) => setTimeout(resolve, 750));
    const failedIds = new Set(company.errors.map((e) => e.id));
    const retry = await loadCompany(
      cutoff,
      WATCHLIST.filter((a) => failedIds.has(a.id)),
      historyDays,
    );
    company.assets.push(...retry.assets);
    company.assets.sort(
      (a, b) =>
        WATCHLIST.findIndex((x) => x.id === a.id) -
        WATCHLIST.findIndex((x) => x.id === b.id),
    );
    company.errors = retry.errors;
  }
  const symbols = supplementSymbols(company.assets);
  if (!symbols.length) return company;
  let extra;
  try {
    extra = await loadAkshareSeries(symbols, force);
  } catch (error) {
    extra = {
      series: {},
      errors: Object.fromEntries(symbols.map((s) => [s, error.message])),
    };
  }
  return {
    ...company,
    assets: company.assets.map((asset) =>
      supplementFutures(asset, extra.series, extra.errors),
    ),
  };
}
