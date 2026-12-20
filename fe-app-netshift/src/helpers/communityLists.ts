import {
  ALLOWED_WITH_LEGIZ_RU_BUNDLE,
  ALLOWED_WITH_RUSSIA_INSIDE,
  REGIONAL_OPTIONS,
} from '../constants';

export type RestrictedRegionalBundle = 'russia_inside' | 'legiz_ru_bundle';

export interface CommunityListReconciliation {
  values: string[];
  changed: boolean;
  keptRegion: string | null;
  removedRegions: string[];
  restrictedBundle: RestrictedRegionalBundle | null;
  removedServices: string[];
}

function normalizeList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean);
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();

    return trimmed ? [trimmed] : [];
  }

  return [];
}

export function reconcileCommunityLists(
  rawValues: unknown,
  previousValues: unknown = [],
): CommunityListReconciliation {
  const values = normalizeList(rawValues);
  const prevValues = normalizeList(previousValues);
  let newValues = [...values];
  let keptRegion: string | null = null;
  let removedRegions: string[] = [];
  let restrictedBundle: RestrictedRegionalBundle | null = null;
  let removedServices: string[] = [];

  const selectedRegionalOptions = newValues.filter((v) =>
    REGIONAL_OPTIONS.includes(v),
  );

  if (selectedRegionalOptions.length > 1) {
    const addedRegional = selectedRegionalOptions.filter(
      (opt) => !prevValues.includes(opt),
    );
    keptRegion =
      addedRegional.length > 0
        ? addedRegional[addedRegional.length - 1]
        : selectedRegionalOptions[selectedRegionalOptions.length - 1];
    removedRegions = selectedRegionalOptions.filter(
      (opt) => opt !== keptRegion,
    );
    newValues = newValues.filter(
      (v) => v === keptRegion || !REGIONAL_OPTIONS.includes(v),
    );
  }

  if (newValues.includes('russia_inside')) {
    removedServices = newValues.filter(
      (v) => !ALLOWED_WITH_RUSSIA_INSIDE.includes(v),
    );
    if (removedServices.length > 0) {
      restrictedBundle = 'russia_inside';
      newValues = newValues.filter((v) =>
        ALLOWED_WITH_RUSSIA_INSIDE.includes(v),
      );
    }
  } else if (newValues.includes('legiz_ru_bundle')) {
    removedServices = newValues.filter(
      (v) => !ALLOWED_WITH_LEGIZ_RU_BUNDLE.includes(v),
    );
    if (removedServices.length > 0) {
      restrictedBundle = 'legiz_ru_bundle';
      newValues = newValues.filter((v) =>
        ALLOWED_WITH_LEGIZ_RU_BUNDLE.includes(v),
      );
    }
  }

  const changed = removedRegions.length > 0 || removedServices.length > 0;

  return {
    values: newValues,
    changed,
    keptRegion,
    removedRegions,
    restrictedBundle,
    removedServices,
  };
}
