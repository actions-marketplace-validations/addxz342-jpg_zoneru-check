#!/usr/bin/env node
'use strict';

/**
 * zoneru-check — Official GitHub Action & zero-dependency CLI for ZONE RU (https://zoneru.ru).
 * Checks Russian websites for external foreign scripts (152-FZ technical signals),
 * hosting localization (ASN/country), mail security (MX/SPF/DMARC), IPv6, HSTS, CMS, and FNS open data.
 *
 * Works with zero external dependencies on Node.js 18–24+.
 */

const fs = require('node:fs');
const os = require('node:os');

const API_BASE = 'https://zoneru.ru/api/site.php';
const VERSION = '1.0.0';

function isGitHubActions() {
  return process.env.GITHUB_ACTIONS === 'true';
}

function parseBool(val) {
  if (typeof val === 'boolean') return val;
  const s = String(val ?? '').trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'yes';
}

function getActionInput(name) {
  const key = 'INPUT_' + name.replace(/ /g, '_').toUpperCase();
  return (process.env[key] ?? '').trim();
}

function normalizeDomain(raw) {
  let d = String(raw || '').trim().toLowerCase();
  d = d.replace(/^https?:\/\//, '').replace(/^www\./, '');
  d = d.split(/[/?#]/)[0];
  d = d.replace(/:\d+$/, '');
  return d;
}

function setGitHubOutput(name, value) {
  const outFile = process.env.GITHUB_OUTPUT;
  if (!outFile) return;
  const str = String(value ?? '');
  if (str.includes('\n') || str.includes('\r')) {
    const delim = 'EOF_' + Math.random().toString(36).slice(2, 12);
    fs.appendFileSync(outFile, `${name}<<${delim}${os.EOL}${str}${os.EOL}${delim}${os.EOL}`, 'utf8');
  } else {
    fs.appendFileSync(outFile, `${name}=${str}${os.EOL}`, 'utf8');
  }
}

function appendStepSummary(md) {
  const sumFile = process.env.GITHUB_STEP_SUMMARY;
  if (!sumFile) return;
  fs.appendFileSync(sumFile, md + '\n', 'utf8');
}

function printHelp() {
  console.log(`zoneru-check v${VERSION} — Runet Website Hygiene & 152-FZ Technical Checker (https://zoneru.ru)

Usage:
  npx zoneru-check <domain> [domain2 ...] [options]

Options:
  --api-key <key>             Optional ZONE RU API key (or env ZONERU_API_KEY; 60 req/day free without key)
  --json                      Output raw JSON result(s) to stdout
  --fail-on-foreign-scripts   Exit with code 1 if external foreign scripts (152-FZ signals) are detected
  --fail-on-foreign-hosting   Exit with code 1 if hosting country is detected and is not RU
  --fail-on-no-dmarc          Exit with code 1 if DMARC record is missing
  --fail-on-no-privacy        Exit with code 1 if privacy policy link is missing
  --fail-on-not-found         Exit with code 1 if a domain is not found in ZONE RU registry (404)
  -v, --version               Print version
  -h, --help                  Show this help

Examples:
  npx zoneru-check legionsecurity.ru
  npx zoneru-check binomhol.ru --fail-on-foreign-scripts
  npx zoneru-check ozon.ru legionsecurity.ru --json

Docs: https://zoneru.ru/api-docs.php | MCP: https://zoneru.ru/mcp/
`);
}

function parseCliArgs(argv) {
  const opts = {
    domains: [],
    apiKey: (process.env.ZONERU_API_KEY || '').trim(),
    jsonMode: false,
    failOnForeignScripts: false,
    failOnForeignHosting: false,
    failOnNoDmarc: false,
    failOnNoPrivacy: false,
    failOnNotFound: false,
    help: false,
    version: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') {
      opts.help = true;
    } else if (arg === '-v' || arg === '--version') {
      opts.version = true;
    } else if (arg === '--json') {
      opts.jsonMode = true;
    } else if (arg === '--fail-on-foreign-scripts') {
      opts.failOnForeignScripts = true;
    } else if (arg === '--fail-on-foreign-hosting') {
      opts.failOnForeignHosting = true;
    } else if (arg === '--fail-on-no-dmarc') {
      opts.failOnNoDmarc = true;
    } else if (arg === '--fail-on-no-privacy') {
      opts.failOnNoPrivacy = true;
    } else if (arg === '--fail-on-not-found') {
      opts.failOnNotFound = true;
    } else if (arg === '--api-key' && i + 1 < argv.length) {
      opts.apiKey = argv[++i].trim();
    } else if (arg.startsWith('--api-key=')) {
      opts.apiKey = arg.slice('--api-key='.length).trim();
    } else if (!arg.startsWith('-')) {
      for (const part of arg.split(',')) {
        const clean = normalizeDomain(part);
        if (clean) opts.domains.push(clean);
      }
    }
  }
  return opts;
}

function loadConfig() {
  if (isGitHubActions() && process.env.INPUT_DOMAIN) {
    const rawDomains = getActionInput('domain');
    const domains = rawDomains
      .split(/[\s,;]+/)
      .map(normalizeDomain)
      .filter(Boolean);
    return {
      mode: 'action',
      domains,
      apiKey: getActionInput('api-key') || (process.env.ZONERU_API_KEY || '').trim(),
      jsonMode: false,
      failOnForeignScripts: parseBool(getActionInput('fail-on-foreign-scripts')),
      failOnForeignHosting: parseBool(getActionInput('fail-on-foreign-hosting')),
      failOnNoDmarc: parseBool(getActionInput('fail-on-no-dmarc')),
      failOnNoPrivacy: parseBool(getActionInput('fail-on-no-privacy')),
      failOnNotFound: parseBool(getActionInput('fail-on-not-found')),
      help: false,
      version: false,
    };
  }
  return { mode: 'cli', ...parseCliArgs(process.argv.slice(2)) };
}

async function fetchDomainProfile(domain, apiKey) {
  const url = `${API_BASE}?domain=${encodeURIComponent(domain)}`;
  const headers = {
    Accept: 'application/json',
    'User-Agent': `zoneru-check/${VERSION}`,
  };
  if (apiKey) {
    headers['X-API-Key'] = apiKey;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }

    const rateLimit = {
      limit: res.headers.get('x-ratelimit-limit'),
      remaining: res.headers.get('x-ratelimit-remaining'),
    };

    if (res.status === 404) {
      return { ok: true, found: false, status: 404, domain, data, rateLimit };
    }
    if (!res.ok) {
      const msg = (data && (data.error || data.message)) || `HTTP ${res.status}`;
      return { ok: false, found: false, status: res.status, domain, error: msg, data, rateLimit };
    }
    return { ok: true, found: true, status: res.status, domain, data, rateLimit };
  } catch (err) {
    return {
      ok: false,
      found: false,
      status: 0,
      domain,
      error: err && err.name === 'AbortError' ? 'Request timed out (20s)' : String(err.message || err),
      data: null,
      rateLimit: {},
    };
  } finally {
    clearTimeout(timer);
  }
}

function evaluateProfile(result, cfg) {
  const failures = [];
  if (!result.ok) {
    failures.push(`API error for ${result.domain}: ${result.error}`);
    return { failures, summary: null };
  }
  if (!result.found || !result.data) {
    if (cfg.failOnNotFound) {
      failures.push(`Domain "${result.domain}" not found in ZONE RU registry (HTTP 404).`);
    }
    return { failures, summary: null };
  }

  const d = result.data;
  const tp = d.tech_profile || {};
  const fns = d.fns_profile || null;

  const foreignScripts = Array.isArray(tp.f152_list) ? tp.f152_list : [];
  const foreignCnt = typeof tp.f152_cnt === 'number' ? tp.f152_cnt : foreignScripts.length;
  const hostCountry = tp.host_country ? String(tp.host_country).toUpperCase() : '';
  const hostProvider = tp.host_provider ? String(tp.host_provider) : '';
  const spfDmarc = tp.spf_dmarc ? String(tp.spf_dmarc) : '';
  const hasDmarc = /DMARC/i.test(spfDmarc);
  const hasSpf = /SPF/i.test(spfDmarc);
  const hasPrivacy = tp.has_privacy === true;
  const hasCookie = tp.has_cookie === true;
  const hasIpv6 = tp.has_ipv6 === true;
  const hsts = tp.hsts === true;
  const cms = tp.cms ? String(tp.cms) : '';

  if (cfg.failOnForeignScripts && foreignCnt > 0) {
    failures.push(
      `${result.domain}: detected ${foreignCnt} external foreign script(s) (${foreignScripts.join(', ')})`
    );
  }
  if (cfg.failOnForeignHosting && hostCountry && hostCountry !== 'RU') {
    failures.push(
      `${result.domain}: hosting country is ${hostCountry} (${hostProvider || 'unknown ASN'}), expected RU`
    );
  }
  if (cfg.failOnNoDmarc && !hasDmarc) {
    failures.push(`${result.domain}: DMARC DNS record not detected (current: ${spfDmarc || 'none'})`);
  }
  if (cfg.failOnNoPrivacy && !hasPrivacy) {
    failures.push(`${result.domain}: privacy policy link not detected on homepage`);
  }

  return {
    failures,
    summary: {
      domain: d.domain || result.domain,
      name: d.name || '',
      catalogUrl: d.catalog_url || `https://zoneru.ru/search.php?q=${encodeURIComponent(result.domain)}`,
      category: d.category && d.category.name ? d.category.name : '',
      region: d.region && d.region.name ? d.region.name : '',
      cms,
      server: tp.server || '',
      httpVer: tp.http_ver || '',
      ttfbMs: tp.ttfb_ms ?? null,
      sslIssuer: tp.ssl_issuer || '',
      hsts,
      hostCountry,
      hostProvider,
      mxProvider: tp.mx_provider || '',
      spfDmarc,
      hasSpf,
      hasDmarc,
      hasIpv6,
      hasPrivacy,
      hasCookie,
      hasRobots: tp.has_robots === true,
      hasSitemap: tp.has_sitemap === true,
      hasJsonLd: tp.has_jsonld === true,
      foreignCnt,
      foreignScripts,
      updatedAt: tp.updated_at || '',
      fns,
    },
  };
}

function formatMoneyRub(val) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)} млрд ₽`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} млн ₽`;
  return `${Math.round(n).toLocaleString('ru-RU')} ₽`;
}

