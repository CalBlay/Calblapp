export function filterValidatedLoadingEvents<T extends { readyForDispatch?: boolean }>(
  events: readonly T[]
) {
  return events.filter((event) => event.readyForDispatch === true)
}
