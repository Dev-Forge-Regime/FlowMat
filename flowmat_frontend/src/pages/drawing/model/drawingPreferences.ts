/** How a person likes the drawing screen, kept in their browser. Not part of the drawing. */
export interface GridPreference {
  snap: boolean
  spacing: number
}

const key = (userId: string) => `flowmat.drawing-grid.${userId}`

export const drawingPreferences = {
  grid(userId: string): GridPreference {
    try {
      const kept = JSON.parse(localStorage.getItem(key(userId)) ?? '') as GridPreference
      if (typeof kept.snap === 'boolean' && kept.spacing > 0) return { snap: kept.snap, spacing: kept.spacing }
    } catch {
      // Nothing kept, or storage refused: the editor's own start.
    }
    return { snap: false, spacing: 10 }
  },
  keepGrid(userId: string, grid: GridPreference) {
    try {
      localStorage.setItem(key(userId), JSON.stringify(grid))
    } catch {
      // Storage refused: the choice lasts while the screen is open.
    }
  },
}
