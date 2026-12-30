import { generateKeyPairSync, sign } from 'node:crypto'

export function signer() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const { x, y } = publicKey.export({ format: 'jwk' })
  const point = Buffer.concat([x!, y!].map(n => Buffer.from(n, 'base64url'))).toString('hex')
  return { point, list(data: unknown) {
    const body = Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data))
    const signature = sign('sha256', body, { key: privateKey, dsaEncoding: 'ieee-p1363' })
    return Buffer.concat([Buffer.from(signature.toString('hex') + '\n'), body])
  } }
}
