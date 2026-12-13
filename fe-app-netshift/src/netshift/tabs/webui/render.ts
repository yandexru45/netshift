import {
  buildClashEmbedUrl,
  isClashEmbedMixedContent,
  normalizeClashHost,
  onFirstVisible,
} from '../../../helpers';
import { renderButton } from '../../../partials';
import { NetShiftShellMethods } from '../../methods';

const UI_STATUS_POLL_ATTEMPTS = 3;
const UI_STATUS_POLL_INTERVAL_MS = 2500;

function presetLabel(preset: string): string {
  switch (preset) {
    case 'metacubexd':
      return 'MetaCubeXD';
    case 'miboard':
      return 'MIBoard';
    case 'custom':
      return _('Custom UI');
    case 'yacd':
    default:
      return 'YACD-meta';
  }
}

function readWebUIConfig(): { preset: string; embedUrl: string } {
  let preset = 'yacd';
  let secret = '';

  try {
    preset = String(uci.get('netshift', 'settings', 'yacd_ui') || 'yacd');
    const enableYacd = uci.get('netshift', 'settings', 'enable_yacd') === '1';
    const wanAccess =
      uci.get('netshift', 'settings', 'enable_yacd_wan_access') === '1';
    const rawSecret = String(
      uci.get('netshift', 'settings', 'yacd_secret_key') || '',
    );
    if (enableYacd && wanAccess && rawSecret) {
      secret = rawSecret;
    }
  } catch {
    // fallback to defaults if UCI is not loaded
  }

  const darkTheme =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false;

  return {
    preset,
    embedUrl: buildClashEmbedUrl({ preset, secret, darkTheme }),
  };
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export function render(): HTMLElement {
  let { preset, embedUrl } = readWebUIConfig();
  const canManage =
    typeof L !== 'undefined' && typeof L.hasViewPermission === 'function'
      ? L.hasViewPermission()
      : true;

  const root = E('div', { class: 'ns-webui-page' });
  const contentHost = E('div', { class: 'ns-webui-content' });
  let iframe: HTMLIFrameElement | null = null;
  let isFullscreen = false;
  let isUpgrading = false;
  let prevBodyOverflow: string | null = null;
  let reloadFrameId: number | null = null;
  let mountGeneration = 0;
  let cleanupFrameListeners: (() => void) | null = null;

  function cancelPendingReload() {
    if (reloadFrameId !== null) {
      if (typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(reloadFrameId);
      } else {
        clearTimeout(reloadFrameId);
      }
      reloadFrameId = null;
    }
  }

  function reloadIframe() {
    if (!iframe) return;
    syncWebUIConfig();
    cancelPendingReload();
    iframe.src = 'about:blank';
    const schedule =
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame
        : (cb: () => void) => window.setTimeout(cb, 0);
    reloadFrameId = schedule(() => {
      reloadFrameId = null;
      if (iframe && root.isConnected) {
        iframe.src = embedUrl;
      }
    });
  }

  const reloadBtn = E(
    'button',
    {
      type: 'button',
      class: 'btn cbi-button',
      click: () => reloadIframe(),
    },
    _('Reload'),
  );

  const fullscreenBtn = E(
    'button',
    {
      type: 'button',
      class: 'btn cbi-button',
      click: () => setFullscreen(!isFullscreen),
    },
    _('Fullscreen'),
  );
  fullscreenBtn.setAttribute('aria-pressed', 'false');

  function setFullscreen(next: boolean) {
    if (next === isFullscreen) return;
    isFullscreen = next;
    root.classList.toggle('ns-webui-fullscreen', next);
    fullscreenBtn.setAttribute('aria-pressed', next ? 'true' : 'false');
    fullscreenBtn.textContent = next ? _('Exit fullscreen') : _('Fullscreen');
    if (next) {
      prevBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = prevBodyOverflow ?? '';
      prevBodyOverflow = null;
      fitFrame();
    }
  }

  function fitFrame() {
    if (!iframe || isFullscreen || !root.isConnected) return;
    const rect = iframe.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;
    const height = Math.max(
      520,
      Math.floor(window.innerHeight - rect.top - 20),
    );
    iframe.style.height = `${height}px`;
  }

  const upgradeBtnContainer = E('span', {});
  let noticeUpgradeBtnContainer: HTMLElement | null = null;

  async function triggerUpgrade() {
    if (isUpgrading) return;
    isUpgrading = true;
    renderUpgradeButtons();
    try {
      const res = await NetShiftShellMethods.upgradeClashUI();
      if (res.success && res.data?.success !== false) {
        ui.addNotification(
          _('Web UI'),
          E('p', {}, _('Web UI updated successfully')),
          'info',
        );
        if (iframe) {
          reloadIframe();
        } else {
          void mount();
        }
      } else {
        const msg =
          (!res.success && res.error) ||
          (res.success && res.data?.error) ||
          _('Failed to update Web UI');
        ui.addNotification(_('Web UI'), E('p', {}, msg), 'error');
      }
    } finally {
      isUpgrading = false;
      renderUpgradeButtons();
    }
  }

  function makeUpgradeButton(extraClasses: string[] = []): HTMLElement {
    return renderButton({
      text: _('Update UI'),
      loading: isUpgrading,
      disabled: isUpgrading,
      classNames: extraClasses,
      onClick: () => {
        void triggerUpgrade();
      },
    });
  }

  function renderUpgradeButtons() {
    if (!canManage) return;
    upgradeBtnContainer.replaceChildren(makeUpgradeButton());
    if (noticeUpgradeBtnContainer) {
      noticeUpgradeBtnContainer.replaceChildren(makeUpgradeButton());
    }
  }

  renderUpgradeButtons();

  const openTabLink = E(
    'a',
    {
      class: 'btn cbi-button',
      href: embedUrl,
      target: '_blank',
      rel: 'noopener noreferrer',
    },
    _('Open in new tab'),
  );

  const badgeNode = E('span', { class: 'ns-webui-badge' }, presetLabel(preset));

  const toolbar = E('div', { class: 'ns-webui-toolbar' }, [
    E('div', { class: 'ns-webui-toolbar__info' }, [
      badgeNode,
      E(
        'span',
        { class: 'ns-webui-endpoint' },
        `${normalizeClashHost(window.location.hostname).hostForUrl}:9090`,
      ),
    ]),
    E('div', { class: 'ns-webui-toolbar__actions' }, [
      reloadBtn,
      fullscreenBtn,
      upgradeBtnContainer,
      openTabLink,
    ]),
  ]);

  function syncWebUIConfig() {
    const next = readWebUIConfig();
    preset = next.preset;
    embedUrl = next.embedUrl;
    badgeNode.textContent = presetLabel(preset);
    openTabLink.setAttribute('href', embedUrl);
  }

  function showNoticeCard(message: string, ...actionNodes: HTMLElement[]) {
    cleanupFrameListeners?.();
    cleanupFrameListeners = null;
    iframe = null;
    reloadBtn.setAttribute('disabled', 'disabled');
    contentHost.replaceChildren(
      E('div', { class: 'card ns-webui-notice' }, [
        E('p', {}, message),
        ...(actionNodes.length > 0
          ? [
              E(
                'div',
                { style: 'display: flex; flex-wrap: wrap; gap: 8px;' },
                actionNodes,
              ),
            ]
          : []),
      ]),
    );
  }

  function mountIframe() {
    cleanupFrameListeners?.();
    noticeUpgradeBtnContainer = null;
    iframe = E('iframe', {
      class: 'ns-webui-frame',
      title: 'Clash Web UI',
      loading: 'lazy',
      src: embedUrl,
    });
    reloadBtn.removeAttribute('disabled');
    contentHost.replaceChildren(iframe);

    const onResize = () => {
      if (!root.isConnected) {
        cleanupFrameListeners?.();
        return;
      }
      fitFrame();
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (!root.isConnected) {
        cleanupFrameListeners?.();
        return;
      }
      if (ev.key === 'Escape' && isFullscreen) {
        setFullscreen(false);
      }
    };

    window.addEventListener('resize', onResize);
    document.addEventListener('keydown', onKeyDown);

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => onResize())
        : null;
    resizeObserver?.observe(root);

    const intersectionObserver =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver((entries) => {
            if (
              entries.some(
                (e) =>
                  e.intersectionRect.width > 0 && e.intersectionRect.height > 0,
              )
            ) {
              fitFrame();
            }
          })
        : null;
    intersectionObserver?.observe(root);

    cleanupFrameListeners = () => {
      cancelPendingReload();
      if (isFullscreen) {
        document.body.style.overflow = prevBodyOverflow ?? '';
        prevBodyOverflow = null;
        isFullscreen = false;
      }
      window.removeEventListener('resize', onResize);
      document.removeEventListener('keydown', onKeyDown);
      resizeObserver?.disconnect();
      intersectionObserver?.disconnect();
    };

    fitFrame();
  }

  function isStaleMount(gen: number): boolean {
    return gen !== mountGeneration || !root.isConnected;
  }

  async function mount() {
    const gen = ++mountGeneration;
    noticeUpgradeBtnContainer = null;
    syncWebUIConfig();

    if (isClashEmbedMixedContent()) {
      showNoticeCard(
        _(
          'LuCI is open over HTTPS, so your browser blocks embedding the HTTP Web UI (:9090). Open it in a new tab instead.',
        ),
        E(
          'a',
          {
            class: 'btn cbi-button cbi-button-action',
            href: embedUrl,
            target: '_blank',
            rel: 'noopener noreferrer',
          },
          _('Open in new tab'),
        ),
      );
      return;
    }

    contentHost.replaceChildren(
      E('div', { class: 'card ns-muted' }, _('Checking service status...')),
    );

    const status = await NetShiftShellMethods.getSingBoxStatus();
    if (isStaleMount(gen)) return;

    if (!status.success || status.data.running !== 1) {
      showNoticeCard(
        _('sing-box is not running. Start the service to open the Web UI.'),
        E(
          'button',
          {
            type: 'button',
            class: 'btn cbi-button cbi-button-action',
            click: () => {
              void mount();
            },
          },
          _('Retry'),
        ),
      );
      return;
    }

    let uiStatus = await NetShiftShellMethods.getClashUIStatus();
    if (isStaleMount(gen)) return;

    if (uiStatus.success && uiStatus.data.enabled === 0) {
      showNoticeCard(
        _(
          'Clash Web UI is disabled in Settings. Enable it and save & apply to open the Web UI.',
        ),
      );
      return;
    }

    if (uiStatus.success && !uiStatus.data.ready) {
      contentHost.replaceChildren(
        E('div', { class: 'card ns-muted' }, _('Downloading Web UI files...')),
      );

      for (let attempt = 0; attempt < UI_STATUS_POLL_ATTEMPTS; attempt++) {
        await waitMs(UI_STATUS_POLL_INTERVAL_MS);
        if (isStaleMount(gen)) return;

        uiStatus = await NetShiftShellMethods.getClashUIStatus();
        if (isStaleMount(gen)) return;

        if (!uiStatus.success || uiStatus.data.ready) {
          break;
        }
      }

      if (uiStatus.success && !uiStatus.data.ready) {
        const retryBtn = E(
          'button',
          {
            type: 'button',
            class: 'btn cbi-button cbi-button-action',
            click: () => {
              void mount();
            },
          },
          _('Retry'),
        );
        const actions: HTMLElement[] = [retryBtn];
        if (canManage) {
          noticeUpgradeBtnContainer = E('span', {});
          noticeUpgradeBtnContainer.replaceChildren(makeUpgradeButton());
          actions.push(noticeUpgradeBtnContainer);
        }
        showNoticeCard(
          _(
            'Web UI files have not been downloaded yet. Check internet/proxy settings or Diagnostics logs, then retry or update the UI.',
          ),
          ...actions,
        );
        return;
      }
    }

    mountIframe();
  }

  root.append(toolbar, contentHost);
  onFirstVisible(root, () => {
    void mount();
  });

  return root;
}
