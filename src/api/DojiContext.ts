import { createContext, useContext } from 'react'
import type { DojiClient } from './client'
import { createHttpClient } from './httpClient'

// Over HTTP unless told otherwise: an app that runs doji itself gives its own client to a DojiProvider.
const DojiContext = createContext<DojiClient>(createHttpClient())

export const DojiProvider = DojiContext.Provider

export const useDoji = (): DojiClient => useContext(DojiContext)
