import { describe, expect, it } from 'vitest';
import {
  compareDrugsSpending,
  getDatasetStats,
  getDrugSpendingTrend,
  InputError,
  searchByManufacturer,
  searchDrugSpending,
} from '../src/core.js';
import { normalizeProtocolVersion } from '../src/worker.js';
import { TOOL_INFO } from '../src/tools.js';
import type { FetchText } from '../src/types.js';

const OZEMPIC_ROWS = JSON.stringify([
  {
    Brnd_Name: 'Ozempic',
    Gnrc_Name: 'Semaglutide',
    Tot_Mftr: '1',
    Mftr_Name: 'Overall',
    Tot_Spndng_2020: '1455812267.1',
    Tot_Spndng_2024: '9185000000.0',
    Tot_Clms_2024: '7200000',
    Tot_Benes_2024: '1450000',
    Avg_Spnd_Per_Bene_2024: '6334.48',
    Chg_Avg_Spnd_Per_Dsg_Unt_23_24: '0.035',
    CAGR_Avg_Spnd_Per_Dsg_Unt_20_24: '0.042',
  },
  {
    Brnd_Name: 'Ozempic',
    Gnrc_Name: 'Semaglutide',
    Tot_Mftr: '1',
    Mftr_Name: 'Novo Nordisk',
    Tot_Spndng_2024: '9185000000.0',
    Tot_Clms_2024: '7200000',
    Tot_Benes_2024: '1450000',
    Avg_Spnd_Per_Bene_2024: '6334.48',
    CAGR_Avg_Spnd_Per_Dsg_Unt_20_24: '0.042',
  },
]);

const ELIQUIS_ROWS = JSON.stringify([
  {
    Brnd_Name: 'Eliquis',
    Gnrc_Name: 'Apixaban',
    Tot_Mftr: '1',
    Mftr_Name: 'Overall',
    Tot_Spndng_2020: '9936000000.0',
    Tot_Spndng_2024: '18280000000.0',
    Tot_Clms_2024: '32000000',
    Tot_Benes_2024: '3900000',
    Avg_Spnd_Per_Bene_2024: '4687.18',
    CAGR_Avg_Spnd_Per_Dsg_Unt_20_24: '0.058',
  },
]);

const STATS_JSON = JSON.stringify({ found_rows: 14536, total_rows: 14536 });

const mockFetch: FetchText = async (url) => {
  if (url.endsWith('/data/stats')) return STATS_JSON;
  if (url.includes('Eliquis')) return ELIQUIS_ROWS;
  if (url.includes('data.cms.gov/data-api/v1/dataset/')) return OZEMPIC_ROWS;
  throw new Error(`Unexpected URL: ${url}`);
};

describe('cms-medicare-drug-spending-mcp', () => {
  it('registers all 5 expected tools', () => {
    expect(TOOL_INFO.map((t) => t.name)).toEqual([
      'search_drug_spending',
      'get_drug_spending_trend',
      'search_by_manufacturer',
      'compare_drugs_spending',
      'get_dataset_stats',
    ]);
  });

  it('searchDrugSpending filters to Overall by default', async () => {
    const res = await searchDrugSpending(mockFetch, { query: 'Ozempic' });
    expect(res.returned).toBe(1);
    expect(res.drugs[0].manufacturer).toBe('Overall');
    expect(res.drugs[0].spending_2024_usd).toBe(9185000000);
  });

  it('searchDrugSpending includes manufacturer rows when overall_only is false', async () => {
    const res = await searchDrugSpending(mockFetch, { query: 'Ozempic', overall_only: false });
    expect(res.returned).toBe(2);
  });

  it('searchDrugSpending rejects short query', async () => {
    await expect(searchDrugSpending(mockFetch, { query: 'a' })).rejects.toThrow(InputError);
  });

  it('getDrugSpendingTrend returns 5-year series and CAGR', async () => {
    const res = await getDrugSpendingTrend(mockFetch, { drug_name: 'Ozempic' });
    expect(res.found).toBe(true);
    expect(res.drug?.yearly.length).toBe(5);
    expect(res.drug?.unit_cost_cagr_2020_2024_pct).toBe(4.2);
  });

  it('searchByManufacturer filters out Overall rows and totals 2024 spend', async () => {
    const res = await searchByManufacturer(mockFetch, { manufacturer: 'Novo Nordisk' });
    expect(res.returned).toBe(1);
    expect(res.combined_2024_spending_usd).toBe(9185000000);
  });

  it('compareDrugsSpending compares multiple drugs side by side', async () => {
    const res = await compareDrugsSpending(mockFetch, { drug_names: ['Ozempic', 'Eliquis'] });
    expect(res.drugs.length).toBe(2);
    expect(res.drugs[0].brand_name).toBe('Ozempic');
    expect(res.drugs[1].brand_name).toBe('Eliquis');
  });

  it('compareDrugsSpending rejects fewer than 2 drugs', async () => {
    await expect(compareDrugsSpending(mockFetch, { drug_names: ['Ozempic'] })).rejects.toThrow(InputError);
  });

  it('getDatasetStats returns total row count and reporting years', async () => {
    const res = await getDatasetStats(mockFetch);
    expect(res.total_rows).toBe(14536);
    expect(res.reporting_years).toEqual(['2020', '2021', '2022', '2023', '2024']);
  });

  it('normalizeProtocolVersion clamps 2026-07-28 to SDK version', () => {
    const req = new Request('https://example.com/mcp', {
      method: 'POST',
      headers: { 'mcp-protocol-version': '2026-07-28' },
    });
    const norm = normalizeProtocolVersion(req);
    expect(norm.headers.get('mcp-protocol-version')).not.toBe('2026-07-28');
  });
});
