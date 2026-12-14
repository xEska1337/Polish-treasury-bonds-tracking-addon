import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import type { BondType, PeriodInfo } from '../lib/types';
import { PRODUCTS } from '../lib/products';
import { useI18n } from '../lib/localization';
import { isValidDecimalDraft, parseDecimal } from '../lib/numbers';


export function Card({
  children,
  className = '',
  as: Tag = 'section',
}: {
  children: ReactNode;
  className?: string;
  as?: 'section' | 'div' | 'article';
}) {
  return <Tag className={`wbo-card ${className}`}>{children}</Tag>;
}

export function Stat({
  label,
  value,
  sub,
  tone,
  icon,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  tone?: 'gain' | 'loss' | 'accent';
  icon?: ReactNode;
}) {
  return (
    <div className={`wbo-stat ${tone ? `is-${tone}` : ''}`}>
      <div className="wbo-stat-label">
        {icon ? <span className="wbo-stat-icon">{icon}</span> : null}
        {label}
      </div>
      <div className="wbo-stat-value">{value}</div>
      {sub ? <div className="wbo-stat-sub">{sub}</div> : null}
    </div>
  );
}

export function Button({
  children,
  onClick,
  variant = 'secondary',
  size = 'md',
  disabled,
  title,
  type = 'button',
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  size?: 'sm' | 'md';
  disabled?: boolean;
  title?: string;
  type?: 'button' | 'submit';
}) {
  return (
    <button
      type={type}
      className={`wbo-btn wbo-btn-${variant} wbo-btn-${size}`}
      onClick={onClick}
      disabled={disabled}
      title={title}
    >
      {children}
    </button>
  );
}

export function Badge({
  type,
  children,
}: {
  type?: BondType;
  children?: ReactNode;
}) {
  const color = type === 'IZ' ? '#6366f1' : type ? PRODUCTS[type].color : '#64748b';
  return (
    <span className="wbo-badge" style={{ '--badge': color } as React.CSSProperties}>
      {children ?? type}
    </span>
  );
}

export function Tabs<T extends string>({
  items,
  value,
  onChange,
}: {
  items: Array<{ id: T; label: string; count?: number }>;
  value: T;
  onChange: (id: T) => void;
}) {
  return (
    <div className="wbo-tabs" role="tablist">
      {items.map((item) => (
        <button
          key={item.id}
          role="tab"
          aria-selected={value === item.id}
          className={`wbo-tab ${value === item.id ? 'is-active' : ''}`}
          onClick={() => onChange(item.id)}
        >
          {item.label}
          {item.count != null ? <span className="wbo-tab-count">{item.count}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="wbo-field">
      <span className="wbo-field-label">{label}</span>
      {children}
      {hint ? <span className="wbo-field-hint">{hint}</span> : null}
    </label>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      className={`wbo-toggle ${checked ? 'is-on' : ''}`}
      onClick={() => onChange(!checked)}
    >
      <span className="wbo-toggle-track">
        <span className="wbo-toggle-thumb" />
      </span>
      <span>{label}</span>
    </button>
  );
}

export function Spinner({ label }: { label?: string }) {
  const { tr } = useI18n();
  return (
    <div className="wbo-loading">
      <span className="wbo-spinner" aria-hidden />
      <span>{label ?? tr('Loading…')}</span>
    </div>
  );
}

export function EmptyState({
  title,
  children,
  action,
}: {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="wbo-empty">
      <div className="wbo-empty-icon" aria-hidden>
        <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="1.6">
          <path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z" />
          <path d="M3 7.5 12 12l9-4.5M12 12v9" />
        </svg>
      </div>
      <h3>{title}</h3>
      <div className="wbo-empty-body">{children}</div>
      {action ? <div className="wbo-empty-action">{action}</div> : null}
    </div>
  );
}

export function DraftNumberInput({
  value,
  onCommit,
  step = '0.01',
  min = 0,
  max,
  suffix,
  className = '',
}: {
  value: number;
  onCommit: (value: number) => void;
  step?: string;
  min?: number;
  max?: number;
  suffix?: string;
  className?: string;
}) {
  const [text, setText] = useState<string>(() => formatDraft(value));
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current) setText(formatDraft(value));
  }, [value]);

  const commit = () => {
    const parsed = parseDecimal(text.replace('%', '').trim());
    if (!Number.isFinite(parsed)) {
      setText(formatDraft(value));
      return;
    }
    const clamped = Math.min(max ?? Number.POSITIVE_INFINITY, Math.max(min, parsed));
    onCommit(clamped);
    setText(formatDraft(clamped));
  };

  return (
    <span className={`wbo-draft ${className}`}>
      <input
        type="text"
        inputMode="decimal"
        className="wbo-input"
        value={text}
        onFocus={() => {
          focused.current = true;
        }}
        onChange={(event) => {
          if (isValidDecimalDraft(event.target.value)) setText(event.target.value);
        }}
        onBlur={() => {
          focused.current = false;
          commit();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            commit();
          }
        }}
      />
      {suffix ? <span className="wbo-draft-suffix">{suffix}</span> : null}
    </span>
  );
}

