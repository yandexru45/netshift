import { describe, expect, it } from 'vitest';
import {
  ALLOWED_WITH_LEGIZ_RU_BUNDLE,
  ALLOWED_WITH_RUSSIA_INSIDE,
  DOMAIN_LIST_OPTIONS,
  REGIONAL_OPTIONS,
} from '../../constants';
import { reconcileCommunityLists } from '../communityLists';

describe('community list constants', () => {
  it('registers all legiz_* lists in DOMAIN_LIST_OPTIONS and regional/allowed lists', () => {
    expect(DOMAIN_LIST_OPTIONS).toMatchObject({
      legiz_ru_bundle: 'Legiz RU Bundle',
      legiz_rknasnblock: 'Legiz RKN ASN Block',
      legiz_no_russia_hosts: 'Legiz No Russia Hosts',
      legiz_discord_voice: 'Legiz Discord Voice',
    });

    expect(REGIONAL_OPTIONS).toContain('legiz_ru_bundle');
    expect(ALLOWED_WITH_RUSSIA_INSIDE).toEqual(
      expect.arrayContaining([
        'legiz_rknasnblock',
        'legiz_no_russia_hosts',
        'legiz_discord_voice',
      ]),
    );
    expect(ALLOWED_WITH_LEGIZ_RU_BUNDLE).toContain('legiz_ru_bundle');
    expect(ALLOWED_WITH_LEGIZ_RU_BUNDLE).toContain('legiz_rknasnblock');
    expect(ALLOWED_WITH_LEGIZ_RU_BUNDLE).toContain('legiz_discord_voice');
    expect(ALLOWED_WITH_LEGIZ_RU_BUNDLE).not.toContain('legiz_no_russia_hosts');
    expect(ALLOWED_WITH_LEGIZ_RU_BUNDLE).not.toContain('russia_inside');
  });

  it('has a DOMAIN_LIST_OPTIONS label for every entry in REGIONAL_OPTIONS and ALLOWED_WITH_*', () => {
    for (const key of [
      ...REGIONAL_OPTIONS,
      ...ALLOWED_WITH_RUSSIA_INSIDE,
      ...ALLOWED_WITH_LEGIZ_RU_BUNDLE,
    ]) {
      expect(
        Object.prototype.hasOwnProperty.call(DOMAIN_LIST_OPTIONS, key),
      ).toBe(true);
    }
  });
});

describe('reconcileCommunityLists', () => {
  it('switches from legiz_ru_bundle to russia_inside (keeps newly added regional option)', () => {
    const res = reconcileCommunityLists(
      ['legiz_ru_bundle', 'russia_inside'],
      ['legiz_ru_bundle'],
    );

    expect(res).toEqual({
      values: ['russia_inside'],
      changed: true,
      keptRegion: 'russia_inside',
      removedRegions: ['legiz_ru_bundle'],
      restrictedBundle: null,
      removedServices: [],
    });
  });

  it('switches from legiz_ru_bundle to russia_outside and ukraine_inside', () => {
    const toOutside = reconcileCommunityLists(
      ['legiz_ru_bundle', 'russia_outside'],
      ['legiz_ru_bundle'],
    );
    expect(toOutside.values).toEqual(['russia_outside']);
    expect(toOutside.keptRegion).toBe('russia_outside');
    expect(toOutside.removedRegions).toEqual(['legiz_ru_bundle']);

    const toUkraine = reconcileCommunityLists(
      ['ukraine_inside', 'legiz_ru_bundle'],
      ['legiz_ru_bundle'],
    );
    expect(toUkraine.values).toEqual(['ukraine_inside']);
    expect(toUkraine.keptRegion).toBe('ukraine_inside');
    expect(toUkraine.removedRegions).toEqual(['legiz_ru_bundle']);
  });

  it('switches from russia_inside to legiz_ru_bundle and drops newly redundant legiz_no_russia_hosts', () => {
    const res = reconcileCommunityLists(
      [
        'russia_inside',
        'legiz_no_russia_hosts',
        'legiz_rknasnblock',
        'legiz_ru_bundle',
      ],
      ['russia_inside', 'legiz_no_russia_hosts', 'legiz_rknasnblock'],
    );

    expect(res).toEqual({
      values: ['legiz_rknasnblock', 'legiz_ru_bundle'],
      changed: true,
      keptRegion: 'legiz_ru_bundle',
      removedRegions: ['russia_inside'],
      restrictedBundle: 'legiz_ru_bundle',
      removedServices: ['legiz_no_russia_hosts'],
    });
  });

  it('blocks bundled domain lists with legiz_ru_bundle while keeping allowed extras', () => {
    const res = reconcileCommunityLists(
      [
        'legiz_ru_bundle',
        'legiz_no_russia_hosts',
        'youtube',
        'anime',
        'geoblock',
        'legiz_rknasnblock',
        'legiz_discord_voice',
        'discord',
        'google_ai',
        'google_play',
        'hodca',
      ],
      ['legiz_ru_bundle'],
    );

    expect(res.changed).toBe(true);
    expect(res.restrictedBundle).toBe('legiz_ru_bundle');
    expect(res.removedServices).toEqual([
      'legiz_no_russia_hosts',
      'youtube',
      'anime',
      'geoblock',
    ]);
    expect(res.values).toEqual([
      'legiz_ru_bundle',
      'legiz_rknasnblock',
      'legiz_discord_voice',
      'discord',
      'google_ai',
      'google_play',
      'hodca',
    ]);
  });

  it('allows legiz_no_russia_hosts, legiz_rknasnblock, and legiz_discord_voice alongside russia_inside', () => {
    const res = reconcileCommunityLists(
      [
        'russia_inside',
        'legiz_no_russia_hosts',
        'legiz_rknasnblock',
        'legiz_discord_voice',
      ],
      ['russia_inside'],
    );

    expect(res.changed).toBe(false);
    expect(res.removedServices).toEqual([]);
    expect(res.values).toEqual([
      'russia_inside',
      'legiz_no_russia_hosts',
      'legiz_rknasnblock',
      'legiz_discord_voice',
    ]);
  });

  it('handles empty or scalar inputs cleanly', () => {
    expect(reconcileCommunityLists('', []).values).toEqual([]);
    expect(reconcileCommunityLists(null, []).changed).toBe(false);
    expect(reconcileCommunityLists('legiz_ru_bundle', []).values).toEqual([
      'legiz_ru_bundle',
    ]);
  });
});
