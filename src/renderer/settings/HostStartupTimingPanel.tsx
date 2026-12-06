import { SettingsListLayout } from '../settings-ui/SettingsListTable';
import { useId } from 'react';
import type { HostStartupTiming } from '../../shared/host-startup-timing';
import { hostStartupCounts } from '../../shared/host-startup-timing';
import { useHostTranslation } from '../HostTranslation';
import { SettingsContent, SettingsSection } from '../settings-ui/SettingsSections';
import { SettingsTextarea } from '../settings-ui/SettingsInput';
import '../settings-ui/startup-timing.css';

export function HostStartupTimingPanel({ timing }: { timing?: HostStartupTiming }) {
  const { t, language } = useHostTranslation();
  const dataId = useId();
  const durationHeadingId = useId();
  const countsHeadingId = useId();
  const number = new Intl.NumberFormat(language, { maximumFractionDigits: 1 });
  const ms = (value?: number) => (value === undefined ? '—' : `${number.format(value)} ms`);
  return (
    <SettingsSection
      className="startup-timing-panel"
      title={t('settings.startup.title')}
      hint={t('settings.startup.description')}
      data-testid="host-startup-timing"
      collapsible
    >
      {!timing ? (
        <p>{t('settings.startup.unavailable')}</p>
      ) : (
        <>
          <SettingsContent>
            <div className="host-startup-overview">
              <section aria-labelledby={durationHeadingId}>
                <div className="host-startup-overview-heading">
                  <h3 id={durationHeadingId}>{t('settings.startup.duration')}</h3>
                  <p className="about-startup-note" data-testid="host-startup-state">
                    {t(
                      timing.complete ? 'settings.startup.complete' : 'settings.startup.recording',
                    )}
                  </p>
                </div>
                <dl className="about-startup-summary">
                  <div>
                    <dt>{t('settings.startup.shown')}</dt>
                    <dd data-testid="host-startup-shown">{ms(timing.milestones.shown)}</dd>
                  </div>
                  <div>
                    <dt>{t('settings.startup.ready')}</dt>
                    <dd data-testid="host-startup-ready">{ms(timing.milestones.ready)}</dd>
                  </div>
                  <div>
                    <dt>{t('settings.startup.finished')}</dt>
                    <dd>{ms(timing.elapsedMs)}</dd>
                  </div>
                  <div>
                    <dt>{t('settings.startup.processEntry')}</dt>
                    <dd>{ms(timing.processEntryMs)}</dd>
                  </div>
                </dl>
              </section>
              <section aria-labelledby={countsHeadingId}>
                <h3 id={countsHeadingId} className="host-startup-overview-heading">
                  {t('settings.startup.countsHeading')}
                </h3>
                <dl className="about-startup-counts">
                  {hostStartupCounts.map((id) => (
                    <div key={id}>
                      <dt>{t(`settings.startup.count.${id}`)}</dt>
                      <dd data-startup-count={id}>
                        {timing.counts[id] === undefined
                          ? '—'
                          : `${number.format(timing.counts[id]!)}${id.endsWith('Bytes') ? ' B' : ''}`}
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            </div>
            <SettingsListLayout
              title={t('settings.startup.phase')}
              tableClassName="startup-timing-table"
              toolbar={null}
              frame={{
                count: t('settings.settingsListTable.unlimitedCount', {
                  count: timing.phases.length,
                }),
              }}
            >
              <thead>
                <tr>
                  <th scope="col">{t('settings.startup.phase')}</th>
                  <th scope="col">{t('settings.startup.start')}</th>
                  <th scope="col">{t('settings.startup.duration')}</th>
                  <th scope="col">{t('settings.startup.state')}</th>
                </tr>
              </thead>
              <tbody>
                {timing.phases.map((row) => (
                  <tr key={row.id} data-startup-phase={row.id}>
                    <td>{t(`settings.startup.phase.${row.id}`)}</td>
                    <td>{ms(row.startMs)}</td>
                    <td>{ms(row.durationMs)}</td>
                    <td>{t(`settings.startup.state.${row.state}`)}</td>
                  </tr>
                ))}
              </tbody>
            </SettingsListLayout>
            <SettingsListLayout
              title={t('settings.startup.work')}
              tableClassName="startup-timing-table"
              toolbar={null}
              frame={{
                count: t('settings.settingsListTable.unlimitedCount', {
                  count: timing.work.length,
                }),
              }}
            >
              <thead>
                <tr>
                  <th scope="col">{t('settings.startup.work')}</th>
                  <th scope="col">{t('settings.startup.calls')}</th>
                  <th scope="col">{t('settings.startup.total')}</th>
                  <th scope="col">{t('settings.startup.max')}</th>
                </tr>
              </thead>
              <tbody>
                {timing.work.map((row) => (
                  <tr key={row.id} data-startup-work={row.id}>
                    <td>{t(`settings.startup.work.${row.id}`)}</td>
                    <td>{number.format(row.calls)}</td>
                    <td>{ms(row.totalMs)}</td>
                    <td>{ms(row.maxMs)}</td>
                  </tr>
                ))}
              </tbody>
            </SettingsListLayout>
            <div className="host-startup-notes about-startup-note">
              <p>{t('settings.startup.overlap')}</p>
              {timing.complete && <p>{t('settings.startup.missingValue')}</p>}
            </div>
          </SettingsContent>
          <SettingsSection variant="row" title={t('settings.startup.data')} collapsible>
            <SettingsContent className="about-startup-data">
              <label htmlFor={dataId}>{t('settings.startup.dataDescription')}</label>
              <SettingsTextarea
                id={dataId}
                value={JSON.stringify(timing, null, 2)}
                readOnly
                rows={10}
                spellCheck={false}
                data-testid="host-startup-json"
              />
            </SettingsContent>
          </SettingsSection>
        </>
      )}
    </SettingsSection>
  );
}
