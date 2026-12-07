import { renderButton } from '../../../../partials';
import { NetShift } from '../../../types';

interface IRenderServerCheckProps {
  // Hidden when the dashboard has no section to check.
  visible: boolean;
  // The start call is in flight.
  starting: boolean;
  // The background job is running its way through the sections.
  running: boolean;
  // One job at a time: the start button is disabled while one runs.
  disabled: boolean;
  report: NetShift.ServersCheckReport | null;
  // UCI section name -> the name the dashboard shows for it.
  sectionNames: Record<string, string>;
  onStart: () => void;
}

function verdictLine(entry: NetShift.ServersCheckReportEntry): string {
  if (entry.error) {
    return entry.error;
  }

  switch (entry.verdict) {
    case 'works':
      return _('works (%s ms)').format(entry.delay_ms);
    case 'dpi_block':
      return _(
        'blocked by the provider: TCP connects, the traffic does not get through',
      );
    case 'no_answer':
      return _('no answer: the server does not accept TCP connections');
    case 'timeout':
      return _('the check did not finish in time');
    default:
      return entry.verdict ?? '';
  }
}

function reportRow(
  entry: NetShift.ServersCheckReportEntry,
  sectionNames: Record<string, string>,
) {
  const name = sectionNames[entry.section ?? ''] || entry.section || '';
  const rows = [`${name} — ${verdictLine(entry)}`];

  if (entry.verdict === 'dpi_block' && entry.suggestion) {
    rows.push(entry.suggestion);
  }

  return rows.map((row, i) =>
    E(
      'div',
      {
        class:
          i === 0
            ? 'pdk_dashboard-page__server-check__row'
            : 'pdk_dashboard-page__server-check__hint',
      },
      [row],
    ),
  );
}

// The "check all servers" row above the sections grid: one button that starts
// the background job (netshift check_servers), and its live report — one line
// per proxy section, the sections still waiting marked with an hourglass.
export function renderServerCheck({
  visible,
  starting,
  running,
  disabled,
  report,
  sectionNames,
  onStart,
}: IRenderServerCheckProps) {
  if (!visible) {
    return E('div', {});
  }

  const children = [
    E(
      'div',
      { class: 'pdk_dashboard-page__sections-toolbar__title' },
      _('Servers'),
    ),
    renderButton({
      text: running
        ? _('Checking… %s/%s').format(report?.done ?? 0, report?.total ?? 0)
        : _('Check all servers'),
      loading: starting,
      disabled: disabled || running,
      onClick: onStart,
      classNames: ['dashboard-check-all-servers'],
    }),
  ];

  if (report) {
    const done = new Set(report.results.map((entry) => entry.section));

    // The sections the job has not reached yet: an hourglass each, in the
    // order the dashboard lists them, so the report fills in top to bottom.
    const pending = running
      ? Object.keys(sectionNames)
          .filter((section) => !done.has(section))
          .map((section) =>
            E(
              'div',
              { class: 'pdk_dashboard-page__server-check__row' },
              `${sectionNames[section]} — ⏳`,
            ),
          )
      : [];

    children.push(
      E(
        'div',
        { class: 'pdk_dashboard-page__server-check__report' },
        report.results.length + pending.length > 0
          ? [
              ...report.results.flatMap((entry) =>
                reportRow(entry, sectionNames),
              ),
              ...pending,
            ]
          : [report.message ?? ''],
      ),
    );
  }

  return E('div', { class: 'pdk_dashboard-page__sections-toolbar' }, children);
}
