import { renderButton } from '../../../../partials';
import { NetShift } from '../../../types';
import { SKELETON_SHIMMER_DURATION } from '../../../../constants';
import type { DashboardViewMode } from '../../../../helpers/dashboardView';
import { sortOutboundsByLatency } from '../sortOutbounds';
import {
  describeSubscriptionInfo,
  formatRelativeAge,
  formatSubscriptionSchedule,
  isSubscriptionStale,
  type SubscriptionInfo,
} from '../../../../helpers/subscriptionInfo';
import { formatSelectionReason } from '../../../../helpers/dashboardSelection';
import { describeVpnStatus } from '../../../../helpers/vpnStatus';
import { canWriteNetshift } from '../../../../helpers/serverCheck';
import { prettyBytes } from '../../../../helpers/prettyBytes';

// The color class of a delay: the same thresholds for tiles and list rows.
function getLatencyClassName(latency: number) {
  if (!latency) {
    return 'pdk_dashboard-page__outbound-grid__item__latency--empty';
  }

  if (latency < 800) {
    return 'pdk_dashboard-page__outbound-grid__item__latency--green';
  }

  if (latency < 1500) {
    return 'pdk_dashboard-page__outbound-grid__item__latency--yellow';
  }

  return 'pdk_dashboard-page__outbound-grid__item__latency--red';
}

// What a refresh button updates: one feed block (`feed` is the block's
// sing-box group tag, which the backend resolves to the feed URL) or, without
// `feed`, every feed of the section. `key` is the section/subgroup code that
// marks the button as the one in progress.
export interface IRefreshFeedTarget {
  feed?: string;
  key: string;
}

interface IRenderSectionsProps {
  loading: boolean;
  failed: boolean;
  // With `failed`: the reason is that no section has a connection yet.
  notConfigured?: boolean;
  section: NetShift.OutboundGroup;
  onTestLatency: () => void;
  onChooseOutbound: (selector: string, tag: string) => void;
  latencyFetching: boolean;
  // Outbound codes whose latency is being measured right now.
  pendingOutbounds: string[];
  viewMode: DashboardViewMode;
  sortByPing: boolean;
  onToggleViewMode: () => void;
  onToggleSortByPing: () => void;
  // Subscription sections only: refresh one feed (subgroup header) or the whole
  // section (header of a section without feed blocks). Absent outside the
  // dashboard.
  onRefreshFeed?: (
    section: NetShift.OutboundGroup,
    feed: IRefreshFeedTarget,
  ) => void;
  // The refresh in flight ('all', or the key of the button that started it):
  // that button spins, every other refresh button is disabled.
  subscriptionRefreshKey?: string | null;
  // Traffic and expiry the panels of this section's subscriptions report.
  subscriptionInfo: SubscriptionInfo[];
}

function renderFailedState() {
  return E(
    'div',
    {
      class: 'card pdk_dashboard-page__outbound-section centered',
      style: 'height: 127px',
    },
    E('span', {}, [E('span', {}, _('Dashboard currently unavailable'))]),
  );
}

// The Sections tab of the page (LuCI switches tabs on a click of the link).
function openSectionsTab() {
  document
    .querySelector<HTMLElement>('.cbi-tabmenu li[data-tab="section"] a')
    ?.click();
}

// A fresh install: the default section has no link, so NetShift does not run.
// Say what to do instead of "unavailable".
function renderNotConfiguredState() {
  return E(
    'div',
    {
      class:
        'card pdk_dashboard-page__outbound-section pdk_dashboard-page__setup',
    },
    [
      E('b', {}, _('NetShift is not set up yet')),
      E(
        'p',
        {},
        _(
          'None of the sections has a connection, so NetShift is not running. Open the Sections tab, paste a server link or a subscription URL into a section (or choose the interface of a VPN section) and press Save & Apply.',
        ),
      ),
      renderButton({
        text: _('Open Sections'),
        onClick: openSectionsTab,
      }),
    ],
  );
}

function renderLoadingState() {
  return E('div', {
    id: 'dashboard-sections-grid-skeleton',
    class: 'card pdk_dashboard-page__outbound-section skeleton',
    style: 'height: 127px',
  });
}

// The widget is rebuilt on every latency result. Starting each new skeleton
// at the shared shimmer phase keeps the animation running instead of
// restarting it.
function renderSkeleton(style: string) {
  const phase = Math.round(performance.now() % SKELETON_SHIMMER_DURATION);

  return E('div', {
    class: 'skeleton',
    style: `${style}; --skeleton-phase: -${phase}ms`,
  });
}

function fmt(template: string, ...args: Array<string | number>): string {
  let index = 0;

  return template.replace(/%s/g, () => String(args[index++] ?? ''));
}

