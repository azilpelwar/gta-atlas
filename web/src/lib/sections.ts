/** Area panel sections (FR-10) and which metrics each shows. Metrics not listed fall into "More". */
import type { IconName } from '@/components/ui';
import { t } from '@/lib/i18n';

export interface Section {
  id: string;
  title: string;
  icon: IconName;
  metrics: string[];
  breakdowns?: string[];
  note?: string;
}

export const SECTIONS: Section[] = [
  { id: 'safety', title: t('Safety', 'Sécurité'), icon: 'shield', metrics: ['crime_rate', 'crime_count_3yr', 'crime_count_year', 'crime_assault_rate', 'crime_bne_rate', 'crime_auto_theft_rate', 'crime_robbery_rate', 'crime_theft_over_rate', 'ksi_rate', 'ksi_count_5yr'] },
  { id: 'schools', title: t('Schools', 'Écoles'), icon: 'school', metrics: ['eqao_avg', 'childcare_count_1km', 'childcare_spaces_per_100'] },
  {
    id: 'getting_around', title: t('Getting around', 'Déplacements'), icon: 'transit',
    metrics: ['transit_dist_m', 'frequent_stops_500m', 'amenity_count', 'grocery_dist_m', 'grocery_count_1km', 'hospital_dist_m', 'health_count_2km', 'library_dist_m', 'community_dist_m', 'onramp_dist_m', 'internet_50_10_pct'],
  },
  {
    id: 'people', title: t('People', 'Population'), icon: 'people',
    metrics: ['population', 'pop_change_pct', 'density', 'median_age', 'families_pct', 'income_median', 'income_avg', 'low_income_pct', 'unemployment_rate'],
    breakdowns: ['age_bands', 'household_types', 'household_size', 'income_brackets', 'education', 'occupations', 'industries', 'immigration', 'languages_home', 'mother_tongue', 'visible_minority', 'ethnic_origins'],
    note: 'Census profile of the people who live here. Shown for information only; never part of any score.',
  },
  {
    id: 'homes', title: t('Homes', 'Logements'), icon: 'home',
    metrics: ['home_value_median', 'rent_median', 'rent_avg', 'shelter_30_pct', 'owner_pct', 'detached_pct', 'new_units_5y', 'major_permits_1km', 'dev_apps_1km'],
    breakdowns: ['dwelling_type', 'tenure', 'dwelling_age'],
  },
  {
    id: 'environment', title: t('Parks and environment', 'Parcs et environnement'), icon: 'tree',
    metrics: ['park_ha_per_1000', 'park_500m_share', 'canopy_pct', 'heat_delta_c', 'flood_share', 'noise_score', 'nef_share', 'highway_dist_m', 'rail_dist_m'],
  },
];

export const SECTION_OF = new Map(SECTIONS.flatMap((s) => s.metrics.map((m) => [m, s.id] as const)));
