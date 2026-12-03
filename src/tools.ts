// Tool registry shared by the stdio and Cloudflare Worker entries.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import {
  compareDrugsSpending,
  getDatasetStats,
  getDrugSpendingTrend,
  InputError,
  REPO,
  searchByManufacturer,
  searchDrugSpending,
} from './core.js';
import type { FetchText } from './types.js';

export const VERSION = '1.0.0';

export const META = {
  alias: 'cms-medicare-drug-spending',
  metaDescription:
    'Live CMS Medicare Part D drug spending, claims, beneficiary counts, manufacturer breakdowns, and 5-year price trends over MCP.',
  intro:
    'Live CMS Medicare Part D Spending by Drug analytics covering 2020 through 2024 total spend, beneficiaries, claims, manufacturer breakdowns, and unit-cost CAGR.',
};

export const TOOL_INFO = [
  {
    name: 'search_drug_spending',
    blurb: 'Search CMS Medicare Part D drug spending records by brand name, generic name, or keyword.',
  },
  {
    name: 'get_drug_spending_trend',
    blurb: 'Retrieve the full 5-year (2020-2024) Medicare Part D spending, claims, beneficiary, and unit-cost CAGR trajectory for a drug.',
  },
  {
    name: 'search_by_manufacturer',
    blurb: 'List Medicare Part D drug spending rows attributed to a specific pharmaceutical manufacturer with combined 2024 spend.',
  },
  {
    name: 'compare_drugs_spending',
    blurb: 'Compare 2 to 4 Medicare Part D drugs side by side on 2024 spending, beneficiaries, per-patient cost, and 4-year CAGR.',
  },
  {
    name: 'get_dataset_stats',
    blurb: 'Inspect live CMS Medicare Part D dataset row counts, reporting years, and dataset UUID.',
  },
];

const RO = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

function ok(data: Record<string, unknown> & { summary: string }) {
  return {
    content: [{ type: 'text' as const, text: `${data.summary}\n\n${JSON.stringify(data, null, 2)}` }],
    structuredContent: data,
  };
}

function fail(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return {
    isError: true,
    content: [{ type: 'text' as const, text: `${e instanceof InputError ? 'Error' : 'Upstream CMS Medicare Data API error'}: ${msg}` }],
  };
}

const wrap = <A>(fn: (a: A) => Promise<Record<string, unknown> & { summary: string }>) => async (a: A) => {
  try {
    return ok(await fn(a));
  } catch (e) {
    return fail(e);
  }
};

export function createServer(fetchText: FetchText): McpServer {
  const server = new McpServer({ name: REPO, version: VERSION });

  server.registerTool(
    'search_drug_spending',
    {
      title: 'Search CMS Medicare Part D drug spending',
      description:
        'Search the live CMS Medicare Part D Spending by Drug dataset by brand name, generic name, or therapeutic keyword.',
      inputSchema: {
        query: z.string().min(2).describe('Brand or generic drug name (e.g. "Ozempic", "Eliquis", "Semaglutide").'),
        overall_only: z.boolean().optional().describe('Return only Overall aggregated rows (default true).'),
        limit: z.number().int().min(1).max(50).optional().describe('Max records to return (default 15, max 50).'),
      },
      annotations: { title: 'Search CMS Medicare Part D drug spending', ...RO },
    },
    wrap((a: any) => searchDrugSpending(fetchText, a))
  );

  server.registerTool(
    'get_drug_spending_trend',
    {
      title: 'Get 5-year Medicare drug spending trend',
      description:
        'Fetch year-by-year (2020 through 2024) Medicare Part D total spending, claims, beneficiaries, and weighted unit-cost CAGR for a drug.',
      inputSchema: {
        drug_name: z.string().min(2).describe('Brand or generic drug name (e.g. "Ozempic", "Eliquis").'),
      },
      annotations: { title: 'Get 5-year Medicare drug spending trend', ...RO },
    },
    wrap((a: any) => getDrugSpendingTrend(fetchText, a))
  );

  server.registerTool(
    'search_by_manufacturer',
    {
      title: 'Search Medicare drug spending by manufacturer',
      description:
        'Query CMS Medicare Part D drug spending rows attributed to a pharmaceutical manufacturer and aggregate 2024 spending.',
      inputSchema: {
        manufacturer: z.string().min(2).describe('Pharmaceutical manufacturer name (e.g. "Novo Nordisk", "Pfizer").'),
        limit: z.number().int().min(1).max(50).optional().describe('Max drug rows to return (default 20, max 50).'),
      },
      annotations: { title: 'Search Medicare drug spending by manufacturer', ...RO },
    },
    wrap((a: any) => searchByManufacturer(fetchText, a))
  );

  server.registerTool(
    'compare_drugs_spending',
    {
      title: 'Compare Medicare Part D drug spending',
      description:
        'Compare 2 to 4 prescription drugs side by side on 2024 Medicare Part D spending, beneficiaries, average spend per beneficiary, and 4-year unit-cost CAGR.',
      inputSchema: {
        drug_names: z
          .array(z.string().min(2))
          .min(2)
          .max(4)
          .describe('2 to 4 drug names to compare (e.g. ["Ozempic", "Eliquis"]).'),
      },
      annotations: { title: 'Compare Medicare Part D drug spending', ...RO },
    },
    wrap((a: any) => compareDrugsSpending(fetchText, a))
  );

  server.registerTool(
    'get_dataset_stats',
    {
      title: 'Get CMS Medicare Part D dataset stats',
      description:
        'Return live row counts, reporting year coverage, and dataset identifier for the CMS Medicare Part D Drug Spending dataset.',
      inputSchema: {},
      annotations: { title: 'Get CMS Medicare Part D dataset stats', ...RO },
    },
    wrap(() => getDatasetStats(fetchText))
  );

  return server;
}
