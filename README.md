# zoneru-check — Runet Website Hygiene & 152-FZ Technical Checker

Zero-dependency **GitHub Action** and **CLI** powered by the [ZONE RU Open Web Registry](https://zoneru.ru/) (`645,000+` active Russian business websites, `1.32M+` technical profiles, `63,000+` open FNS legal-entity profiles).

Automatically checks one or more domains in CI/CD or from your terminal for:
- **External foreign scripts (152-FZ technical signals):** Google Analytics / GTM, Google Fonts, reCAPTCHA, YouTube embeds, Meta Pixel, Cloudflare, Intercom, etc. + privacy policy & cookie notice detection.
- **Hosting localization:** ASN provider and hosting country (`RU` vs foreign).
- **Mail & web security hygiene:** MX provider, `SPF` / `DMARC`, `HSTS`, `IPv6`, `HTTP/2`, SSL issuer, `TTFB`.
- **Tech stack & SEO:** CMS / framework, web server, `robots.txt`, `sitemap.xml`, `JSON-LD`.
- **Open FNS legal-entity snapshot** (when linked to a 10-digit legal entity INN): revenue, staff, tax regime.

Works **free without an API key** (up to 60 requests/day per IP via `GET https://zoneru.ru/api/site.php`). Zero third-party npm dependencies — runs directly on Node.js 18–24+.

---

## Usage in GitHub Actions

Add a scheduled or post-deploy hygiene check to `.github/workflows/site-hygiene.yml`:

```yaml
name: Website Hygiene & 152-FZ Check

on:
  schedule:
    - cron: '0 6 * * 1' # Every Monday at 06:00 UTC
  workflow_dispatch:

jobs:
  zoneru-check:
    runs-on: ubuntu-latest
    steps:
      - name: Audit domain via ZONE RU
        id: audit
        uses: addxz342-jpg/zoneru-check@v1.0.0
        with:
          domain: 'legionsecurity.ru'
          # Optional strict gates (all default to 'false'):
          fail-on-foreign-scripts: 'true'
          fail-on-foreign-hosting: 'true'
          fail-on-no-dmarc: 'false'
          fail-on-no-privacy: 'false'
          # Optional API key for higher limits (60 req/day free without key):
          # api-key: ${{ secrets.ZONERU_API_KEY }}

      - name: Print outputs
        run: |
          echo "Hosting: ${{ steps.audit.outputs.host-country }} (${{ steps.audit.outputs.host-provider }})"
          echo "Foreign scripts: ${{ steps.audit.outputs.foreign-scripts-count }}"
          echo "Full card: ${{ steps.audit.outputs.catalog-url }}"
```

Every run automatically writes a clean **Markdown table** into the GitHub Actions **Job Summary** (`$GITHUB_STEP_SUMMARY`).

### Multi-domain audit

Pass a comma-separated list to audit several domains in one step:

```yaml
      - uses: addxz342-jpg/zoneru-check@v1.0.0
        with:
          domain: 'legionsecurity.ru, binomhol.ru'
```

---

## Usage as a CLI (`npx`)

Run from any terminal without installing anything:

```bash
# Basic domain hygiene report
npx zoneru-check legionsecurity.ru

# Fail with exit code 1 if external foreign scripts (152-FZ signals) are detected
npx zoneru-check binomhol.ru --fail-on-foreign-scripts

# Multiple domains + raw JSON output
npx zoneru-check legionsecurity.ru binomhol.ru --json

# Optional API key (or set ZONERU_API_KEY env var)
npx zoneru-check legionsecurity.ru --api-key zru_your_key
```

---

## Action Inputs

| Input | Required | Default | Description |
|---|---|---|---|
| `domain` | Yes | — | Domain or URL to check (comma-separated list supported). |
| `api-key` | No | `''` | Optional ZONE RU API key (`X-API-Key`). Not required for up to 60 free requests/day. |
| `fail-on-foreign-scripts` | No | `'false'` | Exit with error if external foreign script markers (`f152_cnt > 0`) are detected. |
| `fail-on-foreign-hosting` | No | `'false'` | Exit with error if hosting ASN country is detected and is not `RU`. |
| `fail-on-no-dmarc` | No | `'false'` | Exit with error if DMARC DNS record is not detected. |
| `fail-on-no-privacy` | No | `'false'` | Exit with error if no privacy policy link is detected on the homepage. |
| `fail-on-not-found` | No | `'false'` | Exit with error if the domain is not in the ZONE RU registry (`HTTP 404`). |

## Action Outputs

| Output | Description |
|---|---|
| `found` | `'true'` if the primary domain was found in the registry, otherwise `'false'`. |
| `foreign-scripts-count` | Number of detected external foreign script markers (152-FZ technical signals). |
| `foreign-scripts` | Comma-separated list of detected external foreign scripts. |
| `host-country` | Detected hosting ASN country code (e.g. `RU`, `DE`, `US`). |
| `host-provider` | Detected hosting provider / ASN name. |
| `cms` | Detected CMS / platform name. |
| `spf-dmarc` | Mail DNS flags (`SPF+DMARC`, `SPF`, `DMARC`, or empty). |
| `has-ipv6` | `'true'` / `'false'`. |
| `hsts` | `'true'` / `'false'`. |
| `catalog-url` | Direct URL to the website's full profile on `zoneru.ru`. |
| `json` | Raw JSON payload returned by the ZONE RU API. |

---

## Ecosystem & Links

- **Live Runet Analytics & 152-FZ Report:** https://zoneru.ru/analytics.php
- **REST JSON API v2 & Playground:** https://zoneru.ru/api-docs.php
- **OpenAPI 3.1 Specification:** https://zoneru.ru/openapi.json
- **MCP Server for AI Agents (Claude / Cursor / n8n):** https://zoneru.ru/mcp/ (`npx -y zoneru-mcp`)
- **Open 100K Runet Dataset (CC BY 4.0):** [Hugging Face](https://huggingface.co/datasets/Alexustik/runet-web-ecosystem-100k) · [Kaggle](https://www.kaggle.com/datasets/alivus/runet-web-ecosystem-2026-100k-websites-and-stack)

## License

MIT © [ZONE RU](https://zoneru.ru/)
