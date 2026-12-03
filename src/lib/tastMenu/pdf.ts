import { jsPDF } from 'jspdf'
import type { MenuTastingForm, MenuTastingStand } from '@/lib/tastMenu/types'

const PT = 72
const inch = (value: number) => value * PT

const C = {
  ink: '#313930',
  teal: '#5D8178',
  light: '#EDF0E8',
  sand: '#E9E1D1',
  muted: '#727B73',
  rule: '#C9CCC5',
  copper: '#A97752',
  white: '#FFFFFF',
}

const safeFilenamePart = (value: string) => value
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-zA-Z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '')
  .slice(0, 60)

const formatPdfDate = (raw: string) => {
  const parsed = new Date(`${raw}T12:00:00`)
  if (Number.isNaN(parsed.getTime())) return raw
  return new Intl.DateTimeFormat('es-ES', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(parsed)
}

const observationPages = (value: string) => {
  const paragraphs = value.replace(/\r\n?/g, '\n').trim().split('\n')
  const lines: string[] = []
  paragraphs.forEach((paragraph) => {
    let remaining = paragraph.replace(/[\t ]+/g, ' ').trim()
    if (!remaining) {
      lines.push('')
      return
    }
    while (remaining.length > 75) {
      let position = remaining.lastIndexOf(' ', 75)
      if (position < 33) position = 75
      lines.push(remaining.slice(0, position).trim())
      remaining = remaining.slice(position).trimStart()
    }
    if (remaining) lines.push(remaining)
  })
  const pages: string[][] = []
  for (let index = 0; index < lines.length; index += 33) pages.push(lines.slice(index, index + 33))
  return pages
}

const iconLetter = (stand: MenuTastingStand) => {
  const letters: Record<string, string> = {
    charcuteria: 'C', queseria: 'Q', veggie: 'V', huevos: 'H',
    cocinados: 'P', showcooking: 'S', crudos: 'C', robata: 'R',
  }
  return letters[stand.icon] || stand.title.charAt(0).toUpperCase()
}

export function generateMenuTastingPdf(form: MenuTastingForm) {
  const catalog = form.catalogSnapshot
  const selection = form.selection
  if (!catalog || !selection) throw new Error('El formulari no conté una selecció vàlida.')

  const pdf = new jsPDF({ unit: 'pt', format: 'a4', compress: true })
  pdf.setProperties({
    title: `El aperitivo · ${form.eventName}`,
    subject: 'Selección de menús de boda',
    author: 'Cal Blay',
  })
  const width = pdf.internal.pageSize.getWidth()

  const rect = (x: number, y: number, w: number, h: number, color: string) => {
    pdf.setFillColor(color)
    pdf.rect(inch(x), inch(y), inch(w), inch(h), 'F')
  }
  const rule = (x: number, y: number, w: number, color = C.rule) => {
    pdf.setDrawColor(color)
    pdf.setLineWidth(0.8)
    pdf.line(inch(x), inch(y), inch(x + w), inch(y))
  }
  const text = (
    value: string,
    x: number,
    y: number,
    w: number,
    options: {
      size?: number
      color?: string
      bold?: boolean
      italic?: boolean
      serif?: boolean
      align?: 'left' | 'center' | 'right'
      charSpace?: number
      maxLines?: number
    } = {},
  ) => {
    pdf.setFont(options.serif ? 'times' : 'helvetica', options.bold ? 'bold' : options.italic ? 'italic' : 'normal')
    pdf.setFontSize(options.size ?? 9)
    pdf.setTextColor(options.color ?? C.ink)
    pdf.setCharSpace(options.charSpace ?? 0)
    const maxWidth = inch(w)
    const lines = pdf.splitTextToSize(String(value), maxWidth) as string[]
    const visible = options.maxLines ? lines.slice(0, options.maxLines) : lines
    const anchorX = options.align === 'center'
      ? inch(x) + maxWidth / 2
      : options.align === 'right'
        ? inch(x) + maxWidth
        : inch(x)
    pdf.text(visible, anchorX, inch(y), {
      align: options.align ?? 'left', lineHeightFactor: 1.12, maxWidth,
    })
    pdf.setCharSpace(0)
  }

  const names = form.eventName || 'NOMBRES DE LOS NOVIOS'
  const dateAndVenue = [formatPdfDate(form.tastingDate), form.location || 'Espacio pendiente']
    .filter(Boolean).join('   ·   ')

  const drawEditorialHeader = () => {
    rect(0.55, 0.50, 0.027, 0.91, C.teal)
    text(`DOSSIER GASTRONÓMICO / BODA${form.menuCode ? `  ·  ${form.menuCode}` : ''}`, 0.74, 0.67, 5.2, {
      size: 7.1, bold: true, color: C.muted, charSpace: 1,
    })
    text(names, 0.74, 1.12, 5.05, { serif: true, size: 22.4, bold: true, maxLines: 1 })
    text(dateAndVenue, 0.74, 1.57, 6.35, { size: 8.75, color: C.muted, maxLines: 1 })
    rule(0.75, 1.77, 7, '#9EA39B')
  }

  pdf.setFillColor(C.white)
  pdf.rect(0, 0, width, pdf.internal.pageSize.getHeight(), 'F')
  drawEditorialHeader()
  rect(5.32, 0.40, 2.48, 1.29, C.light)
  text('El aperitivo', 5.58, 1.08, 2.03, { serif: true, size: 20.9, bold: true, align: 'center' })

  // El generador original reserva aquí la fotografia editorial. El PDF manté
  // la mateixa caixa i proporció quan no hi ha una imatge incrustada.
  rect(0.65, 2.10, 3.65, 1.18, C.light)
  text('CAL BLAY', 0.65, 2.69, 3.65, { serif: true, size: 17, color: C.teal, align: 'center', charSpace: 1.2 })

  const withWelcome = selection.welcome === true
  const shift = withWelcome ? 0 : -0.70
  if (withWelcome) {
    rect(0.65, 3.40, 3.65, 0.58, C.sand)
    text('COPA DE BIENVENIDA', 0.79, 3.63, 3.4, { size: 7.6, bold: true, color: C.copper })
    text('Limonada natural, agua mineral y cervezas', 0.79, 3.86, 3.4, { size: 8.5 })
  }

  text('SNACKS SALADOS', 0.65, 4.26 + shift, 2.1, { size: 7.7, bold: true, color: C.teal })
  rule(0.65, 4.31 + shift, 3.65)
  text('Delicias de fuet · Chips trufadas', 0.65, 4.52 + shift, 3.65, { size: 8.8 })
  text('Palomitas con especias tandoori', 0.65, 4.73 + shift, 3.65, { size: 8.8 })
  text('APERITIVOS', 0.65, 5.04 + shift, 2, { size: 8.1, bold: true, color: C.teal })
  rule(0.65, 5.11 + shift, 3.65)

  const selectedAperitivos = selection.aperitivos
    .map((index) => catalog.aperitivos[index])
    .filter(Boolean)
  let nextY = 5.31 + shift
  const limitY = 9.47
  if (selectedAperitivos.length <= 10) {
    const naturalHeight = selectedAperitivos.reduce(
      (sum, lines) => sum + 0.205 + (lines[1] ? 0.192 : 0) + 0.09, 0,
    )
    const scale = Math.min(1, (limitY - nextY) / Math.max(naturalHeight, 0.1))
    selectedAperitivos.forEach((lines) => {
      text(lines[0] || '', 0.65, nextY, 3.65, {
        size: selectedAperitivos.length >= 9 ? 8.25 : 8.85, bold: true, maxLines: 1,
      })
      nextY += 0.205 * scale
      if (lines[1]) {
        text(lines.slice(1).join(' '), 0.65, nextY + 0.07, 3.65, {
          size: selectedAperitivos.length >= 9 ? 7.65 : 8.03, color: C.muted, maxLines: 1,
        })
        nextY += 0.192 * scale
      }
      nextY += 0.09 * scale
    })
  } else {
    const per = Math.min(0.284, (limitY - nextY) / Math.max(selectedAperitivos.length, 1))
    selectedAperitivos.forEach((lines) => {
      text(lines.filter(Boolean).join(' · '), 0.65, nextY, 3.65, {
        size: selectedAperitivos.length >= 15 ? 7.15 : 7.55, maxLines: 1,
      })
      nextY += per
    })
  }

  const finishY = Math.min(9.65, Math.max(5.88, nextY + 0.17))
  text('PARA ACABAR EL APERITIVO', 0.65, finishY, 3.65, { size: 7.6, bold: true, color: C.teal })
  rule(0.65, finishY + 0.08, 3.65)
  text('Mini cócteles digestivos: piña colada, San Francisco', 0.65, finishY + 0.31, 3.65, { size: 8 })
  text('y cava con melocotón sanguino', 0.65, finishY + 0.49, 3.65, { size: 8 })
  const beveragesY = finishY + 0.79
  text('BARRA DE BEBIDAS', 0.65, beveragesY, 3.65, { size: 7.6, bold: true, color: C.teal })
  rule(0.65, beveragesY + 0.08, 3.65)
  text('Refrescos · Agua mineral · Vinos y cava', 0.65, beveragesY + 0.31, 3.65, { size: 8.1, color: C.muted })
  text('Vermut · Cervezas · Cócteles', 0.65, beveragesY + 0.48, 3.65, { size: 8.1, color: C.muted })

  rect(4.49, 2.09, 3.17, 0.37, C.light)
  text('ESTACIONES GASTRONÓMICAS', 4.63, 2.34, 2.9, { size: 8, bold: true, color: C.teal, charSpace: 0.55 })
  const selectedStands = selection.stands
    .map((index) => ({ index, stand: catalog.stands[index] }))
    .filter((item): item is { index: number; stand: MenuTastingStand } => Boolean(item.stand))
  const fullMenu = selectedStands.length >= 6
  const plans = selectedStands.map(({ index, stand }) => {
    const lines: Array<{ text: string; kind: 'main' | 'desc' | 'note' | 'dish' | 'upgrade' }> = []
    const dish = selection.dishes[String(index)]
    if (dish) {
      lines.push({ text: dish, kind: 'dish' })
    } else {
      stand.lines.forEach(([name, description]) => {
        if (name) lines.push({ text: name, kind: 'main' })
        if (description) lines.push({ text: description, kind: 'desc' })
      })
      if (stand.note) lines.push({ text: stand.note, kind: 'note' })
      if (stand.icon === 'queseria' && selection.upgrades.queseria) {
        lines.push({ text: 'MEJORA: Quesos Xerigots · +2,50 € / persona', kind: 'upgrade' })
      }
      if (stand.icon === 'charcuteria' && selection.upgrades.charcuteria) {
        lines.push({ text: 'MEJORA: Jamón ibérico de bellota · +250 €', kind: 'upgrade' })
      }
    }
    return { stand, lines }
  })
  let stationY = 2.77
  const available = 10.96 - stationY
  const estimated = plans.reduce((sum, plan) => sum + 0.74 + plan.lines.length * 0.23, 0)
  const stationScale = Math.min(1, available / Math.max(estimated, 0.1))
  plans.forEach(({ stand, lines }) => {
    const circleY = stationY + 0.09 * stationScale
    pdf.setDrawColor(stand.color || C.teal)
    pdf.setLineWidth(0.85)
    pdf.circle(inch(4.49 + 3.17 / 2), inch(circleY), inch(0.12 * stationScale), 'S')
    text(iconLetter(stand), 5.80, circleY + 0.035, 0.34, {
      size: 7.5 * stationScale, bold: true, color: stand.color || C.teal, align: 'center',
    })
    stationY += 0.26 * stationScale
    text(stand.title, 4.56, stationY, 3.03, {
      serif: true, size: (fullMenu ? 12.6 : 14.3) * stationScale,
      color: stand.color || C.teal, align: 'center', maxLines: 1,
    })
    stationY += 0.31 * stationScale
    lines.forEach((line) => {
      const note = line.kind === 'note' || line.kind === 'upgrade'
      text(line.text, 4.60, stationY, 2.95, {
        size: (line.kind === 'main' ? 8.5 : line.kind === 'dish' ? 8.7 : line.kind === 'desc' ? 7.85 : line.kind === 'upgrade' ? 7.85 : 7.05) * stationScale,
        bold: line.kind === 'main' || line.kind === 'dish' || line.kind === 'upgrade',
        italic: line.kind === 'note', color: note ? stand.color || C.teal : C.ink,
        maxLines: line.kind === 'note' || line.kind === 'desc' ? 2 : 1,
      })
      stationY += (line.kind === 'note' || line.kind === 'desc' ? 0.30 : 0.22) * stationScale
    })
    stationY += (fullMenu ? 0.06 : 0.14) * stationScale
  })

  const notePages = observationPages(selection.observations)
  rule(0.75, 11.30, 7)
  text('CAL BLAY · MENÚ PERSONALIZADO', 0.75, 11.53, 4.7, { size: 7, color: C.muted, charSpace: 0.65 })
  text(`1 / ${notePages.length + 1}`, 7.12, 11.53, 0.61, { size: 7, color: C.muted, align: 'right' })

  notePages.forEach((lines, index) => {
    pdf.addPage()
    drawEditorialHeader()
    text('OBSERVACIONES DE LOS NOVIOS', 0.75, 2.27, 6.8, { serif: true, size: 18.3, color: C.teal })
    rule(0.75, 2.45, 7)
    let y = 2.79
    lines.forEach((line) => {
      if (line) text(line, 0.76, y, 6.73, { size: 10.55, maxLines: 1 })
      y += 0.242
    })
    rule(0.75, 11.30, 7)
    text('CAL BLAY · OBSERVACIONES', 0.75, 11.53, 4.7, { size: 7, color: C.muted, charSpace: 0.65 })
    text(`${index + 2} / ${notePages.length + 1}`, 7.12, 11.53, 0.61, { size: 7, color: C.muted, align: 'right' })
  })

  const base = safeFilenamePart(names) || safeFilenamePart(form.eventCode) || 'tast-menu'
  return {
    filename: `Tast-Menu_${base}_${form.menuCode}.pdf`,
    bytes: Buffer.from(pdf.output('arraybuffer')),
  }
}
