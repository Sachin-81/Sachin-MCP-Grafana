/**
 * GRAFANA MCP SERVER
 *
 * Enables querying Grafana datasources from VS Code Copilot Chat.
 * Supports: Hydrolix/ClickHouse (SQL), Prometheus (PromQL), and any Grafana datasource.
 *
 * CONFIGURATION (via environment variables):
 * - GRAFANA_URL: Your Grafana instance URL
 * - GRAFANA_API_KEY: Service Account Token (starts with glsa_...)
 * - GRAFANA_DATASOURCE_UID: Default datasource UID for SQL queries
 * - GRAFANA_PROM_DATASOURCE_UID: Default Prometheus datasource UID (optional)
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ErrorCode,
  ListToolsRequestSchema,
  McpError,
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';

// =============================================================================
// CONFIGURATION - All values come from environment variables (NO hardcoded secrets)
// =============================================================================

interface GrafanaConfig {
  url: string;
  apiKey: string;
  datasourceUid: string;
  promDatasourceUid: string;
}

function getConfig(): GrafanaConfig {
  const url = process.env.GRAFANA_URL;
  const apiKey = process.env.GRAFANA_API_KEY;

  if (!url) {
    throw new Error('GRAFANA_URL environment variable is required (e.g., https://your-org.grafana.net)');
  }
  if (!apiKey) {
    throw new Error('GRAFANA_API_KEY environment variable is required (Service Account Token)');
  }

  return {
    url,
    apiKey,
    datasourceUid: process.env.GRAFANA_DATASOURCE_UID || '',
    promDatasourceUid: process.env.GRAFANA_PROM_DATASOURCE_UID || '',
  };
}

// =============================================================================
// GRAFANA API CLIENT
// =============================================================================

/**
 * Execute a SQL query against a Grafana datasource (Hydrolix, ClickHouse, etc.)
 */
async function executeSqlQuery(
  rawSql: string,
  fromTime: string,
  toTime: string,
  datasourceUid?: string,
  datasourceType?: string,
  maxDataPoints: number = 1000
): Promise<any> {
  const config = getConfig();
  const uid = datasourceUid || config.datasourceUid;

  if (!uid) {
    throw new Error('No datasource UID provided. Set GRAFANA_DATASOURCE_UID or pass datasourceUid parameter.');
  }

  const now = Date.now();
  const fromMs = parseTimeToMs(fromTime, now);
  const toMs = parseTimeToMs(toTime, now);

  const requestBody = {
    queries: [
      {
        refId: 'A',
        datasource: {
          type: datasourceType || 'hydrolix-hydrolix-datasource',
          uid: uid,
        },
        rawSql: rawSql,
        format: 1,
        maxDataPoints: maxDataPoints,
      },
    ],
    from: fromMs.toString(),
    to: toMs.toString(),
  };

  const response = await fetch(`${config.url}/api/ds/query`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify(requestBody),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Grafana API error (${response.status}): ${errorText}`);
  }

  return response.json();
}

/**
 * Execute a PromQL query against a Prometheus/GMP datasource
 */
async function executePromQuery(
  promql: string,
  fromTime: string = 'now-30m',
  toTime: string = 'now',
  step: string = '1m',
  datasourceUid?: string
): Promise<any> {
  const config = getConfig();
  const uid = datasourceUid || config.promDatasourceUid;

  if (!uid) {
    throw new Error('No Prometheus datasource UID. Set GRAFANA_PROM_DATASOURCE_UID or pass datasourceUid parameter.');
  }

  const now = Date.now();
  const fromMs = parseTimeToMs(fromTime, now);
  const toMs = parseTimeToMs(toTime, now);

  const requestBody = {
    queries: [
      {
        refId: 'A',
        datasource: {
          type: 'prometheus',
          uid: uid,
        },
        expr: promql,
        instant: false,
        range: true,
        intervalMs: parseStepToMs(step),
        maxDataPoints: 1000,
      },
    ],
    from: fromMs.toString(),
    to: toMs.toString(),
  };

  const response = await fetch(`${config.url}/api/ds/query`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${config.apiKey}`,
    },
    body: JSON.stringify(requestBody),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`Grafana API error (${response.status}): ${errorText}`);
  }

  return response.json();
}

// =============================================================================
// TIME HELPERS
// =============================================================================

function parseTimeToMs(timeStr: string, now: number): number {
  if (timeStr === 'now') return now;

  // Handle relative time like "now-30m", "now-1h", "now-7d"
  const relativeMatch = timeStr.match(/^now-(\d+)([mhdw])$/);
  if (relativeMatch) {
    const value = parseInt(relativeMatch[1]);
    const unit = relativeMatch[2];
    const multipliers: Record<string, number> = {
      'm': 60 * 1000,
      'h': 60 * 60 * 1000,
      'd': 24 * 60 * 60 * 1000,
      'w': 7 * 24 * 60 * 60 * 1000,
    };
    return now - (value * multipliers[unit]);
  }

  // Handle ISO date string or epoch
  const parsed = Date.parse(timeStr);
  if (!isNaN(parsed)) return parsed;

  return now;
}

