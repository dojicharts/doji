// In the measuring build of the desktop app, these take the place of Tauri's HTTP and WebSocket plugins: the simulated
// market, run in the window itself, with no network.
import { createMarket } from './market'

const ANSWER_MS = 20

export const market = createMarket()

export const fetch = async (url: string): Promise<Response> => {
  await new Promise((answer) => setTimeout(answer, ANSWER_MS))
  const { status, type, body } = market.answer(url)
  return new Response(body, { status, headers: { 'content-type': type } })
}

type Message = { type: 'Text'; data: string }

const connect = async () => {
  const listeners: ((message: Message) => void)[] = []
  const stream = market.openStream((data) => listeners.forEach((listener) => listener({ type: 'Text', data })))
  return {
    addListener: (listener: (message: Message) => void) => void listeners.push(listener),
    send: async (data: string) => stream.receive(data),
    disconnect: async () => stream.close(),
  }
}

export default { connect }
