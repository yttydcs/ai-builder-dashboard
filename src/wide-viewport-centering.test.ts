import { beforeAll, describe, expect, it } from 'vitest'

type NodeFsReader = {
  readFileSync: (path: string, encoding: 'utf8') => string
}

const cssByFile: Record<string, string> = {}

const CSS_FILES = [
  'account-sync.css',
  'configuration-variables.css',
  'data-table.css',
  'machine-resources.css',
  'memory-workspace.css',
  'messages.css',
  'primary-navigation.css',
  'private-profiles.css',
  'remote-workspace.css',
  'resource-library.css',
  'scripts-workspace.css',
  'session-sharing.css',
  'styles.css',
] as const

beforeAll(async () => {
  const fsSpecifier = ['node', 'fs'].join(':')
  const urlSpecifier = ['node', 'url'].join(':')
  const pathSpecifier = ['node', 'path'].join(':')
  const fsModule = (await import(/* @vite-ignore */ fsSpecifier)) as NodeFsReader
  const urlModule = (await import(/* @vite-ignore */ urlSpecifier)) as { fileURLToPath: (url: string) => string }
  const pathModule = (await import(/* @vite-ignore */ pathSpecifier)) as { dirname: (p: string) => string; join: (...parts: string[]) => string }
  const dir = pathModule.dirname(urlModule.fileURLToPath(import.meta.url))
  for (const name of CSS_FILES) {
    cssByFile[name] = fsModule.readFileSync(pathModule.join(dir, name), 'utf8')
  }
})

