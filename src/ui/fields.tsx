import { useId, useState, type ClipboardEventHandler, type ReactNode } from 'react';
import { cx } from './cx';
import type { Option } from './options';

/* -------------------------------------------------------------------------- */
/* Bare controls: used on their own inside list rows, where a visible label   */
/* per cell would be noise and `label` becomes the accessible name instead.   */
/* -------------------------------------------------------------------------- */

interface ControlProps {
  id?: string;
  /** Accessible name when there is no visible label. */
  label?: string;
  invalid?: boolean;
  describedBy?: string;
  className?: string;
}

interface InputProps extends ControlProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  mono?: boolean;
  type?: 'text' | 'password';
  onPaste?: ClipboardEventHandler<HTMLInputElement>;
}

export function Input({
  value,
  onChange,
  label,
  invalid,
  describedBy,
  mono,
  className,
  type = 'text',
  ...props
}: InputProps) {
  return (
    <input
      type={type}
      value={value}
      onChange={(event) => {
        onChange(event.target.value);
      }}
      aria-label={label}
      aria-invalid={invalid ? true : undefined}
      aria-describedby={describedBy}
      autoComplete="off"
      autoCapitalize="off"
      spellCheck={false}
      className={cx('field', mono && 'font-mono text-[13px]', className)}
      {...props}
    />
  );
}

interface NumberInputProps<N extends number | null> extends ControlProps {
  value: N;
  onChange: (value: number | N) => void;
  /** Whether clearing the field means "not set". Otherwise the last valid number is kept. */
  nullable?: boolean;
  placeholder?: string;
}

const format = (value: number | null) => (value === null ? '' : String(value));

/**
 * Whole-number input. It holds its own text so the field can be momentarily
 * empty or mid-edit (`-`) while the model only ever sees valid integers.
 */
export function NumberInput<N extends number | null>({
  value,
  onChange,
  nullable,
  label,
  invalid,
  describedBy,
  className,
  ...props
}: NumberInputProps<N>) {
  const [text, setText] = useState(() => format(value));
  const [synced, setSynced] = useState<number | null>(value);

  // The model changed underneath (undo, template, another field): follow it.
  if (value !== synced) {
    setSynced(value);
    setText(format(value));
  }

  return (
    <input
      type="text"
      inputMode="numeric"
      value={text}
      onChange={(event) => {
        const raw = event.target.value.trim();
        setText(raw);
        if (raw === '') {
          if (nullable) {
            setSynced(null);
            onChange(null as N);
          }
        } else if (/^-?\d+$/.test(raw)) {
          const next = Number(raw);
          setSynced(next);
          onChange(next);
        }
      }}
      onBlur={() => {
        setText(format(value));
      }}
      aria-label={label}
      aria-invalid={invalid ? true : undefined}
      aria-describedby={describedBy}
      autoComplete="off"
      className={cx('field font-mono text-[13px] tabular-nums', className)}
      {...props}
    />
  );
}

interface SelectProps<T extends string> extends ControlProps {
  value: T;
  onChange: (value: T) => void;
  options: readonly Option<T>[];
}

export function Select<T extends string>({
  value,
  onChange,
  options,
  label,
  invalid,
  describedBy,
  className,
  ...props
}: SelectProps<T>) {
  return (
    <select
      value={value}
      onChange={(event) => {
        onChange(event.target.value as T);
      }}
      aria-label={label}
      aria-invalid={invalid ? true : undefined}
      aria-describedby={describedBy}
      className={cx('field pr-7', className)}
      {...props}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

interface TextAreaProps extends ControlProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
}

export function TextArea({
  value,
  onChange,
  label,
  invalid,
  describedBy,
  className,
  rows = 2,
  ...props
}: TextAreaProps) {
  return (
    <textarea
      value={value}
      rows={rows}
      onChange={(event) => {
        onChange(event.target.value);
      }}
      aria-label={label}
      aria-invalid={invalid ? true : undefined}
      aria-describedby={describedBy}
      autoComplete="off"
      autoCapitalize="off"
      spellCheck={false}
      className={cx('field resize-y font-mono text-[13px]', className)}
      {...props}
    />
  );
}

/* -------------------------------------------------------------------------- */
/* Labelled fields                                                            */
/* -------------------------------------------------------------------------- */

interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: string;
  className?: string;
}

