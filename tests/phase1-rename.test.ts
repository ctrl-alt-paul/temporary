import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

const ROOT = join(__dirname, '..')

function readSrc(path: string): string {
  return readFileSync(join(ROOT, path), 'utf8')
}

describe('Phase 1: Rename MC → Project Studio', () => {
  it('index.html has Project Studio title', () => {
    const html = readSrc('index.html')
    expect(html).toContain('<title>Project Studio</title>')
    expect(html).not.toContain('Mission Control')
  })

  it('package.json has project-studio name', () => {
    const pkg = JSON.parse(readSrc('package.json'))
    expect(pkg.name).toBe('project-studio')
  })

  it('Sidebar shows PS logo and Project Studio text', () => {
    const sidebar = readSrc('src/components/layout/Sidebar.tsx')
    expect(sidebar).toContain('>PS<')
    expect(sidebar).toContain('Project Studio')
    expect(sidebar).not.toContain('>MC<')
    expect(sidebar).not.toContain('Mission Control')
  })

  it('MobileAppBar shows PS logo and Project Studio text', () => {
    const appBar = readSrc('src/components/layout/MobileAppBar.tsx')
    expect(appBar).toContain('>PS<')
    expect(appBar).toContain('Project Studio')
    expect(appBar).not.toContain('>MC<')
  })

  it('Settings page references Project Studio not Mission Control', () => {
    const settings = readSrc('src/features/settings/SettingsPage.tsx')
    expect(settings).toContain('Project Studio')
    expect(settings).not.toContain('Mission Control')
  })

  it('server/index.js references Project Studio in logs', () => {
    const server = readSrc('server/index.js')
    expect(server).toContain('[Project Studio]')
    expect(server).not.toContain('[Mission Control proxy]')
  })
})

describe('Phase 1: New nav items', () => {
  it('Sidebar has Ideas Lab nav item', () => {
    const sidebar = readSrc('src/components/layout/Sidebar.tsx')
    expect(sidebar).toContain("label: 'Ideas Lab'")
    expect(sidebar).toContain("path: '/ideas'")
  })

  it('Sidebar has Org Chart nav item', () => {
    const sidebar = readSrc('src/components/layout/Sidebar.tsx')
    expect(sidebar).toContain("label: 'Org Chart'")
    expect(sidebar).toContain("path: '/org'")
  })

  it('MobileAppBar has Ideas Lab and Org Chart', () => {
    const appBar = readSrc('src/components/layout/MobileAppBar.tsx')
    expect(appBar).toContain("label: 'Ideas Lab'")
    expect(appBar).toContain("label: 'Org Chart'")
  })

  it('App.tsx has routes for /ideas and /org', () => {
    const app = readSrc('src/app/App.tsx')
    expect(app).toContain('path="/ideas"')
    expect(app).toContain('path="/org"')
    expect(app).toContain('IdeasLab')
    expect(app).toContain('OrgChart')
  })
})