// One line per feed: traffic used of the quota, schedule, relative refresh age and stale warning.
function renderSubscriptionInfo(
  infos: SubscriptionInfo[],
  section: NetShift.OutboundGroup,
) {
  const now = Math.floor(Date.now() / 1000);
  const interval = section.subscriptionUpdateInterval;
  const updateTime = section.subscriptionUpdateTime;

  if (infos.length === 0) {
    const schedule = formatSubscriptionSchedule(interval, updateTime);

    if (!schedule) {
      return null;
    }

    return E('div', { class: 'pdk_dashboard-page__subscription-info' }, [
      E('div', { class: 'pdk_dashboard-page__subscription-info__row' }, [
        E(
          'span',
          { class: 'pdk_dashboard-page__subscription-info__text' },
          `${_('Schedule')}: ${schedule}`,
        ),
      ]),
    ]);
  }

  return E(
    'div',
    { class: 'pdk_dashboard-page__subscription-info' },
    infos.map((info, index) => {
      const line = describeSubscriptionInfo(info, now);
      const parts: string[] = [];

      if (line.used !== null) {
        parts.push(
          line.total !== null
            ? `${_('Traffic')}: ${prettyBytes(line.used)} / ${prettyBytes(line.total)}`
            : `${_('Traffic')}: ${prettyBytes(line.used)}`,
        );
      }

      if (line.expireDate !== null && line.daysLeft !== null) {
        parts.push(
          line.daysLeft < 0
            ? `${_('Expired')}: ${line.expireDate}`
            : `${_('Expires')}: ${line.expireDate} (${line.daysLeft} ${_('days left')})`,
        );
      }

      if (info.refreshState === 'unreachable') {
        parts.push(_('Subscription server unreachable'));
      } else if (info.refreshState === 'failed') {
        parts.push(_('Failed to update subscription'));
      }
      if (info.usingCache) parts.push(_('Using cached servers'));

      const schedule =
        index === 0 || interval === 'provider'
          ? formatSubscriptionSchedule(interval, updateTime, info.updateHours)
          : null;
      if (schedule) {
        parts.push(`${_('Schedule')}: ${schedule}`);
      }

      const age = formatRelativeAge(info.lastSuccess, now);
      const exactTime =
        info.lastSuccess && info.lastSuccess > 0 && info.lastSuccess <= now
          ? new Date(info.lastSuccess * 1000).toLocaleString()
          : '';
      if (age) {
        parts.push(fmt(_('Updated %s'), age));
      }

      const stale = isSubscriptionStale(
        info.lastSuccess,
        interval,
        now,
        info.updateHours,
      );

      const feedLabel =
        line.title ||
        (info.feedNumber ? fmt(_('Feed %s'), info.feedNumber) : '');
      const name = infos.length > 1 && feedLabel ? `${feedLabel}: ` : '';
      const text = E(
        'span',
        {
          class: `pdk_dashboard-page__subscription-info__text${line.exhausted ? ' pdk_dashboard-page__subscription-info__text--exhausted' : ''}`,
          ...(exactTime
            ? { title: fmt(_('Last successful refresh: %s'), exactTime) }
            : {}),
        },
        name + parts.join(' · '),
      );

      return E('div', { class: 'pdk_dashboard-page__subscription-info__row' }, [
        E('div', { class: 'pdk_dashboard-page__subscription-info__line' }, [
          text,
          ...(stale
            ? [
                E(
                  'span',
                  {
                    class:
                      'pdk_dashboard-page__pill pdk_dashboard-page__pill--warning',
                    title: _(
                      'Subscription cache is older than twice the configured update interval',
                    ),
                  },
                  _('Stale'),
                ),
              ]
            : []),
        ]),
        ...(line.percent !== null
          ? [
              E(
                'div',
                { class: 'pdk_dashboard-page__subscription-info__bar' },
                [
                  E('div', {
                    class: `pdk_dashboard-page__subscription-info__bar__fill${line.percent >= 90 ? ' pdk_dashboard-page__subscription-info__bar__fill--high' : ''}`,
                    style: `width: ${line.percent}%`,
                  }),
                ],
              ),
            ]
          : []),
      ]);
    }),
  );
}

