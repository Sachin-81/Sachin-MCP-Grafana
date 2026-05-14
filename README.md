# Grafana MCP Server

Query Grafana dashboards and datasources directly from VS Code Copilot Chat. Run PromQL, SQL (Hydrolix/ClickHouse), and explore metrics without opening a browser.

## What This Does

This MCP server connects to your Grafana instance and lets you:
- Query any Grafana datasource (Prometheus, Hydrolix, ClickHouse, etc.)
- Get CDN traffic metrics and summaries
- Check if IPs are blocked
- Query log data via SQL (if using Hydrolix/ClickHouse datasource)

## Prerequisites

- **Node.js** 18 or higher
- A **Grafana instance** (Cloud or self-hosted)
- A **Grafana Service Account Token** (API key)

## How to Get a Grafana API Key

1. Go to your Grafana instance → **Administration** → **Service Accounts**
2. Click **Add Service Account**
3. Name it (e.g., `mcp-readonly`)
4. Set role to **Viewer** (read-only access)
5. Click **Add Service Account Token**
6. Copy the token (starts with `glsa_...`)
7. Save it somewhere safe - you'll need it for the config

## Setup (Mac)

```bash
# 1. Clone this repo
git clone https://github.com/Sachin-81/Sachin-MCP-Grafana.git
cd Sachin-MCP-Grafana

# 2. Install dependencies
npm install

# 3. Build
npm run build
```

## Setup (Windows)

```powershell
# 1. Clone this repo
git clone https://github.com/Sachin-81/Sachin-MCP-Grafana.git
cd Sachin-MCP-Grafana

# 2. Install dependencies
npm install

# 3. Build
npm run build
```

## Add to VS Code MCP Config

**Mac:**
```json
{
  "grafana": {
    "type": "stdio",
    "command": "node",
    "args": ["/Users/YOUR_USERNAME/Sachin-MCP-Grafana/build/index.js"],
    "env": {
      "GRAFANA_URL": "https://your-org.grafana.net",
      "GRAFANA_API_KEY": "your-grafana-service-account-token",
      "GRAFANA_DATASOURCE_UID": "your-datasource-uid"
    }
  }
}
```

**Windows:**
```json
{
  "grafana": {
    "type": "stdio",
    "command": "node",
    "args": ["C:\\Users\\YOUR_USERNAME\\Sachin-MCP-Grafana\\build\\index.js"],
    "env": {
      "GRAFANA_URL": "https://your-org.grafana.net",
      "GRAFANA_API_KEY": "your-grafana-service-account-token",
      "GRAFANA_DATASOURCE_UID": "your-datasource-uid"
    }
  }
}
```

## Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `GRAFANA_URL` | Yes | Your Grafana instance URL (e.g., `https://myorg.grafana.net`) |
| `GRAFANA_API_KEY` | Yes | Service Account Token (starts with `glsa_...`) |
| `GRAFANA_DATASOURCE_UID` | No | Default datasource UID for queries |

## How to Find Your Datasource UID

1. Go to Grafana → **Connections** → **Data sources**
2. Click on your datasource
3. The UID is in the URL: `https://your-org.grafana.net/connections/datasources/edit/THE_UID_IS_HERE`

## Available Tools

| Tool | Description |
|------|-------------|
| `query_cdn_metrics` | Query CDN traffic metrics (hits, bytes, errors) |
| `get_cdn_summary` | Get a summary of CDN performance |
| `query_hydrolix` | Run SQL queries against Hydrolix/ClickHouse datasource |
| `check_ip_blocked` | Check if a specific IP is blocked in logs |

## Example Usage (in Copilot Chat)

```
"Show me CDN traffic for the last hour"
→ Queries Prometheus for CDN metrics

"Run SQL: SELECT count(*) FROM cdn_logs WHERE status = 503 AND timestamp > now() - INTERVAL 1 HOUR"
→ Runs SQL query via Hydrolix datasource

"Is IP 1.2.3.4 being blocked?"
→ Searches logs for the IP
```

## How It Works

```
┌────────────────────────────────────────┐
│  VS Code + Copilot Chat                │
│  "Show CDN errors last hour"           │
└──────────────┬─────────────────────────┘
               │ MCP Protocol (stdio)
               ▼
┌────────────────────────────────────────┐
│  Grafana MCP Server                    │
│  Translates request to Grafana API     │
└──────────────┬─────────────────────────┘
               │ Grafana HTTP API
               ▼
┌────────────────────────────────────────┐
│  Grafana Instance                      │
│  → Prometheus (metrics)                │
│  → Hydrolix/ClickHouse (logs/SQL)      │
└────────────────────────────────────────┘
```

## Security Notes

- **API key is stored in VS Code MCP config only** - never in this repo
- Use a **Viewer** role service account for read-only access
- The token never leaves your machine (local stdio communication)
- You can rotate/revoke the token anytime in Grafana

## Troubleshooting

| Problem | Solution |
|---------|----------|
| `401 Unauthorized` | Your API key is invalid - regenerate in Grafana |
| `403 Forbidden` | Service account needs Viewer role on the datasource |
| `Connection refused` | Check GRAFANA_URL is correct and accessible |
| `Datasource not found` | Verify GRAFANA_DATASOURCE_UID in Grafana UI |

## License

MIT