function parseStepToMs(step: string): number {
  const match = step.match(/^(\d+)([smh])$/);
  if (!match) return 60000;
  const value = parseInt(match[1]);
  const unit = match[2];
  const multipliers: Record<string, number> = {
    's': 1000,
    'm': 60 * 1000,
    'h': 60 * 60 * 1000,
  };
  return value * multipliers[unit];
}

// =============================================================================
// RESULT FORMATTING
// =============================================================================

function formatGrafanaResult(data: any): string {
  try {
    const results = data?.results?.A;
    if (!results) return JSON.stringify(data, null, 2);

    // Handle frame-based responses
    if (results.frames && results.frames.length > 0) {
      const frame = results.frames[0];
      const fields = frame.schema?.fields || [];
      const values = frame.data?.values || [];

      if (fields.length === 0) return 'No data returned';

      // Build table output
      const headers = fields.map((f: any) => f.name);
      const rows: string[][] = [];

      const numRows = values[0]?.length || 0;
      for (let i = 0; i < Math.min(numRows, 100); i++) {
        const row = values.map((col: any[]) => {
          const val = col[i];
          if (val === null || val === undefined) return 'null';
          if (typeof val === 'number') return val.toLocaleString();
          return String(val);
        });
        rows.push(row);
      }

      let output = `Query returned ${numRows} rows\n\n`;
      output += headers.join(' | ') + '\n';
      output += headers.map(() => '---').join(' | ') + '\n';
      rows.forEach(row => {
        output += row.join(' | ') + '\n';
      });

      if (numRows > 100) {
        output += `\n... (showing first 100 of ${numRows} rows)`;
      }

      return output;
    }

    return JSON.stringify(results, null, 2);
  } catch (e) {
    return JSON.stringify(data, null, 2);
  }
}

// =============================================================================
// TOOL SCHEMAS
// =============================================================================

const sqlQuerySchema = z.object({
  query: z.string().describe('SQL query to execute (use $__timeFilter(timestamp) for time range)'),
  from: z.string().optional().default('now-1h').describe('Start time (e.g., now-1h, now-30m, now-7d)'),
  to: z.string().optional().default('now').describe('End time (e.g., now)'),
  datasourceUid: z.string().optional().describe('Datasource UID (uses default if not specified)'),
  datasourceType: z.string().optional().describe('Datasource type (e.g., hydrolix-hydrolix-datasource, grafana-clickhouse-datasource)'),
});

const promQuerySchema = z.object({
  query: z.string().describe('PromQL expression to execute'),
  from: z.string().optional().default('now-30m').describe('Start time'),
  to: z.string().optional().default('now').describe('End time'),
  step: z.string().optional().default('1m').describe('Query step interval (e.g., 15s, 1m, 5m)'),
  datasourceUid: z.string().optional().describe('Prometheus datasource UID (uses default if not specified)'),
});

const cdnMetricsSchema = z.object({
  metric: z.enum([
    'status_codes',
    'cache_hit_ratio',
    'top_ips',
    'top_paths',
    'errors',
    'response_times',
    'bandwidth'
  ]).describe('The CDN metric to query'),
  from: z.string().optional().default('now-1h').describe('Start time'),
  to: z.string().optional().default('now').describe('End time'),
  hostname: z.string().optional().describe('Filter by hostname'),
  limit: z.number().optional().default(20).describe('Number of results to return'),
});

const ipCheckSchema = z.object({
  ip: z.string().describe('IP address to check in logs'),
  from: z.string().optional().default('now-1h').describe('Start time to search'),
  to: z.string().optional().default('now').describe('End time to search'),
});

// =============================================================================
// CDN METRIC QUERY TEMPLATES (generic - works with any CDN log table)
// =============================================================================

