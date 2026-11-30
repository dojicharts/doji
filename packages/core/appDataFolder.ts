// Where an app keeps its data on each system: the folder it gives its adapters of Files and Secrets. The app says which
// system it runs on and passes its home and its environment, as nothing here can ask for them.
export type AppPlace = {
  system: 'macos' | 'windows' | 'linux'
  // The folder of whoever uses the app.
  home: string
  env: Record<string, string | undefined>
}

const FOLDER = 'doji'

const FULL_POSIX = /^\//
// A drive with its separator, or a network path. "C:data" and "\data" hang on the current folder or drive.
const FULL_WINDOWS = /^([a-z]:[\\/]|[\\/]{2}[^\\/])/i

const posixPath = (base: string, ...names: string[]): string => [base.replace(/\/+$/, ''), ...names].join('/')

const windowsPath = (base: string, ...names: string[]): string =>
  [base.replaceAll('/', '\\').replace(/\\+$/, ''), ...names].join('\\')

// A variable that is not a full path is ignored, as the XDG specification asks.
const fullPath = (path: string | undefined, full: RegExp): string | null => (path && full.test(path) ? path : null)

// A folder that hung on wherever the app started would not be the same one every time.
const homeOf = (home: string, full: RegExp): string => {
  if (!full.test(home)) throw new Error(`The home folder is not a full path: "${home}"`)
  return home
}

const FOLDERS: Record<AppPlace['system'], (place: AppPlace) => string> = {
  macos: ({ home }) => posixPath(homeOf(home, FULL_POSIX), 'Library', 'Application Support', FOLDER),
  windows: ({ home, env }) => {
    const roaming =
      fullPath(env.APPDATA, FULL_WINDOWS) ?? windowsPath(homeOf(home, FULL_WINDOWS), 'AppData', 'Roaming')
    return windowsPath(roaming, FOLDER)
  },
  linux: ({ home, env }) => {
    const share = fullPath(env.XDG_DATA_HOME, FULL_POSIX) ?? posixPath(homeOf(home, FULL_POSIX), '.local', 'share')
    return posixPath(share, FOLDER)
  },
}

export const appDataFolder = (place: AppPlace): string => FOLDERS[place.system](place)
