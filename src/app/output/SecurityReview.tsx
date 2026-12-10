import { CircleCheck, ShieldCheck } from 'lucide-react';
import {
  SEVERITIES,
  type AuditReport,
  type Finding,
  type Grade,
  type Severity,
} from '../../k8s/audit';
import { cx } from '../../ui/cx';

const SEVERITY_STYLES: Record<Severity, { label: string; chip: string; bar: string }> = {
  high: { label: 'High', chip: 'bg-bad-soft text-bad', bar: 'bg-bad' },
  medium: { label: 'Medium', chip: 'bg-warn-soft text-warn', bar: 'bg-warn' },
  low: { label: 'Low', chip: 'bg-accent-soft text-accent', bar: 'bg-accent' },
  info: { label: 'Note', chip: 'bg-raised text-muted', bar: 'bg-line-strong' },
};

const GRADE_COLORS: Record<Grade, string> = {
  A: 'text-good',
  B: 'text-good',
  C: 'text-warn',
  D: 'text-warn',
  F: 'text-bad',
};

const RADIUS = 34;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

function ScoreRing({ score, grade }: { score: number; grade: Grade }) {
  return (
    <div className={cx('relative size-24 shrink-0', GRADE_COLORS[grade])}>
      <svg viewBox="0 0 80 80" className="size-full -rotate-90" aria-hidden>
        <circle cx="40" cy="40" r={RADIUS} fill="none" strokeWidth="6" className="stroke-raised" />
        <circle
          cx="40"
          cy="40"
          r={RADIUS}
          fill="none"
          strokeWidth="6"
          strokeLinecap="round"
          stroke="currentColor"
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={CIRCUMFERENCE * (1 - score / 100)}
          className="transition-[stroke-dashoffset] duration-500"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-2xl leading-none font-semibold tracking-tight">{grade}</span>
        <span className="mt-1 font-mono text-[11px] text-muted tabular-nums">{score}/100</span>
      </div>
    </div>
  );
}

function FindingCard({ finding, onOpen }: { finding: Finding; onOpen: (id: string) => void }) {
  const style = SEVERITY_STYLES[finding.severity];
  return (
    <li className="relative overflow-hidden rounded-xl border border-line bg-surface">
      <span aria-hidden className={cx('absolute inset-y-0 left-0 w-0.5', style.bar)} />
      <div className="px-4 py-3.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <span className={cx('rounded px-1.5 py-0.5 text-[11px] font-medium', style.chip)}>
            {style.label}
          </span>
          <h4 className="text-[13px] font-semibold text-ink">{finding.title}</h4>
        </div>
        <button
          type="button"
          onClick={() => {
            onOpen(finding.resourceId);
          }}
          className="mt-1.5 rounded font-mono text-xs text-accent hover:text-accent-strong hover:underline"
        >
          {finding.subject}
        </button>
        <p className="mt-2 text-[13px] leading-relaxed text-muted">{finding.detail}</p>
        <p className="mt-2 text-[13px] leading-relaxed text-ink">
          <span className="font-medium">Fix: </span>
          {finding.fix}
        </p>
        {finding.standard && <p className="mt-2 text-[11px] text-subtle">{finding.standard}</p>}
      </div>
    </li>
  );
}

interface SecurityReviewProps {
  report: AuditReport;
  /** Whether the project has any resource at all. */
  empty: boolean;
  onOpen: (resourceId: string) => void;
}

export function SecurityReview({ report, empty, onOpen }: SecurityReviewProps) {
  if (empty) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
        <ShieldCheck aria-hidden className="size-8 text-subtle" />
        <p className="max-w-xs text-[13px] leading-relaxed text-muted">
          Add a resource and it is reviewed as you type, against the Pod Security Standards and
          common reliability practices.
        </p>
      </div>
    );
  }

  const penalised = report.findings.filter((finding) => finding.severity !== 'info').length;

  return (
    <div className="space-y-5 p-4 sm:p-5">
      <section
        aria-label="Summary"
        className="flex items-center gap-5 rounded-xl border border-line bg-surface p-4"
      >
        <ScoreRing score={report.score} grade={report.grade} />
        <div className="min-w-0">
          <p className="text-[15px] font-semibold text-ink">
            {penalised === 0
              ? 'No issues found'
              : `${penalised} ${penalised === 1 ? 'issue' : 'issues'} to review`}
          </p>
          <p className="mt-0.5 text-[13px] text-muted">
            {report.passed} of {report.checks} checks passed
          </p>
          <ul className="mt-3 flex flex-wrap gap-1.5">
            {SEVERITIES.filter((severity) => report.counts[severity] > 0).map((severity) => (
              <li
                key={severity}
                className={cx(
                  'rounded px-1.5 py-0.5 text-[11px] font-medium',
                  SEVERITY_STYLES[severity].chip,
                )}
              >
                {report.counts[severity]} {SEVERITY_STYLES[severity].label.toLowerCase()}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {report.findings.length === 0 ? (
        <div className="flex items-center gap-3 rounded-xl border border-line bg-good-soft px-4 py-3.5 text-[13px] text-good">
          <CircleCheck aria-hidden className="size-4 shrink-0" />
          Every check passes.
        </div>
      ) : (
        <ul aria-label="Findings" className="space-y-2.5">
          {report.findings.map((finding) => (
            <FindingCard
              key={`${finding.resourceId}:${finding.rule}`}
              finding={finding}
              onOpen={onOpen}
            />
          ))}
        </ul>
      )}
    </div>
  );
}