function stripCommentsAndAtRules(css: string): string {
  const uncommented = css.replace(/\/\*[\s\S]*?\*\//g, '')
  let out = ''
  let index = 0
  while (index < uncommented.length) {
    const rest = uncommented.slice(index)
    if (/^@(?:media|container|keyframes)\b/.test(rest)) {
      const openBrace = uncommented.indexOf('{', index)
      if (openBrace < 0) break
      let depth = 1
      let cursor = openBrace + 1
      while (cursor < uncommented.length && depth > 0) {
        if (uncommented[cursor] === '{') depth += 1
        else if (uncommented[cursor] === '}') depth -= 1
        cursor += 1
      }
      index = cursor
      continue
    }
    out += uncommented[index]
    index += 1
  }
  return out
}

function declarationsForSelector(css: string, selector: string): string[] {
  const topLevel = stripCommentsAndAtRules(css)
  const matches: string[] = []
  const ruleRegex = /([^{}]+)\{([^{}]*)\}/g
  for (const match of topLevel.matchAll(ruleRegex)) {
    const rawSelectors = match[1].split(',').map((item) => item.trim())
    if (rawSelectors.includes(selector)) {
      matches.push(match[2].trim())
    }
  }
  return matches
}

function expectAutoCenteredBox(file: (typeof CSS_FILES)[number], selector: string) {
  const decls = declarationsForSelector(cssByFile[file] ?? '', selector).join('; ')
  expect(decls, `${file} -> ${selector} should exist at top level`).not.toBe('')
  expect(decls, `${file} -> ${selector} should declare max-width`).toMatch(/max-width\s*:/)
  expect(
    /margin\s*:\s*(?:0\s+auto|auto|\d+px\s+auto)(?:\s|;|$)|margin-inline\s*:\s*auto/.test(decls),
    `${file} -> ${selector} must center horizontally via auto inline margins, got: ${decls}`,
  ).toBe(true)
}

function expectCalcCenteredPadding(file: (typeof CSS_FILES)[number], selector: string) {
  const decls = declarationsForSelector(cssByFile[file] ?? '', selector).join('; ')
  expect(decls, `${file} -> ${selector} should exist at top level`).not.toBe('')
  expect(
    /calc\(\(100%\s*-\s*\d+px\)\s*\/\s*2/.test(decls),
    `${file} -> ${selector} must align horizontal padding with centered max-width track, got: ${decls}`,
  ).toBe(true)
}

describe('wide-viewport horizontal centering guardrails', () => {
  it('centers bounded page and workspace content containers instead of hugging the left edge', () => {
    expectAutoCenteredBox('styles.css', '.new-chat-center')
    expectAutoCenteredBox('styles.css', '.overview-inner')
    expectAutoCenteredBox('styles.css', '.management-inner')
    expectAutoCenteredBox('styles.css', '.project-view-inner')
    expectAutoCenteredBox('styles.css', '.transcript')
    expectAutoCenteredBox('styles.css', '.composer-wrap')

    expectAutoCenteredBox('primary-navigation.css', '.module-body')
    expectAutoCenteredBox('primary-navigation.css', '#section-account .module-body')
    expectAutoCenteredBox('private-profiles.css', '.profile-body')
    expectAutoCenteredBox('resource-library.css', '.configuration-collection')
    expectAutoCenteredBox('resource-library.css', '.configuration-detail')
    expectAutoCenteredBox('configuration-variables.css', '.configuration-variables-page')
    expectAutoCenteredBox('account-sync.css', '.account-tabs-inner')
    expectAutoCenteredBox('account-sync.css', '.account-body')
    expectAutoCenteredBox('scripts-workspace.css', '.scripts-body')
    expectAutoCenteredBox('scripts-workspace.css', '.scripts-detail-inner')
    expectAutoCenteredBox('memory-workspace.css', '.info-placeholder-body')
    expectAutoCenteredBox('memory-workspace.css', '.info-file-detail')
    expectAutoCenteredBox('data-table.css', '.data-table-empty-card')
    expectAutoCenteredBox('messages.css', '.messages-detail-inner')
    expectAutoCenteredBox('messages.css', '.messages-empty-card')
  })

  it('aligns full-bleed headers, tab bars, and scrollable single-column panels to the centered column', () => {
    expectCalcCenteredPadding('styles.css', '.project-standalone-header')
    expectCalcCenteredPadding('styles.css', '.machine-page-header')
    expectCalcCenteredPadding('private-profiles.css', '.machine-view-tabs')
    expectCalcCenteredPadding('private-profiles.css', '.machine-detail-inner')
    expectCalcCenteredPadding('private-profiles.css', '.device-connection-header')
    expectCalcCenteredPadding('primary-navigation.css', '.module-toolbar')
    expectCalcCenteredPadding('resource-library.css', '.configuration-workspace-main > .module-toolbar')
    expectCalcCenteredPadding('account-sync.css', '.account-workspace-main > .module-toolbar')
    expectCalcCenteredPadding('scripts-workspace.css', '.scripts-toolbar')
    expectCalcCenteredPadding('scripts-workspace.css', '.scripts-tabs')
    expectCalcCenteredPadding('messages.css', '.messages-toolbar')
    expectCalcCenteredPadding('messages.css', '.messages-tabs')
    expectCalcCenteredPadding('memory-workspace.css', '.memory-main:has(> .info-placeholder-body) > .memory-toolbar')
    expectCalcCenteredPadding('memory-workspace.css', '.memory-main:has(> .data-table-empty-wrap) > .memory-toolbar')
    expectCalcCenteredPadding('remote-workspace.css', '.remote-kube-content')
  })

  it('does not cap machine or profile detail blocks to left-hugging 680px sub-columns inside wider centered tracks', () => {
    for (const [file, selector] of [
      ['private-profiles.css', '.profile-form'],
      ['private-profiles.css', '.machine-info'],
      ['private-profiles.css', '.machine-detail-description'],
      ['machine-resources.css', '.machine-resource-section'],
    ] as const) {
      const decls = declarationsForSelector(cssByFile[file] ?? '', selector).join('; ')
      expect(decls, `${file} -> ${selector} should exist at top level`).not.toBe('')
      expect(decls).not.toMatch(/max-width\s*:\s*680px/)
    }
  })

  it('aligns .scripts-tabs first tab pixel-for-pixel with .scripts-detail-inner on wide viewports', () => {
    const scrollDecls = declarationsForSelector(cssByFile['scripts-workspace.css'] ?? '', '.scripts-detail-scroll').join('; ')
    const innerDecls = declarationsForSelector(cssByFile['scripts-workspace.css'] ?? '', '.scripts-detail-inner').join('; ')
    const tabsBtnDecls = declarationsForSelector(cssByFile['scripts-workspace.css'] ?? '', '.scripts-tabs button').join('; ')
    expect(scrollDecls).not.toMatch(/\bpadding\s*:/)
    expect(innerDecls).toMatch(/padding\s*:\s*\d+px\s+28px\s+\d+px/)
    expect(tabsBtnDecls).toMatch(/padding\s*:\s*\d+px\s+0(?:\s|;|$)/)
  })

  it('pushes standalone public share headers flush to left and right edges without narrow center tracks', () => {
    const shareBarDecls = declarationsForSelector(cssByFile['session-sharing.css'] ?? '', '.public-share-bar').join('; ')
    const tableHeaderDecls = declarationsForSelector(cssByFile['data-table.css'] ?? '', '.public-table-share-header-inner').join('; ')
    expect(shareBarDecls).toMatch(/padding\s*:\s*8px\s+16px(?:\s|;|$)/)
    expect(shareBarDecls).not.toMatch(/calc\(\(100%/)
    expect(tableHeaderDecls).not.toMatch(/max-width\s*:/)
  })
})
