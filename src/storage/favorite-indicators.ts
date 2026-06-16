import type { IndicatorDef } from '../types';

const FAVORITE_INDICATORS_KEY = 'favoriteIndicators';
const FAVORITE_INDICATORS_REFRESHED_AT_KEY = 'favoriteIndicatorsRefreshedAt';

export type FavoriteIndicatorsState = {
  indicators: IndicatorDef[];
  refreshedAt?: number;
};

export async function getFavoriteIndicators(): Promise<FavoriteIndicatorsState> {
  const bag = await chrome.storage.local.get([
    FAVORITE_INDICATORS_KEY,
    FAVORITE_INDICATORS_REFRESHED_AT_KEY,
  ]);
  return {
    indicators: Array.isArray(bag[FAVORITE_INDICATORS_KEY])
      ? bag[FAVORITE_INDICATORS_KEY] as IndicatorDef[]
      : [],
    refreshedAt: typeof bag[FAVORITE_INDICATORS_REFRESHED_AT_KEY] === 'number'
      ? bag[FAVORITE_INDICATORS_REFRESHED_AT_KEY]
      : undefined,
  };
}

export async function saveFavoriteIndicators(indicators: IndicatorDef[]): Promise<FavoriteIndicatorsState> {
  const refreshedAt = Date.now();
  await chrome.storage.local.set({
    [FAVORITE_INDICATORS_KEY]: indicators,
    [FAVORITE_INDICATORS_REFRESHED_AT_KEY]: refreshedAt,
  });
  return { indicators, refreshedAt };
}
