import {
  CONCURRENCY_POLICIES,
  DEPLOYMENT_STRATEGIES,
  RESTART_POLICIES,
  type JobSettings,
  type VolumeClaim,
  type Workload,
} from '../../k8s/schema';
import { useErrors } from '../../ui/errors';
import { Input, NumberField, SelectField, TextField, Toggle } from '../../ui/fields';
import { Rows } from '../../ui/Rows';
import { FieldGrid, Section } from '../../ui/Section';
import { PodForm } from './PodForm';
import type { FormProps } from './types';

function JobFields({ job, onChange }: { job: JobSettings; onChange: (job: JobSettings) => void }) {
  const errors = useErrors();
  return (
    <FieldGrid className="@md:grid-cols-3">
      <NumberField
        label="Completions"
        value={job.completions}
        error={errors.at('job.completions')}
        onChange={(completions) => {
          onChange({ ...job, completions });
        }}
      />
      <NumberField
        label="Parallelism"
        value={job.parallelism}
        error={errors.at('job.parallelism')}
        onChange={(parallelism) => {
          onChange({ ...job, parallelism });
        }}
      />
      <NumberField
        label="Retries"
        value={job.backoffLimit}
        error={errors.at('job.backoffLimit')}
        onChange={(backoffLimit) => {
          onChange({ ...job, backoffLimit });
        }}
      />
      <SelectField
        label="On failure"
        value={job.restartPolicy}
        options={[
          { value: RESTART_POLICIES[0], label: 'Start a new pod' },
          { value: RESTART_POLICIES[1], label: 'Restart the container' },
        ]}
        onChange={(restartPolicy) => {
          onChange({ ...job, restartPolicy });
        }}
      />
      <NumberField
        label="Delete after (s)"
        className="@md:col-span-2"
        value={job.ttlSecondsAfterFinished}
        error={errors.at('job.ttlSecondsAfterFinished')}
        hint="Finished jobs are removed after this delay. Empty keeps them forever."
        placeholder="Never"
        onChange={(ttlSecondsAfterFinished) => {
          onChange({ ...job, ttlSecondsAfterFinished });
        }}
        nullable
      />
    </FieldGrid>
  );
}

function DeploymentSettings({ value, onChange }: FormProps<'Deployment'>) {
  const errors = useErrors();
  return (
    <Section title="Rollout" paths={['replicas']}>
      <FieldGrid>
        <NumberField
          label="Replicas"
          value={value.replicas}
          error={errors.at('replicas')}
          hint="Two or more keep the app available during restarts and node maintenance."
          onChange={(replicas) => {
            onChange({ ...value, replicas });
          }}
        />
        <SelectField
          label="Update strategy"
          value={value.strategy}
          options={[
            { value: DEPLOYMENT_STRATEGIES[0], label: 'Rolling update' },
            { value: DEPLOYMENT_STRATEGIES[1], label: 'Recreate (with downtime)' },
          ]}
          onChange={(strategy) => {
            onChange({ ...value, strategy });
          }}
        />
      </FieldGrid>
    </Section>
  );
}

function StatefulSetSettings({ value, onChange }: FormProps<'StatefulSet'>) {
  const errors = useErrors();
  return (
    <>
      <Section title="Identity" paths={['replicas', 'serviceName']}>
        <FieldGrid>
          <NumberField
            label="Replicas"
            value={value.replicas}
            error={errors.at('replicas')}
            onChange={(replicas) => {
              onChange({ ...value, replicas });
            }}
          />
          <TextField
            label="Governing service"
            value={value.serviceName}
            error={errors.at('serviceName')}
            hint="Headless service that gives each pod a stable DNS name."
            onChange={(serviceName) => {
              onChange({ ...value, serviceName });
            }}
            mono
          />
        </FieldGrid>
      </Section>

      <Section
        title="Persistent storage"
        paths={['volumeClaims']}
        description="Each replica gets its own volume from these templates, and keeps it across restarts and rescheduling."
      >
        <Rows
          path="volumeClaims"
          items={value.volumeClaims}
          onChange={(volumeClaims) => {
            onChange({ ...value, volumeClaims });
          }}
          create={(): VolumeClaim => ({
            name: 'data',
            mountPath: '/data',
            size: '10Gi',
            storageClassName: '',
          })}
          addLabel="Add volume claim"
          itemLabel="volume claim"
          columns="@md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_5.5rem_minmax(0,1fr)]"
          headers={['Name', 'Mount path', 'Size', 'Storage class']}
        >
          {(claim, update, index) => (
            <>
              <Input
                label={`Claim ${index + 1} name`}
                value={claim.name}
                placeholder="data"
                onChange={(name) => {
                  update({ name });
                }}
                mono
              />
              <Input
                label={`Claim ${index + 1} mount path`}
                value={claim.mountPath}
                placeholder="/data"
                onChange={(mountPath) => {
                  update({ mountPath });
                }}
                mono
              />
              <Input
                label={`Claim ${index + 1} size`}
                value={claim.size}
                placeholder="10Gi"
                onChange={(size) => {
                  update({ size });
                }}
                mono
              />
              <Input
                label={`Claim ${index + 1} storage class`}
                value={claim.storageClassName}
                placeholder="Default"
                onChange={(storageClassName) => {
                  update({ storageClassName });
                }}
                mono
              />
            </>
          )}
        </Rows>
      </Section>
    </>
  );
}