function printTextReport(result, evaluation) {
  console.log('');
  console.log(`=== ZONE RU Check: ${result.domain} ===`);
  if (!result.ok) {
    console.log(`Status:  ERROR (${result.error})`);
    return;
  }
  if (!result.found || !evaluation.summary) {
    console.log('Status:  NOT FOUND in ZONE RU registry (HTTP 404)');
    console.log(`Submit:  https://zoneru.ru/add.php`);
    return;
  }

  const s = evaluation.summary;
  console.log(`Site:    ${s.name || s.domain}${s.category ? ` [${s.category}]` : ''}${s.region ? ` · ${s.region}` : ''}`);
  console.log(`Profile: ${s.catalogUrl}`);
  console.log(`Stack:   CMS: ${s.cms || '—'} | Server: ${s.server || '—'}${s.httpVer ? ` (HTTP/${s.httpVer})` : ''}${s.ttfbMs ? ` | TTFB: ${s.ttfbMs} ms` : ''}`);
  console.log(`Hosting: ${s.hostCountry || '—'} ${s.hostProvider ? `(${s.hostProvider})` : ''}`);
  console.log(`Mail:    ${s.mxProvider || '—'} | DNS: ${s.spfDmarc || 'none'}`);
  console.log(`Web:     HSTS: ${s.hsts ? 'yes' : 'no'} | IPv6: ${s.hasIpv6 ? 'yes' : 'no'} | robots: ${s.hasRobots ? 'yes' : 'no'} | sitemap: ${s.hasSitemap ? 'yes' : 'no'} | JSON-LD: ${s.hasJsonLd ? 'yes' : 'no'}`);
  console.log(
    `152-FZ:  External foreign scripts: ${s.foreignCnt}${s.foreignCnt > 0 ? ` [${s.foreignScripts.join(', ')}]` : ' (none detected)'} | Privacy link: ${s.hasPrivacy ? 'yes' : 'no'} | Cookie notice: ${s.hasCookie ? 'yes' : 'no'}`
  );
  if (s.fns && s.fns.inn) {
    console.log(
      `FNS ${s.fns.report_year || ''}: INN ${s.fns.inn} | Revenue: ${formatMoneyRub(s.fns.revenue_rub)} | Staff: ${s.fns.staff ?? '—'} | Tax: ${s.fns.tax_regime || '—'}`
    );
  }
  if (s.updatedAt) {
    console.log(`Scanned: ${s.updatedAt}`);
  }
  if (result.rateLimit && result.rateLimit.remaining !== null) {
    console.log(`Quota:   ${result.rateLimit.remaining}/${result.rateLimit.limit} remaining today`);
  }
}

