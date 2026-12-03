// Pure domain logic for CMS Medicare Part D Drug Spending Data API (data.cms.gov/data-api/v1/dataset/).
import type { FetchText } from './types.js';

export const REPO = 'cms-medicare-drug-spending-mcp';
export const BUNDLE_URL = `https://mcp.zovo.one/buy/bundle?src=gh.${REPO}`;
export const CHECK_URL = 'https://www.mcpstamp.com/check/';
export const SERVICES_URL = 'https://www.mcpstamp.com/services/#audit';
export const FREE_SERVERS_URL = 'https://www.mcpstamp.com/free-servers/';

export const CMS_PART_D_DATASET_ID = '7e0b4365-fd63-4a29-8f5e-e0ac9f66a81b';
export const CMS_DATA_BASE = `https://data.cms.gov/data-api/v1/dataset/${CMS_PART_D_DATASET_ID}/data`;
export const YEARS = ['2020', '2021', '2022', '2023', '2024'] as const;

export class InputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InputError';
  }
}

type RawCmsRow = Record<string, string | undefined>;

export interface YearlyMetrics {
  year: number;
  total_spending_usd: number | null;
  total_dosage_units: number | null;
  total_claims: number | null;
  total_beneficiaries: number | null;
  avg_spend_per_dosage_unit_usd: number | null;
  avg_spend_per_claim_usd: number | null;
  avg_spend_per_beneficiary_usd: number | null;
}

export interface DrugSpendingRecord {
  brand_name: string;
  generic_name: string;
  manufacturer: string;
  manufacturer_count: number | null;
  spending_2024_usd: number | null;
  beneficiaries_2024: number | null;
  claims_2024: number | null;
  avg_spend_per_beneficiary_2024_usd: number | null;
  unit_cost_change_2023_2024_pct: number | null;
  unit_cost_cagr_2020_2024_pct: number | null;
  yearly: YearlyMetrics[];
}

