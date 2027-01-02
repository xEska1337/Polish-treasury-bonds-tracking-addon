#!/usr/bin/env node
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import XLSX from 'xlsx';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const PAGE_URL = 'https://www.gov.pl/web/finanse/obligacje-detaliczne1';
const JINA_PREFIX = 'https://r.jina.ai/';
const DANE_DATASET_ID = '805';
const DEFAULT_OUT = resolve(ROOT, 'src/lib/data/retail-series.json');
const FIRST_YEAR = 2010; // bonds issued earlier are long redeemed

const SHEETS = ['OTS', 'ROR', 'DOR', 'TOS', 'COI', 'EDO', 'ROS', 'ROD'];
const TERM = { OTS: 0.25, ROR: 1, DOR: 2, TOS: 3, COI: 4, EDO: 10, ROS: 6, ROD: 12 };
const TERM_MONTHS = { OTS: 3, ROR: 12, DOR: 24, TOS: 36, COI: 48, EDO: 120, ROS: 72, ROD: 144 };
const MARGIN_TYPES = new Set(['ROR', 'DOR', 'COI', 'EDO', 'ROS', 'ROD']);

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function serialToIso(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') {
    const m = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (m) return `${m[1]}-${m[2]}-${m[3]}`;
    return null;
  }
  if (value instanceof Date) {
    const y = value.getUTCFullYear();
    const m = String(value.getUTCMonth() + 1).padStart(2, '0');
    const d = String(value.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  const p = XLSX.SSF.parse_date_code(n);
  if (!p) return null;
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

function num(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const n = Number(String(value).replace(/\s/g, '').replace(',', '.').replace('%', ''));
  return Number.isFinite(n) ? n : null;
}

function parseSheet(rows, type) {
  const head = rows[0].map((c) => String(c ?? '').trim());
  const rateStart = head.indexOf('Oprocentowanie');
  let rateEnd = head.indexOf('Odsetki (zł)');
  const marginIdx = head.indexOf('Marża');
  const isinIdx = head.indexOf('Kod ISIN');
  if (rateStart < 0) throw new Error(`Brak kolumny "Oprocentowanie" w zakładce ${type}`);
  if (rateEnd < 0) rateEnd = marginIdx > rateStart ? marginIdx : head.length;

  const out = {};
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r];
    if (!row) continue;
    const seria = String(row[0] ?? '').trim().toUpperCase();
    if (!/^[A-Z]{3}\d{4}$/.test(seria)) continue;

    const rates = [];
    for (let c = rateStart; c < rateEnd; c++) {
      const v = num(row[c]);
      rates.push(v);
    }
    while (rates.length && rates[rates.length - 1] === null) rates.pop();
    if (!rates.length) continue;

    const saleEnd = serialToIso(row[4]);
    const year = saleEnd ? Number(saleEnd.slice(0, 4)) : 0;
    if (year && year < FIRST_YEAR) continue;

    const entry = {
      t: type,
      isin: isinIdx >= 0 ? String(row[isinIdx] ?? '').trim() || null : null,
      s: serialToIso(row[3]),
      e: saleEnd,
      ip: num(row[5]),
      cp: num(row[6]),
      r: rates.map((v) => (v === null ? null : Math.round(v * 1e6) / 1e6)),
      m: marginIdx >= 0 ? num(row[marginIdx]) : null,
    };
    for (const k of Object.keys(entry)) {
      if (entry[k] === null || entry[k] === undefined) delete entry[k];
    }
    out[seria] = entry;
  }
  return out;
}

function describeError(error) {
  const parts = [error?.message ?? String(error)];
  for (let cause = error?.cause; cause; cause = cause.cause) {
    const detail = [cause.code, cause.message].filter(Boolean).join(' ');
    if (detail && !parts.includes(detail)) parts.push(detail);
  }
  return parts.join(' / ');
}

async function fetchWithRetry(url, options = {}, attempts = 4, timeoutMs = 30_000) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        const error = new Error(`HTTP ${res.status} for ${url}`);
        error.retryable =
          res.status === 408 || res.status === 422 || res.status === 429 || res.status >= 500;
        throw error;
      }
      return res;
    } catch (error) {
      lastError = error;
      if (error.retryable === false) break;
      if (attempt < attempts) {
        const delay = 2_000 * 2 ** (attempt - 1);
        process.stderr.write(
          `Pobieranie nie powiodło się (${describeError(error)}), ponawiam za ${delay / 1000}s...\n`,
        );
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }
  throw new Error(`Nie udało się pobrać ${url} po ${attempts} próbach: ${describeError(lastError)}`);
}

async function fetchText(url, options = {}, attempts = 4, timeoutMs = 30_000) {
  const res = await fetchWithRetry(url, options, attempts, timeoutMs);
  return res.text();
}

async function download(url, options = {}) {
  const res = await fetchWithRetry(url, {
    redirect: 'follow',
    ...options,
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; wealthfolio-obligacje-data/1.0)',
      ...(options.headers ?? {}),
    },
  });
  return Buffer.from(await res.arrayBuffer());
}

