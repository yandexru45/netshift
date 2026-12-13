// language=CSS
export const styles = `
#cbi-netshift-webui > h3 {
    display: none;
}

.ns-webui-page {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: var(--ns-gap);
}

.ns-webui-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--ns-gap);
}

.ns-webui-toolbar__info {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
}

.ns-webui-toolbar__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
}

.ns-webui-badge {
    display: inline-block;
    padding: 2px 8px;
    border: 1px solid var(--ns-card-border);
    border-radius: var(--ns-card-radius);
    font-weight: 600;
    color: var(--text-color-high, inherit);
}

.ns-webui-endpoint {
    font-family: monospace;
    font-size: 0.9em;
    opacity: 0.75;
}

.ns-webui-notice {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
}

.ns-webui-notice p {
    margin: 0;
}

.ns-webui-frame {
    width: 100%;
    min-height: 520px;
    border: var(--ns-card-border-width) solid var(--ns-card-border);
    border-radius: var(--ns-card-radius);
    background: transparent;
    display: block;
    box-sizing: border-box;
}

.ns-webui-content {
    width: 100%;
}

.ns-webui-page.ns-webui-fullscreen {
    position: fixed;
    inset: 0;
    z-index: 10000;
    background: var(--background-color-high, #fff);
    padding: var(--ns-gap);
    box-sizing: border-box;
}

.ns-webui-page.ns-webui-fullscreen .ns-webui-content {
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    min-height: 0;
}

.ns-webui-page.ns-webui-fullscreen .ns-webui-frame {
    flex: 1 1 auto;
    height: 100% !important;
    min-height: 0;
}
`;