function JobSettingsSection({ value, onChange }: FormProps<'Job'>) {
  return (
    <Section title="Execution" paths={['job']}>
      <JobFields
        job={value.job}
        onChange={(job) => {
          onChange({ ...value, job });
        }}
      />
    </Section>
  );
}

function CronJobSettings({ value, onChange }: FormProps<'CronJob'>) {
  const errors = useErrors();
  return (
    <>
      <Section
        title="Schedule"
        paths={['schedule', 'timeZone', 'successfulJobsHistoryLimit', 'failedJobsHistoryLimit']}
      >
        <FieldGrid>
          <TextField
            label="Cron expression"
            value={value.schedule}
            error={errors.at('schedule')}
            hint="Minute, hour, day of month, month, day of week."
            placeholder="0 3 * * *"
            onChange={(schedule) => {
              onChange({ ...value, schedule });
            }}
            mono
          />
          <TextField
            label="Time zone"
            value={value.timeZone}
            error={errors.at('timeZone')}
            hint="IANA name. Empty uses the cluster's time zone."
            placeholder="Europe/Paris"
            onChange={(timeZone) => {
              onChange({ ...value, timeZone });
            }}
            mono
          />
          <SelectField
            label="If the previous run is still going"
            className="@md:col-span-2"
            value={value.concurrencyPolicy}
            options={[
              { value: CONCURRENCY_POLICIES[0], label: 'Run both at the same time' },
              { value: CONCURRENCY_POLICIES[1], label: 'Skip this run' },
              { value: CONCURRENCY_POLICIES[2], label: 'Replace the previous run' },
            ]}
            onChange={(concurrencyPolicy) => {
              onChange({ ...value, concurrencyPolicy });
            }}
          />
          <NumberField
            label="Successful runs to keep"
            value={value.successfulJobsHistoryLimit}
            error={errors.at('successfulJobsHistoryLimit')}
            onChange={(successfulJobsHistoryLimit) => {
              onChange({ ...value, successfulJobsHistoryLimit });
            }}
          />
          <NumberField
            label="Failed runs to keep"
            value={value.failedJobsHistoryLimit}
            error={errors.at('failedJobsHistoryLimit')}
            onChange={(failedJobsHistoryLimit) => {
              onChange({ ...value, failedJobsHistoryLimit });
            }}
          />
        </FieldGrid>
        <Toggle
          className="mt-5"
          label="Suspend"
          description="Keep the CronJob in the cluster without starting new runs."
          checked={value.suspend}
          onChange={(suspend) => {
            onChange({ ...value, suspend });
          }}
        />
      </Section>

      <Section title="Execution" paths={['job']}>
        <JobFields
          job={value.job}
          onChange={(job) => {
            onChange({ ...value, job });
          }}
        />
      </Section>
    </>
  );
}

interface WorkloadFormProps {
  value: Workload;
  onChange: (next: Workload) => void;
}

export function WorkloadForm({ value, onChange }: WorkloadFormProps) {
  const pod = (
    <PodForm
      pod={value.pod}
      longRunning={value.kind !== 'Job' && value.kind !== 'CronJob'}
      onChange={(next) => {
        onChange({ ...value, pod: next });
      }}
    />
  );

  switch (value.kind) {
    case 'Deployment':
      return (
        <>
          <DeploymentSettings value={value} onChange={onChange} />
          {pod}
        </>
      );
    case 'StatefulSet':
      return (
        <>
          <StatefulSetSettings value={value} onChange={onChange} />
          {pod}
        </>
      );
    case 'DaemonSet':
      return pod;
    case 'Job':
      return (
        <>
          <JobSettingsSection value={value} onChange={onChange} />
          {pod}
        </>
      );
    case 'CronJob':
      return (
        <>
          <CronJobSettings value={value} onChange={onChange} />
          {pod}
        </>
      );
  }
}
