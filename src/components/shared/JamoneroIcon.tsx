import React from 'react'

type JamoneroIconProps = {
  className?: string
}

/** Icona visual compartida per identificar una assignacio de jamonero. */
export default function JamoneroIcon({ className = '' }: JamoneroIconProps) {
  return (
    <span
      className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-amber-200 bg-amber-50 text-sm leading-none ${className}`}
      role="img"
      aria-label="Jamonero"
      title="Jamonero"
    >
      🐷
    </span>
  )
}
