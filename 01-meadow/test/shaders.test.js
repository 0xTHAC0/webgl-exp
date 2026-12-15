import { describe, expect, it } from 'vitest'
import * as GLSL from '../src/meadow/shaders.js'

// Static checks over the GLSL. A shader only fails loudly once a GPU tries to compile it, and three.js silently
// ignores a uniform nothing supplies, so these catch the mistakes that otherwise show up as a blank canvas or a
// value stuck at zero. The headless smoke test covers real compilation; this covers structure, fast and offline.

// The chunks that get spliced into other programs rather than used on their own.
const CHUNKS = ['FIELD_COMMON', 'FLOWER_COMMON', 'GRADE', 'SCYTHE_SHAPE']

// Vertex and fragment shaders that are paired into one program.
const PROGRAMS = [
  ['GRASS_VERT', 'GRASS_FRAG'],
  ['GROUND_VERT', 'GROUND_FRAG'],
  ['STEM_VERT', 'STEM_FRAG'],
  ['FLOWER_VERT', 'FLOWER_FRAG'],
  ['CLIPPING_VERT', 'CLIPPING_FRAG'],
  ['SCYTHE_VERT', 'SCYTHE_FRAG'],
  ['PETAL_VERT', 'PETAL_FRAG'],
  ['CRITTER_VERT', 'CRITTER_FRAG'],
  ['QUAD_VERT', 'WIND_FRAG'],
  ['QUAD_VERT', 'PUSH_FRAG'],
  ['QUAD_VERT', 'CUT_FRAG'],
  ['QUAD_VERT', 'SWIRL_FRAG'],
]

const sources = Object.entries(GLSL).filter(([, v]) => typeof v === 'string')

// Strip line and block comments so a brace or a name inside prose cannot skew a count.
const strip = (src) => src.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/[^\n]*/g, ' ')

const declaredUniforms = (src) => [...strip(src).matchAll(/\buniform\s+\w+\s+(\w+)/g)].map((m) => m[1])
const declaredVaryings = (src) => [...strip(src).matchAll(/\bvarying\s+\w+\s+(\w+)/g)].map((m) => m[1])
const definedFunctions = (src) => [...strip(src).matchAll(/^\s*\w+\s+(\w+)\s*\([^;{]*\)\s*\{/gm)].map((m) => m[1])
const occurrences = (src, name) => (strip(src).match(new RegExp(`\\b${name}\\b`, 'g')) || []).length

describe('every shader source', () => {
  it('exports something to test', () => {
    expect(sources.length).toBeGreaterThan(20)
  })

  it.each(sources)('%s is a non-empty string', (_name, src) => {
    expect(src.trim().length).toBeGreaterThan(0)
  })

  it.each(sources)('%s has balanced braces, parens and brackets', (_name, src) => {
    const clean = strip(src)
    for (const [open, close] of [['{', '}'], ['(', ')'], ['[', ']']]) {
      const opens = (clean.match(new RegExp(`\\${open}`, 'g')) || []).length
      const closes = (clean.match(new RegExp(`\\${close}`, 'g')) || []).length
      expect(`${open}${close}: ${opens}`).toBe(`${open}${close}: ${closes}`)
    }
  })

  it.each(sources)('%s declares each uniform only once', (_name, src) => {
    const names = declaredUniforms(src)
    expect(names.length).toBe(new Set(names).size)
  })

  it.each(sources)('%s declares each varying only once', (_name, src) => {
    const names = declaredVaryings(src)
    expect(names.length).toBe(new Set(names).size)
  })

  it.each(sources)('%s defines each function only once', (_name, src) => {
    // Overloads are legal GLSL, but in this codebase a repeat means a chunk was spliced in twice.
    const names = definedFunctions(src).filter((n) => n !== 'm289')
    expect(names.length).toBe(new Set(names).size)
  })

  it.each(sources.filter(([name]) => !CHUNKS.includes(name)))('%s uses every uniform it declares', (_name, src) => {
    const unused = declaredUniforms(src).filter((u) => occurrences(src, u) < 2)
    expect(unused).toEqual([])
  })

  it.each(sources.filter(([name]) => !CHUNKS.includes(name)))('%s has a main()', (_name, src) => {
    expect(definedFunctions(src)).toContain('main')
  })
})

describe('each program', () => {
  it.each(PROGRAMS)('%s -> %s: the fragment shader declares every varying it reads', (vertName, fragName) => {
    const vert = GLSL[vertName]
    const frag = GLSL[fragName]
    // A varying the fragment shader declares but the vertex shader never writes links to nothing on some drivers.
    const written = new Set(declaredVaryings(vert))
    const missing = declaredVaryings(frag).filter((v) => !written.has(v))
    expect(missing).toEqual([])
  })

  it.each(PROGRAMS)('%s -> %s: matching varyings agree on type', (vertName, fragName) => {
    const typesOf = (src) => Object.fromEntries(
      [...strip(src).matchAll(/\bvarying\s+(\w+)\s+(\w+)/g)].map((m) => [m[2], m[1]]),
    )
    const vert = typesOf(GLSL[vertName])
    const frag = typesOf(GLSL[fragName])
    const clashes = Object.keys(frag).filter((v) => vert[v] && vert[v] !== frag[v])
    expect(clashes).toEqual([])
  })
})

describe('blade tuning', () => {
  const UNIFORMS = ['uBladeWidth', 'uBladeFullness', 'uTipTaper', 'uBladeCurl', 'uBladeBrightness']

  it('declares every tuning uniform across the grass program', () => {
    const declared = [...declaredUniforms(GLSL.GRASS_VERT), ...declaredUniforms(GLSL.GRASS_FRAG)]
    for (const name of UNIFORMS) expect(declared).toContain(name)
  })

  it('reads each of them, so no slider is wired to nothing', () => {
    const both = GLSL.GRASS_VERT + GLSL.GRASS_FRAG
    for (const name of UNIFORMS) expect(occurrences(both, name)).toBeGreaterThan(1)
  })
})
