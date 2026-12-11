export interface XmlNode {
  tag: string
  attrs: Record<string, string>
  children: XmlNode[]
  text: string
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
}

export function decodeEntities(value: string): string {
  return value.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (whole, body: string) => {
    if (body.startsWith('#x') || body.startsWith('#X')) {
      const code = Number.parseInt(body.slice(2), 16)
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole
    }
    if (body.startsWith('#')) {
      const code = Number.parseInt(body.slice(1), 10)
      return Number.isFinite(code) ? String.fromCodePoint(code) : whole
    }
    return ENTITIES[body] ?? whole
  })
}

function parseAttrs(source: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const re = /([^\s=]+)="([^"]*)"|([^\s=]+)='([^']*)'/g
  for (const match of source.matchAll(re)) {
    if (match[1]) attrs[match[1]] = decodeEntities(match[2] ?? '')
    else if (match[3]) attrs[match[3]] = decodeEntities(match[4] ?? '')
  }
  return attrs
}

/** A small XML reader for Path of Building exports. It is not a general XML library. */
export function parseXml(source: string): XmlNode {
  const xml = source.replace(/^\uFEFF/, '')
  let i = 0
  const root: XmlNode = { tag: '#root', attrs: {}, children: [], text: '' }
  const stack: XmlNode[] = [root]

  while (i < xml.length) {
    if (xml.startsWith('<?', i)) {
      const end = xml.indexOf('?>', i)
      i = end < 0 ? xml.length : end + 2
      continue
    }
    if (xml.startsWith('<!--', i)) {
      const end = xml.indexOf('-->', i)
      i = end < 0 ? xml.length : end + 3
      continue
    }
    if (xml[i] === '<') {
      if (xml[i + 1] === '/') {
        const end = xml.indexOf('>', i)
        const tag = xml.slice(i + 2, end < 0 ? xml.length : end).trim()
        i = end < 0 ? xml.length : end + 1
        const top = stack[stack.length - 1]
        if (top && top.tag === tag && stack.length > 1) stack.pop()
        continue
      }
      const end = xml.indexOf('>', i)
      if (end < 0) break
      let inner = xml.slice(i + 1, end).trim()
      i = end + 1
      const selfClosing = inner.endsWith('/')
      if (selfClosing) inner = inner.slice(0, -1).trim()
      const splitAt = inner.search(/\s/)
      const tag = splitAt === -1 ? inner : inner.slice(0, splitAt)
      const attrSource = splitAt === -1 ? '' : inner.slice(splitAt + 1)
      if (!tag) continue
      const node: XmlNode = { tag, attrs: parseAttrs(attrSource), children: [], text: '' }
      stack[stack.length - 1]?.children.push(node)
      if (!selfClosing) stack.push(node)
      continue
    }
    const next = xml.indexOf('<', i)
    const text = xml.slice(i, next < 0 ? xml.length : next)
    i = next < 0 ? xml.length : next
    const current = stack[stack.length - 1]
    if (current) current.text += decodeEntities(text)
  }
  return root
}

export function childrenNamed(node: XmlNode, tag: string): XmlNode[] {
  return node.children.filter((child) => child.tag === tag)
}

export function firstChild(node: XmlNode, tag: string): XmlNode | undefined {
  return node.children.find((child) => child.tag === tag)
}

export function documentElement(root: XmlNode): XmlNode | null {
  return root.children.find((child) => child.tag === 'PathOfBuilding2' || child.tag === 'PathOfBuilding') ?? null
}
