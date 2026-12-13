import { getConfigSections } from './getConfigSections';

export async function getClashApiSecret(): Promise<string> {
  const sections = await getConfigSections();

  const settings = sections.find((section) => section['.type'] === 'settings');

  if (
    settings?.enable_yacd === '1' &&
    settings?.enable_yacd_wan_access === '1' &&
    settings?.yacd_secret_key
  ) {
    return settings.yacd_secret_key;
  }

  return '';
}
