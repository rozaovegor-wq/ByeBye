/** Город вылета и фильтры поиска. Сохраняются на устройстве и отправляются на сервер для уведомлений о новых турах. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { storage } from '@/storage';
import type { MealPlan } from '@/api/types';

export interface Filters {
  q: string;
  when: 'today_tomorrow' | 'week' | 'two_weeks' | 'any';
  travelers: number;
  maxPrice: number | null;
  meals: MealPlan[];
  stars: number[];
  minRating: boolean;
  sort: 'departure' | 'ending_soon' | 'price';
}

export const defaultFilters: Filters = {
  q: '',
  when: 'any',
  travelers: 1,
  maxPrice: null,
  meals: [],
  stars: [],
  minRating: false,
  sort: 'departure',
};

export function filtersActive(f: Filters) {
  return (
    f.q !== '' || f.when !== 'any' || f.travelers > 1 || f.maxPrice !== null || f.meals.length > 0 || f.stars.length > 0 || f.minRating
  );
}

export function filtersToQuery(f: Filters, cityId: string | null) {
  const p = new URLSearchParams();
  if (cityId) p.set('fromCityId', cityId);
  if (f.q.trim()) p.set('q', f.q.trim());
  if (f.when !== 'any') p.set('when', f.when);
  if (f.travelers > 1) p.set('travelers', String(f.travelers));
  if (f.maxPrice) p.set('maxPrice', String(f.maxPrice));
  if (f.meals.length) p.set('meals', f.meals.join(','));
  if (f.stars.length) p.set('stars', f.stars.join(','));
  if (f.minRating) p.set('minRating', '4.5');
  if (f.sort !== 'departure') p.set('sort', f.sort);
  return p.toString();
}

interface Search {
  cityId: string | null;
  setCityId: (id: string) => void;
  filters: Filters;
  setFilters: (f: Filters) => void;
}

const Ctx = createContext<Search | null>(null);

export function SearchProvider({ children }: { children: ReactNode }) {
  const [cityId, setCityIdState] = useState<string | null>(null);
  const [filters, setFiltersState] = useState<Filters>(defaultFilters);

  useEffect(() => {
    storage.get('cityId').then((v) => v && setCityIdState(v));
    storage.get('filters').then((v) => {
      if (v) {
        try {
          setFiltersState({ ...defaultFilters, ...JSON.parse(v) });
        } catch {
          /* старый формат — игнорируем */
        }
      }
    });
  }, []);

  const setCityId = useCallback((id: string) => {
    setCityIdState(id);
    storage.set('cityId', id);
  }, []);

  const setFilters = useCallback((f: Filters) => {
    setFiltersState(f);
    storage.set('filters', JSON.stringify(f));
  }, []);

  const value = useMemo(() => ({ cityId, setCityId, filters, setFilters }), [cityId, setCityId, filters, setFilters]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSearch() {
  const v = useContext(Ctx);
  if (!v) throw new Error('SearchProvider missing');
  return v;
}
