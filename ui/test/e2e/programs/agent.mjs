// The two installed programs speak their usual protocols over stdin and stdout. They use only the page of this task.
import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const [kind, ...args] = process.argv.slice(2)
const send = o => process.stdout.write(JSON.stringify(o) + '\n')
const note = (step, info) => appendFileSync(join(import.meta.dirname, kind + '.jsonl'),
  JSON.stringify({ pid: process.pid, step, info }) + '\n')
const offered = tools => note('tools', (tools ?? []).map(t => t.name))
const input = { do: 'open', at: kind + '.html' }
const hook = args.find(a => a.startsWith('hooks.PreToolUse='))
if (hook || args.some(a => a.startsWith('--permission-mode='))) note('start')

const tool = 'mcp__jetto__page', use = 'look'
const request = (request_id, request) => send({ type: 'control_request', request_id, request })
const mcp = (id, method, params) => request(id, { subtype: 'mcp_message', server_name: 'jetto',
  message: { jsonrpc: '2.0', id, method, params } })
const say = text => send({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } })

function claude(msg) {
  if (msg.type === 'control_request') {
    const { request_id, request } = msg
    const response = request.subtype === 'initialize' ? { models: [{ value: 'default', displayName: 'Garden' }] } : {}
    send({ type: 'control_response', response: { subtype: 'success', request_id, response } })
    if (request_id === 'hello') {
      if (request.sdkMcpServers?.includes('jetto')) mcp('list', 'tools/list', {})
      else offered([])
    }
  } else if (msg.type === 'user') {
    send({ ...msg, isReplay: true })
    send({ type: 'system', subtype: 'init', session_id: 'garden', model: 'default' })
    request('hook', { subtype: 'hook_callback', callback_id: 'step', input: {
      hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input, tool_use_id: use,
    } })
  } else if (msg.type === 'control_response') {
    const { request_id, response } = msg.response
    const value = response?.mcp_response?.result
    if (request_id === 'list') offered(value?.tools)
    if (request_id === 'hook') request('ask', { subtype: 'can_use_tool', tool_name: tool, input, tool_use_id: use })
    if (request_id === 'ask' && response?.behavior === 'allow') {
      note('call')
      mcp('look', 'tools/call', { name: 'page', arguments: input, _meta: { 'claudecode/toolUseId': use } })
    }
    if (request_id === 'look') {
      const text = value.content[0].text
      note('answer', !value.isError)
      send({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: use, content: text, is_error: value.isError }] } })
      say(text)
      send({ type: 'result', is_error: false, subtype: 'success' })
    }
  }
}

const threadId = 'garden', turnId = 'first'
const tell = (method, more) => send({ method, params: { threadId, turnId, ...more } })
function codex({ id, method, params, result }) {
  const reply = result => send({ id, result })
  if (id === undefined) return
  switch (method) {
    case 'initialize': return reply({ userAgent: 'codex/0.179.0' })
    case 'account/read': return reply({ requiresOpenaiAuth: false })
    case 'model/list': return reply({ data: [{ model: 'garden', displayName: 'Garden', isDefault: true }] })
    case 'hooks/list': {
      // Report the hook Jetto supplied. The stand-in never runs a command.
      const command = JSON.parse(hook.match(/command=(.*),timeout=/)[1])
      return reply({ data: [{ hooks: [{ source: 'sessionFlags', command, key: 'page', currentHash: 'one' }] }] })
    }
    case 'thread/start':
      offered(params.dynamicTools)
      return reply({ thread: { id: threadId, turns: [] }, model: 'garden' })
    case 'turn/start': {
      const item = { type: 'userMessage', id: 'question', clientId: params.clientUserMessageId, content: params.input }
      reply({ turn: { id: turnId } })
      tell('turn/started', { turn: { id: turnId } })
      tell('item/started', { item })
      tell('item/completed', { item })
      note('call')
      return send({ id: use, method: 'item/tool/call', params: { threadId, turnId, callId: use, tool: 'page', arguments: input } })
    }
    case undefined:
      if (id !== use) return
      note('answer', result.success)
      tell('item/completed', { item: { type: 'dynamicToolCall', id: use, tool: 'page', status: 'completed', arguments: input, ...result } })
      tell('item/completed', { item: { type: 'agentMessage', id: 'read', text: result.contentItems[0].text } })
      return tell('turn/completed', { turn: { id: turnId, status: 'completed' } })
    default: reply({})
  }
}

if (args[0] === '--version') process.stdout.write('2.1.347\n')
else if (args[0] === 'auth') send({ loggedIn: true })
else for await (const line of createInterface({ input: process.stdin })) (kind === 'codex' ? codex : claude)(JSON.parse(line))
