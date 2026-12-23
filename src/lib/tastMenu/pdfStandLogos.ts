import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const LOGO_PATHS: Record<string, string> = {
  charcuteria: join(process.cwd(), 'src/lib/tastMenu/assets/stand-logos/charcuteria.png'),
  queseria: join(process.cwd(), 'src/lib/tastMenu/assets/stand-logos/queseria.png'),
  veggie: join(process.cwd(), 'src/lib/tastMenu/assets/stand-logos/veggie.png'),
  huevos: join(process.cwd(), 'src/lib/tastMenu/assets/stand-logos/huevos.png'),
  cocinados: join(process.cwd(), 'src/lib/tastMenu/assets/stand-logos/cocinados.png'),
  showcooking: join(process.cwd(), 'src/lib/tastMenu/assets/stand-logos/showcooking.png'),
  // El catàleg CB6 etiqueta la mateixa paradeta com SHOWCOOKING · ROBATA.
  robata: join(process.cwd(), 'src/lib/tastMenu/assets/stand-logos/showcooking.png'),
}

const cache = new Map<string, string | null>()

/** Retorna el logotip incrustable al PDF sense dependre d'una URL pública. */
export function menuTastingStandLogoDataUrl(icon: string): string | null {
  if (cache.has(icon)) return cache.get(icon) ?? null

  const filePath = LOGO_PATHS[icon]
  if (!filePath) {
    cache.set(icon, null)
    return null
  }

  try {
    const dataUrl = `data:image/png;base64,${readFileSync(filePath).toString('base64')}`
    cache.set(icon, dataUrl)
    return dataUrl
  } catch {
    cache.set(icon, null)
    return null
  }
}
