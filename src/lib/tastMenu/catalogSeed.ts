import seedCatalogs from '@/data/tast-menu/seed-catalogs.json'
import type { MenuTastingCatalogContent } from '@/lib/tastMenu/types'

export const TASTING_CATALOG_SEED_DATE = '2026-12-03'

export const TASTING_CATALOG_SEED = seedCatalogs as Record<
  string,
  MenuTastingCatalogContent
>

export const tastingCatalogSeedSummaries = () =>
  Object.entries(TASTING_CATALOG_SEED).map(([menuCode, catalog]) => ({
    menuCode,
    label: catalog.label,
    aperitivos: catalog.aperitivos.length,
    stands: catalog.stands.length,
    options: catalog.options,
    verified: catalog.verified,
    source: catalog.source,
  }))

