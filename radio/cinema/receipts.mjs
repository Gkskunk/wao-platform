import { verify } from 'node:crypto'

// Host pins public keys and supplies current attestations by exact lookup.
// Never dereference evidence, interpret text, or trust keys from the submission.
export function statement(stage, actor, r, receipt) {
  const fields = ['wao-radio:1', stage, actor, r.owner, r.id, r.version,
    r.by, r.type, r.kind, r.work, r.evidence]
  switch (stage) {
    case 'own': break
    case 'source': fields.push(receipt); break
    case 'rights': fields.push(r.checker, r.receipt); break
    case 'final': fields.push(r.checker, r.receipt, r.editor, r.digest); break
    default: throw Error('unknown gate')
  }
  return JSON.stringify(fields)
}

export function signedVerifier(publicKeys, active) {
  const pins = new Map(publicKeys)
  return (stage, actor, record, receipt) => {
    const key = pins.get(actor)
    const message = statement(stage, actor, record, receipt)
    const signature = active.get(message)
    if (key?.type !== 'public' || key.asymmetricKeyType !== 'ed25519' ||
        !Buffer.isBuffer(signature) || signature.length !== 64) return false
    if (stage === 'source') {
      for (const other of [record.by, record.owner]) {
        if (!pins.has(other) || key.equals(pins.get(other))) return false
      }
    }
    return verify(null, Buffer.from(message), key, signature)
  }
}