function buildMarkdownSummary(resultsAndEvals) {
  const lines = [];
  lines.push('## ZONE RU Website & 152-FZ Hygiene Report');
  lines.push('');
  lines.push('| Domain | Hosting | CMS | Mail DNS | IPv6 / HSTS | External Scripts (152-FZ) | Privacy | Profile |');
  lines.push('|---|---|---|---|---|---|---|---|');

  for (const { result, evaluation } of resultsAndEvals) {
    if (!result.ok) {
      lines.push(`| \`${result.domain}\` | Error: ${result.error} | — | — | — | — | — | — |`);
      continue;
    }
    if (!result.found || !evaluation.summary) {
      lines.push(`| \`${result.domain}\` | Not in registry (404) | — | — | — | — | — | [Add site](https://zoneru.ru/add.php) |`);
      continue;
    }
    const s = evaluation.summary;
    const hostCell = s.hostCountry
      ? `${s.hostCountry === 'RU' ? '✅' : '⚠️'} ${s.hostCountry}${s.hostProvider ? ` (${s.hostProvider})` : ''}`
      : '—';
    const f152Cell = s.foreignCnt === 0
      ? '✅ 0 detected'
      : `⚠️ ${s.foreignCnt}: ${s.foreignScripts.join(', ')}`;
    const privCell = s.hasPrivacy ? '✅ Yes' : '⚠️ No';
    const netCell = `IPv6: ${s.hasIpv6 ? '✅' : '—'} · HSTS: ${s.hsts ? '✅' : '—'}`;
    lines.push(
      `| \`${s.domain}\` | ${hostCell} | ${s.cms || '—'} | ${s.spfDmarc || '—'} | ${netCell} | ${f152Cell} | ${privCell} | [ZONE RU](${s.catalogUrl}) |`
    );
  }

  lines.push('');
  lines.push('_Data source: [ZONE RU Open Web Registry](https://zoneru.ru/analytics.php) · [REST API & MCP](https://zoneru.ru/mcp/)_');
  return lines.join('\n');
}

