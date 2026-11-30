// Takes this tab to another page. On its own so that the tests can stand in for it: jsdom goes nowhere.
export const leaveFor = (url: string): void => window.location.assign(url)