function renderSelectionStatus(
  section: NetShift.OutboundGroup,
  onChooseOutbound: (selector: string, tag: string) => void,
) {
  const info = section.selectionInfo;

  if (!info) {
    return null;
  }

  const reason = formatSelectionReason(info);
  const showReturnAuto =
    info.mode === 'manual' && Boolean(info.autoGroupCode) && canWriteNetshift();

  if (!info.failoverActive && !reason && !showReturnAuto) {
    return null;
  }

  return E('div', { class: 'pdk_dashboard-page__meta-bar' }, [
    ...(info.failoverActive
      ? [
          E(
            'span',
            {
              class:
                'pdk_dashboard-page__pill pdk_dashboard-page__pill--warning',
            },
            _('Failover: Direct — servers unavailable'),
          ),
        ]
      : []),
    ...(reason
      ? [E('span', { class: 'pdk_dashboard-page__meta-bar__text' }, reason)]
      : []),
    ...(showReturnAuto
      ? [
          renderButton({
            text: _('Return to auto'),
            onClick: () => onChooseOutbound(section.code, info.autoGroupCode!),
            classNames: ['pdk_dashboard-page__return-auto'],
          }),
        ]
      : []),
  ]);
}

function renderVpnStatusBar(vpnStatus: NetShift.VpnTunnelStatus) {
  const now = Math.floor(Date.now() / 1000);
  const summary = describeVpnStatus(vpnStatus, now);
  const protoText =
    summary.interfaceName && summary.protocolLabel !== summary.interfaceName
      ? `${summary.protocolLabel} · ${summary.interfaceName}`
      : summary.protocolLabel;

  return E('div', { class: 'pdk_dashboard-page__meta-bar' }, [
    E(
      'span',
      {
        class: `pdk_dashboard-page__pill ${summary.up ? 'pdk_dashboard-page__pill--up' : 'pdk_dashboard-page__pill--down'}`,
      },
      summary.stateLabel,
    ),
    E('span', { class: 'pdk_dashboard-page__meta-bar__item' }, protoText),
    ...(summary.handshakeAge
      ? [
          E(
            'span',
            {
              class: `pdk_dashboard-page__meta-bar__item${summary.handshakeStale ? ' pdk_dashboard-page__meta-bar__item--warning' : ''}`,
            },
            fmt(_('Handshake: %s'), summary.handshakeAge),
          ),
        ]
      : summary.noHandshake
        ? [
            E(
              'span',
              { class: 'pdk_dashboard-page__meta-bar__item' },
              _('No handshake'),
            ),
          ]
        : []),
    ...(summary.endpoint
      ? [
          E(
            'span',
            { class: 'pdk_dashboard-page__meta-bar__item' },
            summary.endpoint,
          ),
        ]
      : []),
    E(
      'span',
      { class: 'pdk_dashboard-page__meta-bar__item' },
      `RX ${summary.rxText} / TX ${summary.txText}`,
    ),
  ]);
}