function parseWorkbook(buffer) {
  const wb = XLSX.read(buffer, { type: 'buffer', cellDates: false });
  const series = {};
  for (const type of SHEETS) {
    if (!wb.Sheets[type]) {
      process.stderr.write(`Brak zakładki ${type}, pomijam.\n`);
      continue;
    }
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[type], { header: 1, raw: true, defval: null });
    Object.assign(series, parseSheet(rows, type));
  }
  return series;
}

async function fetchFromGovPl() {
  const page = await fetchText(PAGE_URL, {
    headers: { 'User-Agent': 'Mozilla/5.0' },
    redirect: 'follow',
  });
  const link = page.match(/href="(\/attachment\/[a-f0-9-]+)"[^>]*>\s*Dane dotyczące obligacji detalicznych/i);
  if (!link) throw new Error('Nie znaleziono linku do pliku XLS na stronie Ministerstwa Finansów.');
  const url = `https://www.gov.pl${link[1]}`;
  process.stdout.write(`Pobieram ${url}\n`);
  const buffer = await download(url);
  return { series: parseWorkbook(buffer), origin: url, page: PAGE_URL, label: url };
}

function parseMdY(token) {
  const m = token.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
}

function deriveSaleDates(seria) {
  const type = seria.slice(0, 3);
  const month = Number(seria.slice(3, 5));
  const year = 2000 + Number(seria.slice(5, 7));
  const term = TERM_MONTHS[type];
  if (!term || !month) return null;
  let issueMonth = month - term;
  let issueYear = year;
  while (issueMonth <= 0) {
    issueMonth += 12;
    issueYear -= 1;
  }
  const last = new Date(Date.UTC(issueYear, issueMonth, 0)).getUTCDate();
  const ym = `${issueYear}-${String(issueMonth).padStart(2, '0')}`;
  return [`${ym}-01`, `${ym}-${String(last).padStart(2, '0')}`];
}

function parseJinaText(text) {
  const out = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine
      .replace(/[\u200b-\u200d\ufeff]/g, '')
      .replace(/\\#/g, '#')
      .replace(/\*\*/g, ' ')
      .trim();
    const head = line.match(/^([A-Z]{3}\d{4})\s/);
    if (!head) continue;
    const seria = head[1];
    const type = seria.slice(0, 3);
    if (!SHEETS.includes(type)) continue;

    const tokens = line.split(/\s+/);
    let idx = 1;
    let isin = null;
    if (tokens[idx] && /^[A-Z]{2}[0-9A-Z]{10}$/.test(tokens[idx])) {
      isin = tokens[idx];
      idx++;
    }

    const dateTokens = [];
    for (; idx < tokens.length && dateTokens.length < 2; idx++) {
      if (tokens[idx] === '#ADDIN?' || /^\d{1,2}\/\d{1,2}\/\d{4}$/.test(tokens[idx])) {
        dateTokens.push(tokens[idx]);
      }
    }
    if (dateTokens.length < 2) continue;

    let s = parseMdY(dateTokens[0]);
    let e = parseMdY(dateTokens[1]);
    if (!s || !e) {
      const derived = deriveSaleDates(seria);
      if (!derived) continue;
      [s, e] = derived;
    }

    const ipToken = tokens[idx];
    const cpToken = tokens[idx + 1];
    const rates = [];
    for (let i = idx + 2; i < tokens.length; i++) {
      if (!tokens[i].endsWith('%')) continue;
      const v = num(tokens[i]);
      if (v !== null) rates.push(Math.round((v / 100) * 1e6) / 1e6);
    }
    if (!rates.length) continue;

    let margin = null;
    if (MARGIN_TYPES.has(type)) margin = rates.pop();
    if (!rates.length) continue;

    const entry = { t: type };
    if (isin) entry.isin = isin;
    entry.s = s;
    entry.e = e;
    const ip = ipToken && ipToken !== '-' ? num(ipToken) : null;
    const cp = cpToken && cpToken !== '-' ? num(cpToken) : null;
    if (ip !== null) entry.ip = ip;
    if (cp !== null) entry.cp = cp;
    entry.r = rates;
    if (margin !== null) entry.m = margin;
    if (entry.e.slice(0, 4) < String(FIRST_YEAR)) continue;
    out[seria] = entry;
  }
  return out;
}

async function fetchFromJina() {
  const pageMd = await fetchText(`${JINA_PREFIX}${PAGE_URL}`, {}, 4, 60_000);
  const attachmentMatch =
    pageMd.match(
      /\[([^\]]*Dane[^\]]*obligacji[^\]]*detalicznych[^\]]*)\]\((https:\/\/www\.gov\.pl\/attachment\/[a-f0-9-]+)\)/i,
    ) ?? pageMd.match(/\((https:\/\/www\.gov\.pl\/attachment\/[a-f0-9-]+)\)/i);
  if (!attachmentMatch) throw new Error('Nie znaleziono linku do pliku XLS w odpowiedzi r.jina.ai.');
  const url = attachmentMatch[2] ?? attachmentMatch[1];
  process.stdout.write(`Pobieram ${url} przez r.jina.ai\n`);
  const text = await fetchText(
    `${JINA_PREFIX}${url}`,
    { headers: { 'X-Return-Format': 'text' } },
    4,
    90_000,
  );
  const series = parseJinaText(text);
  if (Object.keys(series).length < 50) {
    throw new Error(`Zbyt mało serii w odpowiedzi r.jina.ai (${Object.keys(series).length}).`);
  }
  return { series, origin: url, page: PAGE_URL, label: `${url} (via r.jina.ai)` };
}

