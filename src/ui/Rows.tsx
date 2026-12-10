import { Plus, X } from 'lucide-react';
import type { ReactNode } from 'react';
import type { DataEntry, Pair } from '../k8s/schema';
import { Button, IconButton } from './Button';
import { cx } from './cx';
import { useErrors } from './errors';
import { Input, TextArea } from './fields';

interface RowsProps<T> {
  /** Model path of the list, used to find the errors of each row. */
  path: string;
  items: readonly T[];
  onChange: (items: T[]) => void;
  create: () => T;
  /** Label of the add button, e.g. "Add port". */
  addLabel: string;
  /** What one row is called in the remove button, e.g. "port". */
  itemLabel: string;
  /** Grid template for the cells of a row. */
  columns: string;
  /** Column captions, shown once above the first row. */
  headers?: readonly string[];
  children: (item: T, update: (patch: Partial<T>) => void, index: number) => ReactNode;
}

/** An editable list where each item is one row of inline controls. */
export function Rows<T extends object>({
  path,
  items,
  onChange,
  create,
  addLabel,
  itemLabel,
  columns,
  headers,
  children,
}: RowsProps<T>) {
  const errors = useErrors();
  const listError = errors.at(path);

  return (
    <div>
      {headers && items.length > 0 && (
        <div aria-hidden className={cx('mb-1.5 hidden gap-2 pr-10 @md:grid', columns)}>
          {headers.map((header) => (
            <span key={header} className="text-[11px] font-medium text-subtle">
              {header}
            </span>
          ))}
        </div>
      )}
      <ul className="space-y-2">
        {items.map((item, index) => {
          const rowErrors = [...new Set(errors.under(`${path}.${index}`))];
          return (
            // Rows have no identity of their own; position is the only stable key.
            <li key={index}>
              <div className="flex items-start gap-2">
                <div className={cx('grid min-w-0 flex-1 grid-cols-1 gap-2', columns)}>
                  {children(
                    item,
                    (patch) => {
                      onChange(
                        items.map((other, i) => (i === index ? { ...other, ...patch } : other)),
                      );
                    },
                    index,
                  )}
                </div>
                <IconButton
                  label={`Remove ${itemLabel} ${index + 1}`}
                  variant="danger"
                  onClick={() => {
                    onChange(items.filter((_, i) => i !== index));
                  }}
                >
                  <X aria-hidden className="size-4" />
                </IconButton>
              </div>
              {rowErrors.map((message) => (
                <p key={message} className="mt-1 text-xs leading-relaxed text-bad">
                  {message}
                </p>
              ))}
            </li>
          );
        })}
      </ul>
      {listError && <p className="mt-2 text-xs text-bad">{listError}</p>}
      <Button
        variant="ghost"
        size="sm"
        className={cx('-ml-1.5', items.length > 0 && 'mt-2')}
        onClick={() => {
          onChange([...items, create()]);
        }}
      >
        <Plus aria-hidden className="size-3.5" />
        {addLabel}
      </Button>
    </div>
  );
}

interface PairsProps {
  path: string;
  items: readonly Pair[];
  onChange: (items: Pair[]) => void;
  /** What one row is called, e.g. "label". */
  itemLabel: string;
  keyPlaceholder?: string;
  valuePlaceholder?: string;
}

/** Key-value rows for labels, annotations and selectors. */
export function Pairs({
  path,
  items,
  onChange,
  itemLabel,
  keyPlaceholder = 'key',
  valuePlaceholder = 'value',
}: PairsProps) {
  const errors = useErrors();
  return (
    <Rows
      path={path}
      items={items}
      onChange={onChange}
      create={() => ({ key: '', value: '' })}
      addLabel={`Add ${itemLabel}`}
      itemLabel={itemLabel}
      columns="@md:grid-cols-2"
    >
      {(pair, update, index) => {
        const invalid = errors.under(`${path}.${index}`).length > 0;
        return (
          <>
            <Input
              label={`${itemLabel} ${index + 1} key`}
              value={pair.key}
              onChange={(key) => {
                update({ key });
              }}
              placeholder={keyPlaceholder}
              invalid={invalid}
              mono
            />
            <Input
              label={`${itemLabel} ${index + 1} value`}
              value={pair.value}
              onChange={(value) => {
                update({ value });
              }}
              placeholder={valuePlaceholder}
              invalid={invalid}
              mono
            />
          </>
        );
      }}
    </Rows>
  );
}

interface DataRowsProps {
  path: string;
  items: readonly DataEntry[];
  onChange: (items: DataEntry[]) => void;
  /** Hides values as they are typed. */
  secret?: boolean;
}

/** Key-value rows whose values can span several lines, for ConfigMap and Secret data. */
export function DataRows({ path, items, onChange, secret }: DataRowsProps) {
  const errors = useErrors();
  return (
    <Rows
      path={path}
      items={items}
      onChange={onChange}
      create={() => ({ key: '', value: '' })}
      addLabel="Add entry"
      itemLabel="entry"
      columns="@md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]"
      headers={['Key', 'Value']}
    >
      {(entry, update, index) => {
        const invalid = errors.under(`${path}.${index}`).length > 0;
        const multiline = entry.value.includes('\n');
        return (
          <>
            <Input
              label={`Entry ${index + 1} key`}
              value={entry.key}
              onChange={(key) => {
                update({ key });
              }}
              placeholder={secret ? 'password' : 'LOG_LEVEL or app.properties'}
              invalid={invalid}
              mono
            />
            {secret && !multiline ? (
              <Input
                type="password"
                label={`Entry ${index + 1} value`}
                value={entry.value}
                onChange={(value) => {
                  update({ value });
                }}
                // A single-line input silently drops line breaks, which would
                // corrupt a pasted certificate or key.
                onPaste={(event) => {
                  const pasted = event.clipboardData.getData('text');
                  if (pasted.includes('\n')) {
                    event.preventDefault();
                    update({ value: pasted });
                  }
                }}
                placeholder="value"
                mono
              />
            ) : (
              <TextArea
                label={`Entry ${index + 1} value`}
                value={entry.value}
                onChange={(value) => {
                  update({ value });
                }}
                placeholder="value"
                rows={multiline ? Math.min(12, entry.value.split('\n').length + 1) : 1}
              />
            )}
          </>
        );
      }}
    </Rows>
  );
}
