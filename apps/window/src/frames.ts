// crates/engine/src/frame.rs. A length in bytes, then that many bytes of UTF-8. One read may end anywhere.
export const maxFrame = 64 * 1024 * 1024

export function frame(text: string) {
  const size = Buffer.byteLength(text)
  if (size > maxFrame) throw new Error('The message is too long.')
  const bytes = Buffer.allocUnsafe(4 + size)
  bytes.writeUInt32LE(size)
  bytes.write(text, 4)
  return bytes
}

export async function* messages(from: AsyncIterable<Buffer>) {
  const header = Buffer.alloc(4), decoder = new TextDecoder('utf-8', { fatal: true })
  let have = 0, left = 0
  const parts: Buffer[] = []
  for await (const chunk of from) {
    let at = 0
    while (at < chunk.length) {
      if (!left) {
        const n = chunk.copy(header, have, at, at + 4 - have)
        at += n
        have += n
        if (have < 4) continue
        left = header.readUInt32LE()
        if (!left || left > maxFrame) throw new Error('Invalid message length.')
        have = 0
      }
      // Only keep what has arrived. A wrong length alone must not allocate a whole frame.
      const part = chunk.subarray(at, at + left)
      at += part.length
      left -= part.length
      if (left) parts.push(part)
      else {
        const bytes = parts.length ? Buffer.concat([...parts, part]) : part
        parts.length = 0
        yield decoder.decode(bytes)
      }
    }
  }
  if (have || left) throw new Error('Incomplete message.')
}