function formatDraft(value: number): string {
  if (!Number.isFinite(value)) return '';
  return String(Math.round(value * 10000) / 10000);
}


export function Sheet({
  open,
  title,
  subtitle,
  onClose,
  children,
}: {
  open: boolean;
  title: ReactNode;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const { tr } = useI18n();
  if (!open) return null;
  return (
    <div className="wbo-sheet-backdrop" onClick={onClose}>
      <div
        className="wbo-sheet"
        role="dialog"
        aria-modal="true"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="wbo-sheet-head">
          <div>
            <div className="wbo-sheet-title">{title}</div>
            {subtitle ? <div className="wbo-sheet-subtitle">{subtitle}</div> : null}
          </div>
          <button className="wbo-icon-btn" onClick={onClose} aria-label={tr('Close')}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <div className="wbo-sheet-body">{children}</div>
      </div>
    </div>
  );
}

export function ExternalLink({ href, label }: { href: string; label: ReactNode }) {
  const { tr } = useI18n();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();

  const copy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(href);
        setCopied(true);
        return;
      }
    } catch {

    }
    const input = inputRef.current;
    if (input) {
      input.focus();
      input.select();
      try {
        const ok = document.execCommand('copy');
        setCopied(ok);
        return;
      } catch {

      }
    }
    setCopied(false);
  };

  return (
    <>
      <button
        type="button"
        className="wbo-link wbo-link-btn"
        onClick={() => {
          setCopied(false);
          setOpen(true);
        }}
      >
        {label} ↗
      </button>
      <Sheet
        open={open}
        title={tr('External link')}
        subtitle={tr(
          'Wealthfolio 3.13 runs add-ons in a sandbox that blocks new tabs. Copy the address and open it in your browser.',
        )}
        onClose={() => setOpen(false)}
      >
        <div className="wbo-sheet-content">
          <label className="wbo-field-label" htmlFor={inputId}>
            {tr('Address')}
          </label>
          <input
            id={inputId}
            ref={inputRef}
            className="wbo-input"
            readOnly
            autoFocus
            value={href}
            onFocus={(event) => event.currentTarget.select()}
          />
          <p className="wbo-muted">
            {tr(
              'If the Copy button is blocked, select the address above and press Ctrl/Cmd+C. Right-clicking the link below and choosing “Open link in new tab” may also work in some browsers.',
            )}
          </p>
          <a
            className="wbo-ext-url"
            href={href}
            onClick={(event) => event.preventDefault()}
            title={href}
          >
            {href}
          </a>
          <div className="wbo-sheet-actions">
            <Button variant="primary" onClick={() => void copy()}>
              {copied ? tr('Copied') : tr('Copy link')}
            </Button>
          </div>
        </div>
      </Sheet>
    </>
  );
}

export interface ChartPoint {
  date: string;
  value: number;
}