function getCdnMetricQuery(metric: string, hostname?: string, limit: number = 20): string {
  const hostnameFilter = hostname ? `AND hostname = '${hostname}'` : '';

  switch (metric) {
    case 'status_codes':
      return `SELECT statusCode, count(*) as count FROM cdn_logs WHERE $__timeFilter(timestamp) ${hostnameFilter} GROUP BY statusCode ORDER BY count DESC`;
    case 'cache_hit_ratio':
      return `SELECT cacheStatus, count(*) as count, round(count(*) * 100.0 / sum(count(*)) OVER(), 2) as percentage FROM cdn_logs WHERE $__timeFilter(timestamp) ${hostnameFilter} GROUP BY cacheStatus ORDER BY count DESC`;
    case 'top_ips':
      return `SELECT clientIP, count(*) as requests FROM cdn_logs WHERE $__timeFilter(timestamp) ${hostnameFilter} GROUP BY clientIP ORDER BY requests DESC LIMIT ${limit}`;
    case 'top_paths':
      return `SELECT path, count(*) as requests FROM cdn_logs WHERE $__timeFilter(timestamp) ${hostnameFilter} GROUP BY path ORDER BY requests DESC LIMIT ${limit}`;
    case 'errors':
      return `SELECT statusCode, path, count(*) as count FROM cdn_logs WHERE $__timeFilter(timestamp) AND statusCode >= 400 ${hostnameFilter} GROUP BY statusCode, path ORDER BY count DESC LIMIT ${limit}`;
    case 'response_times':
      return `SELECT path, avg(responseTime) as avg_ms, quantile(0.95)(responseTime) as p95_ms, count(*) as requests FROM cdn_logs WHERE $__timeFilter(timestamp) ${hostnameFilter} GROUP BY path ORDER BY avg_ms DESC LIMIT ${limit}`;
    case 'bandwidth':
      return `SELECT toStartOfMinute(timestamp) as minute, sum(bytes) / 1024 / 1024 as mb FROM cdn_logs WHERE $__timeFilter(timestamp) ${hostnameFilter} GROUP BY minute ORDER BY minute`;
    default:
      throw new Error(`Unknown metric: ${metric}`);
  }
}

// =============================================================================
// MCP SERVER SETUP
// =============================================================================

const server = new Server(
  { name: 'grafana-mcp-server', version: '1.0.0' },
  { capabilities: { tools: {} } }
);

// Register available tools
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: 'query_sql',
        description: 'Execute a SQL query against a Grafana datasource (Hydrolix, ClickHouse, etc.). Returns formatted results.',
        inputSchema: zodToJsonSchema(sqlQuerySchema) as any,
      },
      {
        name: 'query_prometheus',
        description: 'Execute a PromQL query against a Prometheus/GMP datasource via Grafana.',
        inputSchema: zodToJsonSchema(promQuerySchema) as any,
      },
      {
        name: 'query_cdn_metrics',
        description: 'Run predefined CDN log analytics queries: status codes, cache hit ratio, top IPs, top paths, errors, response times, bandwidth.',
        inputSchema: zodToJsonSchema(cdnMetricsSchema) as any,
      },
      {
        name: 'check_ip_in_logs',
        description: 'Search for a specific IP address in CDN/access logs to see its activity.',
        inputSchema: zodToJsonSchema(ipCheckSchema) as any,
      },
    ],
  };
});

// Handle tool calls
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    let result: string;

    switch (name) {
      case 'query_sql': {
        const params = sqlQuerySchema.parse(args);
        const data = await executeSqlQuery(
          params.query,
          params.from,
          params.to,
          params.datasourceUid,
          params.datasourceType
        );
        result = formatGrafanaResult(data);
        break;
      }

      case 'query_prometheus': {
        const params = promQuerySchema.parse(args);
        const data = await executePromQuery(
          params.query,
          params.from,
          params.to,
          params.step,
          params.datasourceUid
        );
        result = formatGrafanaResult(data);
        break;
      }

      case 'query_cdn_metrics': {
        const params = cdnMetricsSchema.parse(args);
        const sql = getCdnMetricQuery(params.metric, params.hostname, params.limit);
        const data = await executeSqlQuery(sql, params.from, params.to);
        result = `CDN Metric: ${params.metric}\nQuery: ${sql}\n\n${formatGrafanaResult(data)}`;
        break;
      }

      case 'check_ip_in_logs': {
        const params = ipCheckSchema.parse(args);
        const sql = `SELECT timestamp, statusCode, path, hostname, userAgent, bytes FROM cdn_logs WHERE clientIP = '${params.ip}' AND $__timeFilter(timestamp) ORDER BY timestamp DESC LIMIT 50`;
        const data = await executeSqlQuery(sql, params.from, params.to);
        result = `IP Check: ${params.ip}\n\n${formatGrafanaResult(data)}`;
        break;
      }

      default:
        throw new McpError(ErrorCode.MethodNotFound, `Unknown tool: ${name}`);
    }

    return { content: [{ type: 'text', text: result }] };
  } catch (error) {
    if (error instanceof z.ZodError) {
      throw new McpError(
        ErrorCode.InvalidParams,
        `Validation error: ${error.errors.map(e => `${e.path.join('.')}: ${e.message}`).join(', ')}`
      );
    }
    if (error instanceof McpError) throw error;
    throw new McpError(
      ErrorCode.InternalError,
      `Error: ${error instanceof Error ? error.message : String(error)}`
    );
  }
});

// =============================================================================
// START SERVER
// =============================================================================

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('Grafana MCP Server running on stdio');
}

main().catch((error) => {
  console.error('Fatal error:', error);
  process.exit(1);
});
