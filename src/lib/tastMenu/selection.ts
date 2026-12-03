import type {
  MenuTastingCatalogSnapshot,
  MenuTastingSelection,
} from '@/lib/tastMenu/types'

const cleanIndexes = (value: unknown, length: number) => {
  if (!Array.isArray(value)) return []
  return Array.from(new Set(
    value
      .map(Number)
      .filter((index) => Number.isInteger(index) && index >= 0 && index < length),
  ))
}

export function sanitizeMenuTastingSelection(
  value: unknown,
  catalog: MenuTastingCatalogSnapshot,
  options: { allowWelcome?: boolean } = {},
): { selection: MenuTastingSelection; complete: boolean } {
  if (!value || typeof value !== 'object') throw new Error('La selecció no és vàlida.')
  const raw = value as Record<string, unknown>
  const aperitivos = cleanIndexes(raw.aperitivos, catalog.aperitivos.length)
  const isFlexible = catalog.menuCode === 'CB2' || catalog.menuCode === 'CB4'
  const option = isFlexible
    ? catalog.options.find((item) => item.aperitivos === (aperitivos.length <= 11 ? 11 : 14))
      ?? catalog.options[0]
    : catalog.options[0]
  if (!option) throw new Error('El catàleg no té cap regla de selecció.')

  const maxAperitivos = isFlexible
    ? Math.max(...catalog.options.map((item) => item.aperitivos))
    : option.aperitivos
  if (aperitivos.length > maxAperitivos) {
    throw new Error(`Aquest menú permet seleccionar un màxim de ${maxAperitivos} aperitius.`)
  }

  const allStandIndexes = catalog.stands.map((_, index) => index)
  const stands = catalog.fixedStands
    ? allStandIndexes
    : cleanIndexes(raw.stands, catalog.stands.length)
  if (stands.length > option.stands) {
    throw new Error(`Aquesta opció permet seleccionar ${option.stands} paradetes.`)
  }

  const rawDishes = raw.dishes && typeof raw.dishes === 'object'
    ? raw.dishes as Record<string, unknown>
    : {}
  const dishes: Record<string, string> = {}
  stands.forEach((standIndex) => {
    const dish = String(rawDishes[String(standIndex)] || '').trim()
    if (dish && catalog.stands[standIndex]?.dishes.includes(dish)) {
      dishes[String(standIndex)] = dish
    }
  })

  const observations = String(raw.observations || '').trim().slice(0, 5000)
  const rawUpgrades = raw.upgrades && typeof raw.upgrades === 'object'
    ? raw.upgrades as Record<string, unknown>
    : {}
  const hasSelectedIcon = (icon: string) => stands.some(
    (standIndex) => catalog.stands[standIndex]?.icon === icon,
  )
  const upgrades = {
    charcuteria: hasSelectedIcon('charcuteria') && rawUpgrades.charcuteria === true,
    queseria: hasSelectedIcon('queseria') && rawUpgrades.queseria === true,
  }
  const welcome = options.allowWelcome === true && raw.welcome === true
  const requiredDishesComplete = stands.every((standIndex) => {
    const availableDishes = catalog.stands[standIndex]?.dishes ?? []
    return availableDishes.length === 0 || availableDishes.includes(dishes[String(standIndex)] || '')
  })
  const complete = aperitivos.length === option.aperitivos
    && stands.length === option.stands
    && requiredDishesComplete

  return {
    selection: {
      optionId: option.id,
      aperitivos,
      stands,
      dishes,
      upgrades,
      welcome,
      observations,
    },
    complete,
  }
}
