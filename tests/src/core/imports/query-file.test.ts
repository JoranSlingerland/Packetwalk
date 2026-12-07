import { describe, expect, it } from 'vitest'
import { parseQueryFile, projectColumns } from '@/core/imports'

describe('projectColumns', () => {
  it('names columns from assignments and bare names, ignoring commas inside calls', () => {
    expect(projectColumns("a = tostring(x.y), resourceGroup, b = substring(tolower(id), 0, indexof(id, ',')), c = pack_array(1, 2)")).toEqual([
      'a',
      'resourceGroup',
      'b',
      'c',
    ])
  })
})

describe('parseQueryFile', () => {
  const text = [
    '// Title: Things',
    '// Feeds: One, Two',
    '// A note about rows.',
    'resources',
    "| where type =~ 'x' // pick x",
    '| project a = name, b',
    '| join kind=leftouter (other | project a, c) on a',
    '| project a, b, c',
  ].join('\n')
  const q = parseQueryFile('things', text)

  it('reads the header', () => {
    expect(q).toMatchObject({ id: 'things', title: 'Things', feeds: ['One', 'Two'], notes: ['A note about rows.'], table: 'resources' })
  })

  it('keeps the query without the header', () => {
    expect(q.query.startsWith('resources\n')).toBe(true)
  })

  it('takes the columns from the last top-level project', () => {
    expect(q.columns).toEqual(['a', 'b', 'c'])
  })

  it('falls back to the id for a file without a header', () => {
    expect(parseQueryFile('bare', 'dnsresources | project zone').title).toBe('bare')
    expect(parseQueryFile('bare', 'dnsresources | project zone').table).toBe('dnsresources')
  })
})

describe('column kinds', () => {
  it('reads each kind from the expression that makes the column, joins included', () => {
    const q = parseQueryFile(
      'k',
      [
        'resources',
        '| project a = name, b = tostring(x), c = tobool(x), d = toint(x), e = properties.list, f = iff(isnotempty(y), tostring(y), tostring(z)), resourceGroup',
        '| join kind=leftouter (resources | project a = tolower(id), g = tolong(x)) on a',
        '| project a, b, c, d, e, f, g, resourceGroup',
      ].join('\n'),
    )
    expect(q.kinds).toEqual({ a: 'text', b: 'text', c: 'bool', d: 'number', e: 'json', f: 'text', g: 'number', resourceGroup: 'text' })
  })
})
