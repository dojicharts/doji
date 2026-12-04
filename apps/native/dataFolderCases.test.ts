import { expect, test } from 'vitest'
import { type AppPlace, appDataFolder } from '../../packages/core/appDataFolder'
import cases from './dataFolderCases.json' with { type: 'json' }

// The same cases as the program of the AI apps (bridge.rs), which has to find the folder where the app keeps its data.
test('Should find the data folder where the app keeps it, with the same cases as the bridge', () => {
  expect(cases.length).toBeGreaterThanOrEqual(7)
  for (const { system, home, env, folder } of cases) {
    expect(appDataFolder({ system: system as AppPlace['system'], home, env })).toBe(folder)
  }
})