export function LineChart({
  points,
  color = 'var(--wbo-accent)',
  height = 200,
  formatValue,
  formatDate,
}: {
  points: ChartPoint[];
  color?: string;
  height?: number;
  formatValue?: (value: number) => string;
  formatDate?: (iso: string) => string;
}) {
  const gradientId = useId();
  const container = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<number | null>(null);

  const { tr, date: formatDateLocalized } = useI18n();
  const fmtValue = formatValue ?? ((value: number) => value.toFixed(2));
  const fmtDate = formatDate ?? formatDateLocalized;

  const geometry = useMemo(() => {
    const values = points.map((p) => p.value).filter((v) => Number.isFinite(v));
    if (values.length < 2) return null;
    const min = Math.min(...values);
    const max = Math.max(...values);
    const span = max - min || Math.max(1, Math.abs(max) * 0.02);
    const padMin = min - span * 0.12;
    const padMax = max + span * 0.12;
    const width = 600;
    const innerHeight = 200;
    const top = 8;
    const bottom = 6;
    const x = (i: number) => (i / (points.length - 1)) * width;
    const y = (value: number) =>
      top + (1 - (value - padMin) / (padMax - padMin || 1)) * (innerHeight - top - bottom);
    const path = points
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`)
      .join(' ');
    const area = `${path} L${width},${innerHeight} L0,${innerHeight} Z`;
    return { min, max, padMin, padMax, width, innerHeight, x, y, path, area };
  }, [points]);

  if (!geometry) {
    return <div className="wbo-chart-empty">{tr('No data to chart.')}</div>;
  }

  const activePoint = active != null ? points[active] : null;

  const onMove = (event: React.MouseEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    setActive(Math.round(ratio * (points.length - 1)));
  };

  return (
    <div className="wbo-chart" style={{ height }}>
      <div className="wbo-chart-y">
        <span>{fmtValue(geometry.padMax)}</span>
        <span>{fmtValue((geometry.padMax + geometry.padMin) / 2)}</span>
        <span>{fmtValue(geometry.padMin)}</span>
      </div>
      <div
        className="wbo-chart-plot"
        ref={container}
        onMouseMove={onMove}
        onMouseLeave={() => setActive(null)}
      >
        <svg viewBox={`0 0 ${geometry.width} ${geometry.innerHeight}`} preserveAspectRatio="none" role="img">
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.28" />
              <stop offset="100%" stopColor={color} stopOpacity="0.02" />
            </linearGradient>
          </defs>
          {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
            const value = geometry.padMax - ratio * (geometry.padMax - geometry.padMin);
            const yy = geometry.y(value);
            return (
              <line
                key={ratio}
                x1="0"
                x2={geometry.width}
                y1={yy}
                y2={yy}
                className="wbo-chart-grid"
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
          <path d={geometry.area} fill={`url(#${gradientId})`} />
          <path
            d={geometry.path}
            fill="none"
            stroke={color}
            strokeWidth="2.4"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          {active != null ? (
            <g>
              <line
                x1={geometry.x(active)}
                x2={geometry.x(active)}
                y1="0"
                y2={geometry.innerHeight}
                className="wbo-chart-crosshair"
                vectorEffect="non-scaling-stroke"
              />
              <circle cx={geometry.x(active)} cy={geometry.y(points[active].value)} r="4" fill={color} />
            </g>
          ) : null}
        </svg>
        {activePoint ? (
          <div className="wbo-chart-tooltip">
            <strong>{fmtValue(activePoint.value)}</strong>
            <span>{fmtDate(activePoint.date)}</span>
          </div>
        ) : null}
      </div>
      <div className="wbo-chart-x">
        <span>{fmtDate(points[0].date)}</span>
        <span>{fmtDate(points[points.length - 1].date)}</span>
      </div>
    </div>
  );
}

export function RateSchedule({
  schedule,
  limit,
}: {
  schedule: PeriodInfo[];
  limit?: number;
}) {
  const { tr, date, percent } = useI18n();
  const rows = limit ? schedule.slice(0, limit) : schedule;
  if (!rows.length) return <div className="wbo-muted">{tr('No interest schedule available.')}</div>;
  return (
    <div className="wbo-table-wrap wbo-schedule">
      <table className="wbo-table">
        <thead>
          <tr>
            <th>{tr('Period')}</th>
            <th>{tr('From')}</th>
            <th>{tr('To')}</th>
            <th className="num">{tr('Rate')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((period) => (
            <tr key={period.index}>
              <td>{period.index + 1}</td>
              <td>{date(period.start)}</td>
              <td>{date(period.end)}</td>
              <td className="num">
                {percent(period.rate)}
                {period.estimated ? <span className="wbo-est">{tr('est.')}</span> : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function TypeDot({ type }: { type: BondType }) {
  const color = type === 'IZ' ? '#6366f1' : PRODUCTS[type].color;
  return <span className="wbo-dot" style={{ background: color }} />;
}

export function KeyValue({ items }: { items: Array<{ label: string; value: ReactNode }> }) {
  return (
    <dl className="wbo-kv">
      {items.map((item) => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Progress({ value, color }: { value: number; color?: string }) {
  return (
    <div className="wbo-progress">
      <div
        className="wbo-progress-bar"
        style={{ width: `${Math.min(100, Math.max(0, value * 100))}%`, background: color }}
      />
    </div>
  );
}