async function main() {
  const cfg = loadConfig();

  if (cfg.version) {
    console.log(VERSION);
    return;
  }
  if (cfg.help || cfg.domains.length === 0) {
    if (cfg.mode === 'action') {
      console.error('::error::Input "domain" is required.');
      process.exitCode = 1;
      return;
    }
    printHelp();
    if (!cfg.help) process.exitCode = 1;
    return;
  }

  const resultsAndEvals = [];
  const allFailures = [];

  for (const domain of cfg.domains) {
    const result = await fetchDomainProfile(domain, cfg.apiKey);
    const evaluation = evaluateProfile(result, cfg);
    resultsAndEvals.push({ result, evaluation });
    allFailures.push(...evaluation.failures);
  }

  if (cfg.jsonMode) {
    const payload = resultsAndEvals.length === 1
      ? resultsAndEvals[0].result.data || { domain: resultsAndEvals[0].result.domain, found: false, status: resultsAndEvals[0].result.status }
      : resultsAndEvals.map((x) => x.result.data || { domain: x.result.domain, found: false, status: x.result.status });
    console.log(JSON.stringify(payload, null, 2));
  } else {
    for (const { result, evaluation } of resultsAndEvals) {
      printTextReport(result, evaluation);
    }
  }

  // Write GitHub Actions outputs & Job Summary for the primary (first) domain
  if (isGitHubActions()) {
    const first = resultsAndEvals[0];
    const s = first.evaluation.summary;
    setGitHubOutput('found', first.result.found ? 'true' : 'false');
    setGitHubOutput('foreign-scripts-count', s ? String(s.foreignCnt) : '0');
    setGitHubOutput('foreign-scripts', s ? s.foreignScripts.join(', ') : '');
    setGitHubOutput('host-country', s ? s.hostCountry : '');
    setGitHubOutput('host-provider', s ? s.hostProvider : '');
    setGitHubOutput('cms', s ? s.cms : '');
    setGitHubOutput('spf-dmarc', s ? s.spfDmarc : '');
    setGitHubOutput('has-ipv6', s ? String(s.hasIpv6) : 'false');
    setGitHubOutput('hsts', s ? String(s.hsts) : 'false');
    setGitHubOutput('catalog-url', s ? s.catalogUrl : '');
    setGitHubOutput('json', first.result.data ? JSON.stringify(first.result.data) : '{}');
    appendStepSummary(buildMarkdownSummary(resultsAndEvals));
  }

  if (allFailures.length > 0) {
    console.error('');
    for (const msg of allFailures) {
      if (isGitHubActions()) {
        console.error(`::error::${msg}`);
      } else {
        console.error(`FAIL: ${msg}`);
      }
    }
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : String(err));
  process.exitCode = 1;
});