function num(v: string | undefined): number | null {
  if (v === undefined || v === null || v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}

function pct(v: string | undefined): number | null {
  if (v === undefined || v === null || v.trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 10000) / 100 : null;
}

export function normalizeCmsRow(row: RawCmsRow): DrugSpendingRecord {
  const yearly: YearlyMetrics[] = YEARS.map((y) => ({
    year: Number(y),
    total_spending_usd: num(row[`Tot_Spndng_${y}`]),
    total_dosage_units: num(row[`Tot_Dsg_Unts_${y}`]),
    total_claims: num(row[`Tot_Clms_${y}`]),
    total_beneficiaries: num(row[`Tot_Benes_${y}`]),
    avg_spend_per_dosage_unit_usd: num(row[`Avg_Spnd_Per_Dsg_Unt_Wghtd_${y}`]),
    avg_spend_per_claim_usd: num(row[`Avg_Spnd_Per_Clm_${y}`]),
    avg_spend_per_beneficiary_usd: num(row[`Avg_Spnd_Per_Bene_${y}`]),
  }));
  const y24 = yearly[yearly.length - 1];
  return {
    brand_name: (row.Brnd_Name ?? '').trim(),
    generic_name: (row.Gnrc_Name ?? '').trim(),
    manufacturer: (row.Mftr_Name ?? '').trim(),
    manufacturer_count: num(row.Tot_Mftr),
    spending_2024_usd: y24.total_spending_usd,
    beneficiaries_2024: y24.total_beneficiaries,
    claims_2024: y24.total_claims,
    avg_spend_per_beneficiary_2024_usd: y24.avg_spend_per_beneficiary_usd,
    unit_cost_change_2023_2024_pct: pct(row.Chg_Avg_Spnd_Per_Dsg_Unt_23_24),
    unit_cost_cagr_2020_2024_pct: pct(row.CAGR_Avg_Spnd_Per_Dsg_Unt_20_24),
    yearly,
  };
}

function formatUsd(n: number | null): string {
  if (n === null) return 'n/a';
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  return `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
}

async function queryCms(fetchText: FetchText, params: Record<string, string>): Promise<{ rows: DrugSpendingRecord[]; source_url: string }> {
  const qs = new URLSearchParams(params);
  const url = `${CMS_DATA_BASE}?${qs.toString()}`;
  const raw = JSON.parse(await fetchText(url, { cacheTtl: 3600 })) as RawCmsRow[];
  const rows = Array.isArray(raw) ? raw.map(normalizeCmsRow) : [];
  return { rows, source_url: url };
}

export async function searchDrugSpending(
  fetchText: FetchText,
  args: { query: string; overall_only?: boolean; limit?: number }
) {
  const query = args.query.trim();
  if (query.length < 2) throw new InputError('query must be at least 2 characters (e.g. "Ozempic", "Semaglutide").');
  const limit = Math.min(Math.max(1, args.limit ?? 15), 50);
  const overallOnly = args.overall_only ?? true;
  const fetchSize = overallOnly ? Math.min(limit * 3, 100) : limit;
  const { rows, source_url } = await queryCms(fetchText, { keyword: query, size: String(fetchSize) });
  const filtered = overallOnly ? rows.filter((r) => r.manufacturer.toLowerCase() === 'overall') : rows;
  const items = (filtered.length > 0 ? filtered : rows).slice(0, limit);
  const top = items[0];
  return {
    summary: top
      ? `Found ${items.length} Medicare Part D record(s) for "${query}". Top match: ${top.brand_name} (${top.generic_name}) with 2024 spend ${formatUsd(top.spending_2024_usd)}.`
      : `No Medicare Part D drug spending records matched "${query}".`,
    query,
    returned: items.length,
    drugs: items.map((d) => ({
      brand_name: d.brand_name,
      generic_name: d.generic_name,
      manufacturer: d.manufacturer,
      spending_2024_usd: d.spending_2024_usd,
      beneficiaries_2024: d.beneficiaries_2024,
      claims_2024: d.claims_2024,
      avg_spend_per_beneficiary_2024_usd: d.avg_spend_per_beneficiary_2024_usd,
      unit_cost_change_2023_2024_pct: d.unit_cost_change_2023_2024_pct,
      unit_cost_cagr_2020_2024_pct: d.unit_cost_cagr_2020_2024_pct,
    })),
    source_url,
  };
}

export async function getDrugSpendingTrend(fetchText: FetchText, args: { drug_name: string }) {
  const name = args.drug_name.trim();
  if (name.length < 2) throw new InputError('drug_name must be at least 2 characters.');
  const { rows, source_url } = await queryCms(fetchText, { keyword: name, size: '25' });
  const lower = name.toLowerCase();
  const match =
    rows.find((r) => r.manufacturer.toLowerCase() === 'overall' && r.brand_name.toLowerCase() === lower) ??
    rows.find((r) => r.manufacturer.toLowerCase() === 'overall' && (r.brand_name.toLowerCase().includes(lower) || r.generic_name.toLowerCase().includes(lower))) ??
    rows[0] ??
    null;
  if (!match) {
    return {
      summary: `No Medicare Part D 5-year spending trend found for "${name}".`,
      found: false,
      drug: null,
      source_url,
    };
  }
  const y20 = match.yearly.find((y) => y.year === 2020)?.total_spending_usd ?? null;
  const y24 = match.spending_2024_usd;
  return {
    summary: `${match.brand_name} (${match.generic_name}, ${match.manufacturer}): Medicare Part D spend ${formatUsd(y20)} (2020) to ${formatUsd(y24)} (2024), 4Y unit-cost CAGR ${match.unit_cost_cagr_2020_2024_pct ?? 'n/a'}%.`,
    found: true,
    drug: match,
    source_url,
  };
}

export async function searchByManufacturer(fetchText: FetchText, args: { manufacturer: string; limit?: number }) {
  const mftr = args.manufacturer.trim();
  if (mftr.length < 2) throw new InputError('manufacturer must be at least 2 characters (e.g. "Novo Nordisk", "Pfizer").');
  const limit = Math.min(Math.max(1, args.limit ?? 20), 50);
  const { rows, source_url } = await queryCms(fetchText, { keyword: mftr, size: String(Math.min(limit * 2, 100)) });
  const lower = mftr.toLowerCase();
  const matched = rows
    .filter((r) => r.manufacturer.toLowerCase().includes(lower) && r.manufacturer.toLowerCase() !== 'overall')
    .slice(0, limit);
  const total2024 = matched.reduce((acc, r) => acc + (r.spending_2024_usd ?? 0), 0);
  return {
    summary: matched.length
      ? `Found ${matched.length} Medicare Part D drug(s) for manufacturer "${mftr}" totaling ${formatUsd(total2024)} in 2024 spend.`
      : `No manufacturer-specific Medicare Part D rows matched "${mftr}".`,
    manufacturer_query: mftr,
    returned: matched.length,
    combined_2024_spending_usd: Math.round(total2024 * 100) / 100,
    drugs: matched.map((d) => ({
      brand_name: d.brand_name,
      generic_name: d.generic_name,
      manufacturer: d.manufacturer,
      spending_2024_usd: d.spending_2024_usd,
      beneficiaries_2024: d.beneficiaries_2024,
      claims_2024: d.claims_2024,
      unit_cost_cagr_2020_2024_pct: d.unit_cost_cagr_2020_2024_pct,
    })),
    source_url,
  };
}

export async function compareDrugsSpending(fetchText: FetchText, args: { drug_names: string[] }) {
  if (!Array.isArray(args.drug_names) || args.drug_names.length < 2 || args.drug_names.length > 4) {
    throw new InputError('Provide between 2 and 4 drug names to compare.');
  }
  const names = args.drug_names.map((n) => n.trim());
  if (names.some((n) => n.length < 2)) throw new InputError('Every drug name must be at least 2 characters.');
  const comparisons = await Promise.all(
    names.map(async (drugName) => {
      const res = await getDrugSpendingTrend(fetchText, { drug_name: drugName });
      const d = res.drug;
      return {
        query: drugName,
        found: res.found,
        brand_name: d?.brand_name ?? null,
        generic_name: d?.generic_name ?? null,
        spending_2024_usd: d?.spending_2024_usd ?? null,
        beneficiaries_2024: d?.beneficiaries_2024 ?? null,
        avg_spend_per_beneficiary_2024_usd: d?.avg_spend_per_beneficiary_2024_usd ?? null,
        unit_cost_cagr_2020_2024_pct: d?.unit_cost_cagr_2020_2024_pct ?? null,
      };
    })
  );
  return {
    summary: `Compared ${comparisons.length} Medicare Part D drugs: ${comparisons.map((c) => `${c.brand_name ?? c.query}=${formatUsd(c.spending_2024_usd)}`).join(', ')}.`,
    drugs: comparisons,
    source_url: CMS_DATA_BASE,
  };
}

export async function getDatasetStats(fetchText: FetchText) {
  const url = `${CMS_DATA_BASE}/stats`;
  const raw = JSON.parse(await fetchText(url, { cacheTtl: 3600 })) as { found_rows?: number; total_rows?: number };
  return {
    summary: `CMS Medicare Part D Spending by Drug dataset (${CMS_PART_D_DATASET_ID}): ${raw.total_rows ?? 'unknown'} total rows covering 2020 through 2024.`,
    dataset_id: CMS_PART_D_DATASET_ID,
    total_rows: raw.total_rows ?? null,
    found_rows: raw.found_rows ?? null,
    reporting_years: [...YEARS],
    source_url: url,
  };
}
