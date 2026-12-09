const wicketkeeperBatterNames = new Set([
  'adam gilchrist',
  'ben duckett',
  'dinesh karthik',
  'ishan kishan',
  'robin uthappa',
  'sanju samson',
  'tom banton',
  'wriddhiman saha',
])

export function isWicketkeeperBatter(role: string, name: string): boolean {
  const normalizedRole = role.trim().toLowerCase()
  const normalizedName = name.trim().toLowerCase()
  return normalizedRole.includes('wicketkeeper')
    || normalizedRole.includes('wicket-keeper')
    || normalizedRole === 'wk'
    || wicketkeeperBatterNames.has(normalizedName)
}
