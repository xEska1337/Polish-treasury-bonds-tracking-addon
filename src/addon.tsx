import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { AddonContext, AddonEnableFunction } from '@wealthfolio/addon-sdk';
import './styles.css';
import cssSource from './styles.css?raw';
import { AddonApp } from './AddonApp';
import { registerAddonTranslations } from './lib/localization';

let addonCtx: AddonContext | undefined;
let styleElement: HTMLStyleElement | null = null;

function injectStyles(): void {
  if (styleElement?.isConnected) return;
  const doc = document;
  const existing = doc.getElementById('wbo-styles') as HTMLStyleElement | null;
  if (existing) {
    styleElement = existing;
    return;
  }
  const element = doc.createElement('style');
  element.id = 'wbo-styles';
  element.textContent = cssSource;
  doc.head.appendChild(element);
  styleElement = element;
}

const AddonRoute = () => (
  <QueryClientProvider client={addonCtx!.api.query.getClient() as QueryClient}>
    <AddonApp ctx={addonCtx!} />
  </QueryClientProvider>
);

const enable: AddonEnableFunction = (ctx) => {
  addonCtx = ctx;
  registerAddonTranslations();
  injectStyles();

  ctx.router.add({
    id: 'obligacje-polske',
    path: '/addons/obligacje-polske',
    component: AddonRoute,
  });

  ctx.api.logger.info('Polish Treasury Bonds addon loaded.');

  ctx.onDisable(() => {
    addonCtx = undefined;
    styleElement?.remove();
    styleElement = null;
  });
};

export default enable;