export function renderDefaultState({
  section,
  onChooseOutbound,
  onTestLatency,
  latencyFetching,
  pendingOutbounds,
  viewMode,
  sortByPing,
  onToggleViewMode,
  onToggleSortByPing,
  onRefreshFeed,
  subscriptionRefreshKey,
  subscriptionInfo,
}: IRenderSectionsProps) {
  // Subscription refresh is only offered when the dashboard wired the handler
  // (the loading/failed placeholders render without one).
  const canRefresh = Boolean(section.isSubscription && onRefreshFeed);
  const hasSubgroups = (section.subgroups?.length ?? 0) > 0;

  function renderRefreshButton(feed: IRefreshFeedTarget) {
    return renderButton({
      text: _('Refresh subscription'),
      loading: subscriptionRefreshKey === feed.key,
      disabled: Boolean(subscriptionRefreshKey),
      onClick: () => onRefreshFeed?.(section, feed),
      classNames: ['dashboard-sections-grid-item-refresh-subscription'],
    });
  }

  function renderOutbound(outbound: NetShift.Outbound) {
    const getLatencyClass = () => getLatencyClassName(outbound.latency);

    return E(
      'div',
      {
        class: `card pdk_dashboard-page__outbound-grid__item ${outbound.selected ? 'pdk_dashboard-page__outbound-grid__item--active' : ''} ${section.withTagSelect ? 'pdk_dashboard-page__outbound-grid__item--selectable' : ''}`,
        click: () =>
          section.withTagSelect &&
          onChooseOutbound(section.code, outbound.code),
      },
      [
        E('b', {}, outbound.displayName),
        E('div', { class: 'pdk_dashboard-page__outbound-grid__item__footer' }, [
          E(
            'div',
            { class: 'pdk_dashboard-page__outbound-grid__item__type' },
            outbound.type,
          ),
          pendingOutbounds.includes(outbound.code)
            ? renderSkeleton('width: 44px; height: 16px')
            : E(
                'div',
                { class: getLatencyClass() },
                outbound.latency ? `${outbound.latency}ms` : 'N/A',
              ),
        ]),
      ],
    );
  }

  function renderRow(outbound: NetShift.Outbound) {
    return E(
      'div',
      {
        class: `pdk_dashboard-page__outbound-row ${outbound.selected ? 'pdk_dashboard-page__outbound-row--active' : ''} ${section.withTagSelect ? 'pdk_dashboard-page__outbound-row--selectable' : ''}`,
        click: () =>
          section.withTagSelect &&
          onChooseOutbound(section.code, outbound.code),
      },
      [
        E(
          'b',
          { class: 'pdk_dashboard-page__outbound-row__name' },
          outbound.displayName,
        ),
        E(
          'span',
          { class: 'pdk_dashboard-page__outbound-row__type' },
          outbound.type,
        ),
        pendingOutbounds.includes(outbound.code)
          ? renderSkeleton('width: 44px; height: 16px; margin-left: auto')
          : E(
              'span',
              {
                class: `pdk_dashboard-page__outbound-row__latency ${getLatencyClassName(outbound.latency)}`,
              },
              outbound.latency ? `${outbound.latency}ms` : 'N/A',
            ),
        outbound.selected
          ? E(
              'span',
              { class: 'pdk_dashboard-page__outbound-row__badge' },
              _('Active'),
            )
          : E('span', {
              class: 'pdk_dashboard-page__outbound-row__badge-space',
            }),
      ],
    );
  }

  function renderOutbounds(outbounds: NetShift.Outbound[], key: string) {
    const items = sortByPing ? sortOutboundsByLatency(outbounds) : outbounds;

    if (viewMode === 'tiles') {
      return E(
        'div',
        { class: 'pdk_dashboard-page__outbound-grid' },
        items.map((outbound) => renderOutbound(outbound)),
      );
    }

    const list = E(
      'div',
      { class: 'pdk_dashboard-page__outbound-list' },
      items.map((outbound) => renderRow(outbound)),
    );
    list.dataset.listKey = key;

    return list;
  }

  const selectionBar = renderSelectionStatus(section, onChooseOutbound);
  const subscriptionBar =
    subscriptionInfo.length > 0 || section.isSubscription
      ? renderSubscriptionInfo(subscriptionInfo, section)
      : null;

  return E('div', { class: 'card pdk_dashboard-page__outbound-section' }, [
    // Title with test latency
    E('div', { class: 'pdk_dashboard-page__outbound-section__title-section' }, [
      E(
        'div',
        {
          class: 'pdk_dashboard-page__outbound-section__title-section__title',
        },
        section.displayName,
      ),
      E('div', { class: 'pdk_dashboard-page__outbound-section__controls' }, [
        // A section split into feed blocks offers one refresh per block below.
        // Any other subscription section (one feed, country/prefix groups, or
        // several feeds of which only one gave nodes) gets a single button
        // here that refreshes every feed of the section.
        ...(canRefresh && !hasSubgroups
          ? [renderRefreshButton({ key: section.code })]
          : []),
        renderButton({
          text: viewMode === 'list' ? _('Tiles') : _('List'),
          onClick: () => onToggleViewMode(),
        }),
        renderButton({
          text: _('Sort by ping'),
          onClick: () => onToggleSortByPing(),
          classNames: sortByPing ? ['pdk_dashboard-page__control--on'] : [],
        }),
        latencyFetching
          ? renderSkeleton('width: 99px; height: 28px')
          : renderButton({
              text: _('Test latency'),
              onClick: () => onTestLatency(),
              classNames: ['dashboard-sections-grid-item-test-latency'],
            }),
      ]),
    ]),
    ...(selectionBar ? [selectionBar] : []),
    ...(section.vpnStatus ? [renderVpnStatusBar(section.vpnStatus)] : []),
    ...(subscriptionBar ? [subscriptionBar] : []),
    renderOutbounds(section.outbounds, section.code),
    ...(section.subgroups ?? []).map((subgroup) =>
      E('div', { class: 'pdk_dashboard-page__outbound-subgroup' }, [
        E('div', { class: 'pdk_dashboard-page__outbound-subgroup__header' }, [
          E(
            'div',
            { class: 'pdk_dashboard-page__outbound-subgroup__title' },
            subgroup.displayName,
          ),
          ...(canRefresh
            ? [
                renderRefreshButton({
                  feed: subgroup.code,
                  key: subgroup.code,
                }),
              ]
            : []),
        ]),
        renderOutbounds(subgroup.outbounds, `${section.code}:${subgroup.code}`),
      ]),
    ),
  ]);
}

export function renderSections(props: IRenderSectionsProps) {
  if (props.failed) {
    return props.notConfigured
      ? renderNotConfiguredState()
      : renderFailedState();
  }

  if (props.loading) {
    return renderLoadingState();
  }

  return renderDefaultState(props);
}
