export function pickRandom<T>(items: T[]): T {
  if (items.length === 0) {
    throw new Error('Cannot pick random episode from empty array')
  }

  return items[Math.floor(Math.random() * items.length)]!
}