interface ShellProps extends FieldProps {
  children: (control: { id: string; invalid: boolean; describedBy?: string }) => ReactNode;
}

function Shell({ label, hint, error, className, children }: ShellProps) {
  const id = useId();
  const noteId = `${id}-note`;
  const note = error ?? hint;
  return (
    <div className={cx('min-w-0', className)}>
      <label htmlFor={id} className="mb-1.5 block text-xs font-medium text-muted">
        {label}
      </label>
      {children({ id, invalid: error !== undefined, describedBy: note ? noteId : undefined })}
      {note && (
        <p
          id={noteId}
          className={cx('mt-1.5 text-xs leading-relaxed', error ? 'text-bad' : 'text-subtle')}
        >
          {note}
        </p>
      )}
    </div>
  );
}

export function TextField({
  label,
  hint,
  error,
  className,
  ...input
}: FieldProps & Omit<InputProps, keyof ControlProps>) {
  return (
    <Shell label={label} hint={hint} error={error} className={className}>
      {(control) => <Input {...input} {...control} />}
    </Shell>
  );
}

export function NumberField<N extends number | null>({
  label,
  hint,
  error,
  className,
  ...input
}: FieldProps & Omit<NumberInputProps<N>, keyof ControlProps>) {
  return (
    <Shell label={label} hint={hint} error={error} className={className}>
      {(control) => <NumberInput {...input} {...control} />}
    </Shell>
  );
}

export function SelectField<T extends string>({
  label,
  hint,
  error,
  className,
  ...select
}: FieldProps & Omit<SelectProps<T>, keyof ControlProps>) {
  return (
    <Shell label={label} hint={hint} error={error} className={className}>
      {(control) => <Select {...select} {...control} />}
    </Shell>
  );
}

interface ToggleProps {
  label: string;
  description?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  className?: string;
}

/** A switch with its explanation: the unit every security setting is made of. */
export function Toggle({ label, description, checked, onChange, className }: ToggleProps) {
  const id = useId();
  return (
    <div className={cx('flex items-start justify-between gap-6', className)}>
      <div className="min-w-0">
        <label htmlFor={id} className="block cursor-pointer text-[13px] font-medium text-ink">
          {label}
        </label>
        {description && (
          <p id={`${id}-note`} className="mt-0.5 text-xs leading-relaxed text-subtle">
            {description}
          </p>
        )}
      </div>
      <span className="relative mt-0.5 inline-flex h-5 w-9 shrink-0">
        <input
          id={id}
          type="checkbox"
          role="switch"
          checked={checked}
          onChange={(event) => {
            onChange(event.target.checked);
          }}
          aria-describedby={description ? `${id}-note` : undefined}
          className="peer absolute inset-0 z-10 cursor-pointer appearance-none rounded-full"
        />
        <span className="absolute inset-0 rounded-full bg-line-strong transition-colors peer-checked:bg-accent" />
        <span className="absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow-sm transition-transform peer-checked:translate-x-4" />
      </span>
    </div>
  );
}

interface SegmentedProps<T extends string> {
  /** Accessible name of the group. */
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: readonly Option<T>[];
  className?: string;
}

/** A compact either/or choice, shown as adjoining buttons. */
export function Segmented<T extends string>({
  label,
  value,
  onChange,
  options,
  className,
}: SegmentedProps<T>) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cx('inline-flex rounded-md bg-raised p-0.5', className)}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={option.value === value}
          onClick={() => {
            onChange(option.value);
          }}
          className={cx(
            'rounded-[5px] px-2.5 py-1 text-xs font-medium transition-colors',
            option.value === value
              ? 'bg-surface text-ink shadow-sm ring-1 ring-line'
              : 'text-muted hover:text-ink',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
