#!/usr/bin/env node
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import XLSX from 'xlsx';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const PAGE_URL = 'https://www.gov.pl/web/finanse/obligacje-detaliczne1';
const DEFAULT_OUT = resolve(ROOT, 'src/lib/data/retail-series.json');
const FIRST_YEAR = 2010; // bonds issued earlier are long redeemed

const SHEETS = ['OTS', 'ROR', 'DOR', 'TOS', 'COI', 'EDO', 'ROS', 'ROD'];
const TERM = { OTS: 0.25, ROR: 1, DOR: 2, TOS: 3, COI: 4, EDO: 10, ROS: 6, ROD: 12 };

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

async function download(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; wealthfolio-obligacje-data/1.0)' },
    redirect: 'follow',
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

async function resolveXlsPath() {
  const local = arg('--file');
  if (local) return { buffer: await readFile(resolve(process.cwd(), local)), origin: resolve(local) };

  const page = await (await fetch(PAGE_URL, { headers: { 'User-Agent': 'Mozilla/5.0' } })).text();
  const link = page.match(/href="(\/attachment\/[a-f0-9-]+)"[^>]*>\s*Dane dotyczące obligacji detalicznych/i);
  if (!link) throw new Error('Nie znaleziono linku do pliku XLS na stronie Ministerstwa Finansów.');
  const url = `https://www.gov.pl${link[1]}`;
  process.stdout.write(`Pobieram ${url}\n`);
  return { buffer: await download(url), origin: url };
}

async function main() {
  const { buffer, origin } = await resolveXlsPath();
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

  const keys = Object.keys(series);
  if (keys.length < 50) throw new Error(`Zbyt mało serii w pliku (${keys.length}) - przerwano.`);

  const payload = {
    meta: {
      generatedAt: new Date().toISOString(),
      source: arg('--file') ? `${PAGE_URL} (parsed from a local copy)` : origin,
      page: PAGE_URL,
      note: 'Dane Ministerstwa Finansów: oprocentowanie w kolejnych okresach odsetkowych, marża, cena zamiany.',
    },
    series,
  };

  const out = resolve(arg('--out') ?? DEFAULT_OUT);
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