async function fetchFromDaneGov() {
  const apiUrl = `https://api.dane.gov.pl/1.4/datasets/${DANE_DATASET_ID}/resources`;
  const json = await (
    await fetchWithRetry(apiUrl, {
      headers: { Accept: 'application/json', 'User-Agent': 'Mozilla/5.0' },
    })
  ).json();
  const resources = Array.isArray(json?.data) ? json.data : [];
  const resource = resources.find((item) => {
    const attrs = item?.attributes ?? {};
    return /xls/i.test(attrs.format ?? '') || /\.xls$/i.test(attrs.file_url ?? '');
  });
  const url = resource?.attributes?.file_url;
  if (!url) throw new Error('Nie znaleziono pliku XLS w danych dane.gov.pl.');
  process.stdout.write(`Pobieram ${url}\n`);
  const buffer = await download(url);
  return {
    series: parseWorkbook(buffer),
    origin: url,
    page: PAGE_URL,
    label: `${url} (dane.gov.pl, dane na ${resource.attributes.data_date ?? '?'})`,
  };
}

async function fetchAnySource() {
  const sources = [
    ['gov.pl', fetchFromGovPl],
    ['gov.pl via r.jina.ai', fetchFromJina],
    ['dane.gov.pl', fetchFromDaneGov],
  ];
  const errors = [];
  for (const [name, run] of sources) {
    try {
      process.stdout.write(`Pobieram dane: ${name}...\n`);
      return await run();
    } catch (error) {
      errors.push(`${name}: ${describeError(error)}`);
      process.stderr.write(`Źródło ${name} nie zadziałało: ${describeError(error)}\n`);
    }
  }
  throw new Error(`Nie udało się pobrać danych z żadnego źródła:\n${errors.join('\n')}`);
}

async function readExisting(path) {
  try {
    const raw = await readFile(path, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed?.series ? parsed : null;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function mergeSeries(existing, fetched) {
  const merged = {};
  for (const [key, entry] of Object.entries(existing)) merged[key] = entry;
  for (const [key, entry] of Object.entries(fetched)) {
    const prev = merged[key];
    if (!prev) {
      merged[key] = entry;
      continue;
    }
    const next = { ...prev };
    if (!Array.isArray(prev.r) || entry.r.length >= prev.r.length) next.r = entry.r;
    if (prev.m == null && entry.m != null) next.m = entry.m;
    merged[key] = next;
  }
  return merged;
}

async function main() {
  const local = arg('--file');
  const out = resolve(arg('--out') ?? DEFAULT_OUT);
  const existingPayload = await readExisting(out);
  const existingSeries = existingPayload?.series ?? {};

  let fetched;
  if (local) {
    const buffer = await readFile(resolve(process.cwd(), local));
    fetched = {
      series: parseWorkbook(buffer),
      origin: resolve(local),
      page: PAGE_URL,
      label: `${PAGE_URL} (parsed from a local copy)`,
    };
  } else {
    fetched = await fetchAnySource();
  }

  const series = mergeSeries(existingSeries, fetched.series);
  const keys = Object.keys(series);
  if (keys.length < 50) throw new Error(`Zbyt mało serii w pliku (${keys.length}) - przerwano.`);

  if (existingPayload && JSON.stringify(series) === JSON.stringify(existingSeries)) {
    process.stdout.write('Archiwum serii bez zmian.\n');
    return;
  }

  const payload = {
    meta: {
      generatedAt: new Date().toISOString(),
      source: fetched.label,
      page: fetched.page,
      note: 'Dane Ministerstwa Finansów: oprocentowanie w kolejnych okresach odsetkowych, marża, cena zamiany.',
    },
    series,
  };

  await mkdir(dirname(out), { recursive: true });
  const json = JSON.stringify(payload);
  await writeFile(out, json);
  process.stdout.write(
    `OK: ${keys.length} serii -> ${out} (${(json.length / 1024).toFixed(0)} kB)\n`,
  );
  const latest = keys
    .filter((k) => series[k].e)
    .sort((a, b) => (series[a].e < series[b].e ? 1 : -1))
    .slice(0, 12);
  for (const k of latest) {
    const s = series[k];
    process.stdout.write(`  ${k}: ${JSON.stringify(s.r)} m=${s.m ?? '-'} e=${s.e}\n`);
  }
}

main().catch((error) => {
  process.stderr.write(`BŁĄD: ${error.message}\n`);
  process.exit(1);
});
